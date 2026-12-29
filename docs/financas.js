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

export function saldos(contas, lancs, ate) {
  const s = Object.fromEntries(contas.filter((c) => c.tipo !== 'cartao').map((c) => [c.id, c.saldo_inicial]));
  const mais = (id, v) => { if (id in s) s[id] += v; };
  for (const l of lancs) {
    if (l.data > ate) continue;
    mais(l.conta_id, l.tipo === 'receita' || l.tipo === 'resgate' ? l.valor : -l.valor);
    if (l.tipo === 'transferencia') mais(l.conta_destino_id, l.valor);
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

// O que ainda vai virar gasto até o fim do mês: contas fixas não lançadas, inclusive as sem dia de vencimento. Faturas ficam fora, porque as compras já contaram como gasto.
export function faltaLancar(mes, caixaId, contas, fixas, lancs, valores, sozinhas) {
  const pagas = new Set(lancs.filter((l) => l.conta_fixa_id).map((l) => l.conta_fixa_id + l.competencia)), noMes = (c) => c.inicio <= mes && (!c.fim || c.fim >= mes);
  const itens = [...aVencer(mes, contas, fixas, lancs, valores, sozinhas).filter((i) => i.tipo === 'fixa' && i.caixa_id === caixaId).map((i) => i.valor),
    ...fixas.filter((c) => c.ativa && !c.dia && c.caixa_id === caixaId && noMes(c) && !pagas.has(c.id + mes)).map((c) => c.valor)];
  return { valor: itens.reduce((s, v) => s + (v || 0), 0), semValor: itens.filter((v) => v == null).length };
}
// Quanto já está comprometido em cada um dos próximos meses, pelo mês em que o dinheiro sai: o que vai no cartão conta no mês da fatura.
export function comprometido(inicio, n, caixaId, contas, fixas, lancs, valores = [], sozinhas = []) {
  const meses = Array.from({ length: n }, (_, i) => ({ mes: somaMeses(inicio, i), fixas: 0, parcelas: 0, semValor: 0, itens: [] }));
  const por = new Map(meses.map((m) => [m.mes, m])), ultimo = meses[n - 1].mes;
  const somar = (mes, tipo, nome, valor) => { const m = por.get(mes); if (!m) return; if (valor == null) m.semValor++; else m[tipo] += valor; m.itens.push({ nome, valor, tipo }); };
  for (const f of faturasAbertas(contas, lancs)) if (f.conta.caixa_id === caixaId) somar(f.fatura, 'parcelas', 'Fatura ' + f.conta.nome, f.valor);
  const feitas = new Set([...lancs.filter((l) => l.conta_fixa_id), ...sozinhas].map((l) => l.conta_fixa_id + l.competencia)), pagas = new Set(lancs.filter((l) => l.conta_fixa_id).map((l) => l.conta_fixa_id + l.competencia));
  const informado = new Map(valores.map((v) => [v.conta_fixa_id + v.competencia, v.valor]));
  for (const c of fixas) {
    if (!c.ativa || c.caixa_id !== caixaId) continue;
    const cartao = c.pagamento === 'cartao' && contas.find((x) => x.id === c.conta_id && x.ativa);
    for (let m = c.inicio; m <= ultimo && (!c.fim || m <= c.fim); m = somaMeses(m, 1)) {
      if (pagas.has(c.id + m)) continue;
      const vence = c.dia ? diaNoMes(m, c.dia) : m, noCartao = cartao && vence >= c.automatico_desde && !feitas.has(c.id + m);
      somar(noCartao ? faturaDe(vence, cartao) : m, c.parcela_inicial ? 'parcelas' : 'fixas', nomeNoMes(c, m), informado.get(c.id + m) ?? c.valor ?? null);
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
