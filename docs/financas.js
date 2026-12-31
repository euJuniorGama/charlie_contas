// Contas do app: funções puras, sem tela nem rede. Valores sempre em centavos.
const p2 = (n) => String(n).padStart(2, '0');
export const iso = (a, m, d) => `${a}-${p2(m)}-${p2(d)}`;
export const ultimoDia = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();
export const partes = (s) => s.split('-').map(Number);
export const mesDe = (data) => data.slice(0, 7) + '-01';
export function hoje(d = new Date()) { return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); }
export function somaDias(data, n) {
  const [a, m, d] = partes(data);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}
export function somaMeses(data, n) {
  const [a, m, d] = partes(data);
  const t = a * 12 + (m - 1) + n, na = Math.floor(t / 12), nm = (t % 12) + 1;
  return iso(na, nm, Math.min(d, ultimoDia(na, nm)));
}
export const diaNoMes = (mes, dia) => { const [a, m] = partes(mes); return iso(a, m, Math.min(dia, ultimoDia(a, m))); };

export const reais = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
// "1.234,56", "1234.56", "1.500" -> centavos. NaN se não for valor.
export function centavos(txt) {
  let s = String(txt).replace(/r\$|\s/gi, '');
  const neg = s.startsWith('-'); if (neg) s = s.slice(1);
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return Math.round(Number(s) * 100) * (neg ? -1 : 1);
}

// Mês de vencimento da fatura em que a compra cai. Compra no dia do fechamento já vai para a próxima.
export function faturaDe(data, cartao) {
  const f = diaNoMes(mesDe(data), cartao.dia_fechamento);
  const fecha = data < f ? f : diaNoMes(somaMeses(mesDe(data), 1), cartao.dia_fechamento);
  const v = diaNoMes(mesDe(fecha), cartao.dia_vencimento);
  return v > fecha ? mesDe(fecha) : somaMeses(mesDe(fecha), 1);
}
export const vencimentoFatura = (fatura, cartao) => diaNoMes(fatura, cartao.dia_vencimento);
export function fechamentoFatura(fatura, cartao) {
  const v = vencimentoFatura(fatura, cartao), f = diaNoMes(fatura, cartao.dia_fechamento);
  return f < v ? f : diaNoMes(somaMeses(fatura, -1), cartao.dia_fechamento);
}

// Divide a compra em parcelas; os centavos que sobram vão na primeira.
export function parcelar(l, cartao, grupo) {
  const n = l.parcelas || 1, primeira = faturaDe(l.data, cartao);
  if (n === 1) return [{ ...l, parcelas: null, parcela: null, fatura: primeira }];
  const base = Math.floor(l.valor / n), resto = l.valor - base * n;
  return Array.from({ length: n }, (_, i) => ({
    ...l, valor: base + (i === 0 ? resto : 0), data: somaMeses(l.data, i),
    parcela: i + 1, parcelas: n, grupo, fatura: somaMeses(primeira, i),
  }));
}

// O saldo informado vale a partir de saldo_em: lançamento anterior já está dentro dele, então só muda o saldo de datas passadas.
export function saldos(contas, lancs, ate) {
  const minhas = contas.filter((c) => c.tipo !== 'cartao'), s = Object.fromEntries(minhas.map((c) => [c.id, c.saldo_inicial])), desde = Object.fromEntries(minhas.map((c) => [c.id, c.saldo_em || '0000-00-00']));
  const mais = (id, v, data) => { if (!(id in s)) return; if (data >= desde[id]) { if (data <= ate) s[id] += v; } else if (data > ate) s[id] -= v; };
  for (const l of lancs) {
    mais(l.conta_id, l.tipo === 'receita' || l.tipo === 'resgate' ? l.valor : -l.valor, l.data);
    if (l.tipo === 'transferencia') mais(l.conta_destino_id, l.valor, l.data);
  }
  return s;
}

// Resumo do mês de um caixa. Transferência dentro do mesmo caixa e pagamento de fatura não contam.
export function resumoMes(mes, caixaId, contas, lancs) {
  const caixa = Object.fromEntries(contas.map((c) => [c.id, c.caixa_id]));
  const r = { entradas: 0, gastos: 0, recebidoOutros: 0, enviadoOutros: 0, guardado: 0, porCategoria: {}, porPessoa: {} };
  for (const l of lancs) {
    if (mesDe(l.data) !== mes) continue;
    const aqui = caixa[l.conta_id] === caixaId;
    if (l.tipo === 'gasto' && aqui) {
      r.gastos += l.valor;
      r.porCategoria[l.categoria_id] = (r.porCategoria[l.categoria_id] || 0) + l.valor;
      r.porPessoa[l.criado_por] = (r.porPessoa[l.criado_por] || 0) + l.valor;
    } else if (l.tipo === 'receita' && aqui) r.entradas += l.valor;
    else if (l.tipo === 'meta' && aqui) r.guardado += l.valor;
    else if (l.tipo === 'resgate' && aqui) r.guardado -= l.valor;
    else if (l.tipo === 'transferencia' && caixa[l.conta_id] !== caixa[l.conta_destino_id]) {
      if (aqui) r.enviadoOutros += l.valor;
      else if (caixa[l.conta_destino_id] === caixaId) r.recebidoOutros += l.valor;
    }
  }
  r.sobra = r.entradas + r.recebidoOutros - r.gastos - r.enviadoOutros - r.guardado;
  return r;
}

export function progressoMeta(meta, lancs, dataHoje) {
  let guardado = meta.guardado_inicial;
  for (const l of lancs) if (l.meta_id === meta.id) guardado += l.tipo === 'meta' ? l.valor : -l.valor;
  const falta = Math.max(0, meta.valor_alvo - guardado);
  let porMes = null, meses = null;
  if (meta.prazo && falta > 0) {
    const [a, m] = partes(meta.prazo), [ha, hm] = partes(dataHoje);
    meses = (a - ha) * 12 + (m - hm);
    porMes = Math.ceil(falta / Math.max(1, meses));
  }
  return { guardado, falta, meses, porMes, atrasada: !!meta.prazo && falta > 0 && meta.prazo < dataHoje };
}

export function faturasAbertas(contas, lancs) {
  const m = new Map();
  for (const l of lancs) {
    const cartao = l.tipo === 'gasto' && l.fatura ? l.conta_id : l.tipo === 'pagamento_fatura' ? l.conta_destino_id : null;
    if (!cartao) continue;
    const k = cartao + l.fatura;
    if (!m.has(k)) m.set(k, { cartao, fatura: l.fatura, valor: 0 });
    m.get(k).valor += l.tipo === 'gasto' ? l.valor : -l.valor;
  }
  return [...m.values()].filter((f) => f.valor > 0).map((f) => {
    const c = contas.find((x) => x.id === f.cartao);
    return { ...f, conta: c, vencimento: vencimentoFatura(f.fatura, c), fechamento: fechamentoFatura(f.fatura, c) };
  }).sort((a, b) => a.vencimento.localeCompare(b.vencimento));
}

const mesesEntre = (de, ate) => { const [a, m] = partes(de), [b, n] = partes(ate); return (b - a) * 12 + n - m; };
// "Sofá 3/10" nos parcelamentos; nas outras contas, só o nome.
export const nomeNoMes = (c, mes) => (c.parcela_inicial ? `${c.nome} ${c.parcela_inicial + mesesEntre(c.inicio, mes)}/${c.parcela_inicial + mesesEntre(c.inicio, c.fim)}` : c.nome);
export const totalParcelas = (c) => c.parcela_inicial + mesesEntre(c.inicio, c.fim);

// Tudo que está em aberto até o fim do mês informado, incluindo o que atrasou. Valor nulo = conta variável ainda sem o valor do mês.
export function aVencer(ateMes, contas, fixas, lancs, valores = [], sozinhas = []) {
  const jaLancada = new Set(sozinhas.map((s) => s.conta_fixa_id + s.competencia));
  const pagas = new Set(lancs.filter((l) => l.conta_fixa_id).map((l) => l.conta_fixa_id + l.competencia));
  const informado = new Map(valores.map((v) => [v.conta_fixa_id + v.competencia, v.valor]));
  const itens = faturasAbertas(contas, lancs).filter((f) => f.fatura <= ateMes)
    .map((f) => ({ tipo: 'fatura', nome: 'Fatura ' + f.conta.nome, valor: f.valor, vencimento: f.vencimento, caixa_id: f.conta.caixa_id, fatura: f }));
  for (const c of fixas) {
    if (!c.ativa || !c.dia) continue; // sem dia de vencimento, não há o que vencer
    for (let m = c.inicio; m <= ateMes && (!c.fim || m <= c.fim); m = somaMeses(m, 1)) {
      if (pagas.has(c.id + m)) continue;
      const vencimento = diaNoMes(m, c.dia), conta = c.conta_id && contas.find((x) => x.id === c.conta_id);
      // Débito automático ou cartão: o app lança no dia. Se já lançou e alguém apagou, ou se é de antes do cadastro, vira manual.
      const sozinha = !!conta?.ativa && c.pagamento !== 'manual' && vencimento >= c.automatico_desde && !jaLancada.has(c.id + m);
      itens.push({ tipo: 'fixa', nome: nomeNoMes(c, m), valor: informado.get(c.id + m) ?? c.valor ?? null, vencimento, caixa_id: c.caixa_id, fixa: c, competencia: m, sozinha: sozinha ? c.pagamento : null, conta });
    }
  }
  return itens.sort((a, b) => a.vencimento.localeCompare(b.vencimento));
}

// Quanto já está comprometido em cada mês a partir do início (o que atrasou soma no primeiro), pelo mês em que o dinheiro sai: o que vai no cartão conta no mês da fatura.
export function comprometido(inicio, n, caixaId, contas, fixas, lancs, valores = [], sozinhas = []) {
  const meses = Array.from({ length: n }, (_, i) => ({ mes: somaMeses(inicio, i), fixas: 0, parcelas: 0, semValor: 0, itens: [] }));
  const por = new Map(meses.map((m) => [m.mes, m])), ultimo = meses[n - 1].mes;
  const somar = (mes, tipo, nome, valor) => { const m = por.get(mes); if (!m) return; if (valor == null) m.semValor++; else m[tipo] += valor; m.itens.push({ nome, valor, tipo }); };
  for (const f of faturasAbertas(contas, lancs)) if (f.conta.caixa_id === caixaId) somar(f.fatura < inicio ? inicio : f.fatura, 'parcelas', 'Fatura ' + f.conta.nome, f.valor);
  const feitas = new Set([...lancs.filter((l) => l.conta_fixa_id), ...sozinhas].map((l) => l.conta_fixa_id + l.competencia)), pagas = new Set(lancs.filter((l) => l.conta_fixa_id).map((l) => l.conta_fixa_id + l.competencia));
  const informado = new Map(valores.map((v) => [v.conta_fixa_id + v.competencia, v.valor]));
  for (const c of fixas) {
    if (!c.ativa || c.caixa_id !== caixaId) continue;
    const cartao = c.pagamento === 'cartao' && contas.find((x) => x.id === c.conta_id && x.ativa);
    for (let m = c.inicio; m <= ultimo && (!c.fim || m <= c.fim); m = somaMeses(m, 1)) {
      if (pagas.has(c.id + m)) continue;
      const vence = c.dia ? diaNoMes(m, c.dia) : m, noCartao = cartao && vence >= c.automatico_desde && !feitas.has(c.id + m);
      const atrasada = !noCartao && m < inicio;
      if (atrasada && !c.dia) continue; // sem dia, não dá para dizer que atrasou
      somar(noCartao ? faturaDe(vence, cartao) : atrasada ? inicio : m, c.parcela_inicial ? 'parcelas' : 'fixas', nomeNoMes(c, m), informado.get(c.id + m) ?? c.valor ?? null);
    }
  }
  return meses;
}
// Gastos por categoria até hoje contra o mesmo período do mês anterior. No último dia do mês, compara os meses inteiros.
export function compararCategorias(hoje, caixaId, contas, lancs) {
  const mes = mesDe(hoje), antes = somaMeses(mes, -1), [a, m, d] = partes(hoje);
  const corte = d === ultimoDia(a, m) ? diaNoMes(antes, 31) : diaNoMes(antes, d), doCaixa = new Set(contas.filter((c) => c.caixa_id === caixaId).map((c) => c.id));
  const cats = new Map(), r = { corte, total: 0, antes: 0, itens: [] };
  for (const l of lancs) {
    if (l.tipo !== 'gasto' || !doCaixa.has(l.conta_id)) continue;
    const k = l.data >= mes && l.data <= hoje ? 'valor' : l.data >= antes && l.data <= corte ? 'antes' : null;
    if (!k) continue;
    if (!cats.has(l.categoria_id)) cats.set(l.categoria_id, { id: l.categoria_id, valor: 0, antes: 0 });
    cats.get(l.categoria_id)[k] += l.valor; r[k === 'valor' ? 'total' : 'antes'] += l.valor;
  }
  r.itens = [...cats.values()].sort((x, y) => y.valor - x.valor || y.antes - x.antes);
  return r;
}

// Tudo que está parcelado: parcelamentos cadastrados e compras parceladas no cartão. Parcela do cartão conta como paga quando a fatura dela é quitada.
export function parcelamentos(caixaId, contas, fixas, lancs) {
  const l = [], abertas = new Set(faturasAbertas(contas, lancs).map((f) => f.cartao + f.fatura));
  for (const f of fixas) {
    if (!f.ativa || !f.parcela_inicial || f.caixa_id !== caixaId) continue;
    const total = totalParcelas(f), pagas = Math.min(total, f.parcela_inicial - 1 + lancs.filter((x) => x.conta_fixa_id === f.id).length);
    l.push({ nome: f.nome, conta: contas.find((c) => c.id === f.conta_id), valor: f.valor, total, pagas, resta: (total - pagas) * f.valor, fim: f.fim, fixa: f });
  }
  const grupos = new Map(), doCaixa = new Map(contas.filter((c) => c.caixa_id === caixaId).map((c) => [c.id, c]));
  for (const x of lancs) if (x.grupo && x.parcelas && doCaixa.has(x.conta_id)) grupos.set(x.grupo, [...(grupos.get(x.grupo) || []), x]);
  for (const g of grupos.values()) {
    g.sort((a, b) => a.parcela - b.parcela);
    const falta = g.filter((x) => abertas.has(x.conta_id + x.fatura)), fim = g[g.length - 1];
    l.push({ nome: g[0].descricao || null, categoria_id: g[0].categoria_id, conta: doCaixa.get(g[0].conta_id), valor: (falta[0] || fim).valor, total: fim.parcelas, pagas: fim.parcelas - falta.length, resta: falta.reduce((s, x) => s + x.valor, 0), fim: fim.fatura, compra: g });
  }
  return l.sort((a, b) => (a.resta === 0) - (b.resta === 0) || a.fim.localeCompare(b.fim));
}
export const previstaEm = (e, mes) => e.ativa && e.inicio <= mes && (!e.fim || e.fim >= mes);
// Equilíbrio mês a mês, pelo dinheiro que entra e sai das contas: sobra anterior + entradas - saídas - metas.
// Parte do saldo real no fim do mês passado. A compra no cartão só sai quando a fatura vence, então não conta duas vezes.
export function equilibrio(hoje, n, caixaId, { contas, fixas, lancs, valores, sozinhas, metas, entradas }) {
  const mes = mesDe(hoje), minhas = contas.filter((c) => c.caixa_id === caixaId && c.tipo !== 'cartao' && c.ativa), ids = new Set(minhas.map((c) => c.id));
  const sal = saldos(minhas, lancs, somaDias(mes, -1)), prev = comprometido(mes, n, caixaId, contas, fixas, lancs, valores, sozinhas);
  const recebidas = new Set(lancs.filter((l) => l.entrada_id).map((l) => l.entrada_id + l.entrada_mes));
  const meta = metas.filter((m) => m.ativa && m.caixa_id === caixaId).map((m) => ({ m, p: progressoMeta(m, lancs, hoje) })).filter((x) => x.p.porMes && !x.p.atrasada);
  let sobra = Object.values(sal).reduce((s, v) => s + v, 0);
  return prev.map((c, i) => {
    const r = { mes: c.mes, anterior: sobra, entrou: 0, aEntrar: 0, saiu: 0, aSair: c.fixas + c.parcelas, guardado: 0, aGuardar: 0, semValor: c.semValor, entradas: [], saidas: [...c.itens], metas: [] };
    for (const l of lancs) {
      if (mesDe(l.data) !== c.mes) continue;
      const de = ids.has(l.conta_id), para = ids.has(l.conta_destino_id), ja = l.data <= hoje;
      if (l.tipo === 'meta' || l.tipo === 'resgate') { if (de) r[ja ? 'guardado' : 'aGuardar'] += l.tipo === 'meta' ? l.valor : -l.valor; }
      else if (l.tipo === 'receita' ? de : para && !de) { if (ja) r.entrou += l.valor; else { r.aEntrar += l.valor; r.entradas.push({ nome: l.descricao || 'Entrada', valor: l.valor }); } }
      else if (de && !para) { if (ja) r.saiu += l.valor; else { r.aSair += l.valor; r.saidas.push({ nome: l.descricao || 'Saída', valor: l.valor }); } }
    }
    for (const e of entradas) {
      if (!previstaEm(e, c.mes) || recebidas.has(e.id + c.mes)) continue;
      if (e.caixa_id === caixaId) { r.aEntrar += e.valor; r.entradas.push({ nome: e.nome, valor: e.valor }); }
      else if (e.origem_caixa_id === caixaId) { r.aSair += e.valor; r.saidas.push({ nome: e.nome, valor: e.valor }); }
    }
    // Prazo neste mês: guarda agora. Senão, uma parte por mês, do mês que vem até o prazo.
    for (const { m, p } of meta) {
      const k = Math.max(1, p.meses), v = p.meses === 0 ? (i === 0 ? p.falta : 0) : i >= 1 && i <= k ? Math.min(p.porMes, p.falta - p.porMes * (i - 1)) : 0;
      if (v > 0) { r.aGuardar += v; r.metas.push({ nome: m.nome, valor: v }); }
    }
    r.disponivel = r.anterior + r.entrou + r.aEntrar;
    r.fim = sobra = r.disponivel - r.saiu - r.aSair - r.guardado - r.aGuardar;
    return r;
  });
}
// Entradas previstas ainda não recebidas que combinam com o lançamento, no mês dele e no seguinte.
export function entradasAbertas(l, contas, entradas, lancs) {
  const cx = (id) => contas.find((c) => c.id === id)?.caixa_id, feitas = new Set(lancs.filter((x) => x.entrada_id && (!l.id || x.id !== l.id)).map((x) => x.entrada_id + x.entrada_mes)), mes = mesDe(l.data);
  const serve = (e) => (l.tipo === 'receita' ? !e.origem_caixa_id && (!l.conta_id || cx(l.conta_id) === e.caixa_id) : l.tipo === 'transferencia' && l.conta_id && l.conta_destino_id && cx(l.conta_id) === e.origem_caixa_id && cx(l.conta_destino_id) === e.caixa_id);
  const l2 = [mes, somaMeses(mes, 1)]; if (l.entrada_mes && !l2.includes(l.entrada_mes)) l2.push(l.entrada_mes);
  return l2.flatMap((m) => entradas.filter((e) => (previstaEm(e, m) || (e.id === l.entrada_id && m === l.entrada_mes)) && serve(e) && !feitas.has(e.id + m)).map((e) => ({ e, mes: m })));
}
