import { SUPABASE_URL, SUPABASE_CHAVE } from './config.js';
import * as F from './financas.js';
import { interpretar, naturezaEntre, normal } from './leitor.js';

// O GitHub Pages não permite cabeçalho contra moldura; então o app se recusa a abrir dentro de outro site.
if (window.top !== window.self) throw new Error('Abra o app direto no endereço dele.');

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_CHAVE);
const app = document.getElementById('app'), folha = document.getElementById('folha');
const S = { eu: null, aba: 'lancar', mes: F.mesDe(F.hoje()), caixa: null, rascunho: '', membros: [], caixas: [], contas: [], categorias: [], metas: [], fixas: [], lancs: [] };

const TIPOS = { gasto: 'Gasto', receita: 'Entrada', transferencia: 'Transferência', pagamento_fatura: 'Pagamento de fatura', meta: 'Guardar na meta', resgate: 'Tirar da meta' };
const FORMAS = { pix: 'Pix', debito: 'Débito', dinheiro: 'Dinheiro', boleto: 'Boleto', transferencia: 'Transferência', credito: 'Crédito' };
const NATUREZAS = { pro_labore: 'Pró-labore', retirada: 'Retirada', aporte: 'Aporte', repasse: 'Repasse' };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMes = (m) => { const [a, n] = F.partes(m); return `${MESES[n - 1]} de ${a}`; };
const dia = (d) => { const [a, m, x] = d.split('-'); return `${x}/${m}` + (a === F.hoje().slice(0, 4) ? '' : '/' + a.slice(2)); };
const de = (lista, id) => lista.find((x) => x.id === id);
const pessoa = (id) => S.membros.find((m) => m.user_id === id)?.nome || 'Alguém';

// Monta elementos sem innerHTML, então texto digitado nunca vira código.
function h(tag, attrs, ...filhos) {
  const [nome, ...classes] = tag.split('.'), el = document.createElement(nome);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (['value', 'checked', 'disabled', 'hidden'].includes(k)) el[k] = v;
    else if (v != null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...filhos.flat(9).filter((f) => f != null && f !== false));
  return el;
}
let tAviso;
function avisar(t) { const a = document.getElementById('aviso'); a.textContent = t; a.classList.add('ver'); clearTimeout(tAviso); tAviso = setTimeout(() => a.classList.remove('ver'), 3200); }
function explicar(e) {
  const m = e?.message || '';
  if (e?.code === '23505') return /conta_fixa/.test(m) ? 'Esta conta já foi paga neste mês.' : 'Já existe um cadastro com esse nome.';
  if (e?.code === '23503') return 'Existem lançamentos ligados a este item.';
  if (/fetch|network|load failed/i.test(m)) return 'Sem conexão. Nada foi salvo; tente de novo.';
  if (/invalid login/i.test(m)) return 'E-mail ou senha não conferem.';
  return 'Não deu certo: ' + (m || 'erro desconhecido');
}
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }

/* ---------- dados ---------- */
async function tudo(tabela, ordem) {
  const linhas = [];
  for (let i = 0; ; i += 1000) {
    let c = db.from(tabela).select('*');
    ordem.forEach((o) => { c = c.order(o); });
    const lote = await q(c.range(i, i + 999));
    linhas.push(...lote);
    if (lote.length < 1000) return linhas;
  }
}
async function carregar() {
  const [membros, caixas, contas, categorias, metas, fixas, lancs] = await Promise.all([
    tudo('membros', ['criado_em', 'user_id']), tudo('caixas', ['criado_em', 'id']), tudo('contas', ['nome', 'id']), tudo('categorias', ['nome', 'id']),
    tudo('metas', ['criado_em', 'id']), tudo('contas_fixas', ['dia', 'id']), tudo('lancamentos', ['data', 'criado_em', 'id']),
  ]);
  Object.assign(S, { membros, caixas, contas, categorias, metas, fixas, lancs: lancs.reverse() });
  if (!de(S.caixas, S.caixa)) S.caixa = caixas.find((c) => c.tipo === 'casa')?.id;
}
// Executa uma gravação, recarrega e fecha a folha. Em erro, mostra e mantém o que foi digitado.
async function gravar(fn, ok, erroEl) {
  const botoes = [...folha.querySelectorAll('button')]; botoes.forEach((b) => { b.disabled = true; });
  try {
    await fn();
  } catch (e) {
    botoes.forEach((b) => { b.disabled = false; });
    if (erroEl) { erroEl.textContent = explicar(e); erroEl.hidden = false; erroEl.scrollIntoView({ block: 'nearest' }); } else avisar(explicar(e));
    return false;
  }
  // Só fecha depois de atualizar, para a tela não ser refeita enquanto a pessoa já digita o próximo.
  let aviso = ok;
  try { await carregar(); } catch { aviso += ' Sem conexão para atualizar a tela.'; }
  desenhar(); folha.close(); avisar(aviso); return true;
}

/* ---------- peças ---------- */
const campo = (rotulo, el) => h('label', null, rotulo, el);
const selecao = (opcoes, valor, attrs, vazio) => {
  const s = h('select', attrs, vazio != null && h('option', { value: '' }, vazio), opcoes.map(([v, t]) => h('option', { value: v }, t)));
  s.value = valor ?? ''; return s;
};
function abrir(titulo, ...conteudo) {
  folha.replaceChildren(h('div.topo', null, h('h1', null, titulo), h('button.texto', { type: 'button', onclick: () => folha.close() }, 'Fechar')), ...conteudo.flat(9).filter(Boolean));
  if (!folha.open) folha.showModal();
  folha.scrollTop = 0;
}
function botaoConfirma(texto, acao) {
  let armado = false;
  const b = h('button.perigo', { type: 'button', onclick: () => {
    if (armado) return acao();
    armado = true; b.textContent = 'Toque de novo para confirmar'; setTimeout(() => { armado = false; b.textContent = texto; }, 4000);
  } }, texto);
  return b;
}
const erroCaixa = () => h('p.erro', { hidden: true, role: 'alert' });
function formulario(titulo, campos, aoSalvar, extra, textoSalvar = 'Salvar') {
  const erro = erroCaixa();
  abrir(titulo, h('form', { onsubmit: async (e) => {
    e.preventDefault(); erro.hidden = true;
    const msg = await aoSalvar(erro); if (typeof msg === 'string') { erro.textContent = msg; erro.hidden = false; }
  } }, erro, campos, h('button.principal.cheio', { type: 'submit' }, textoSalvar)), extra && h('div.acoes', null, extra));
}
const escolhaCaixa = () => S.caixas.filter((c) => c.ativa).length > 1 && h('div.fichas', null, S.caixas.filter((c) => c.ativa).map((c) =>
  h('button', { type: 'button', 'aria-pressed': String(c.id === S.caixa), onclick: () => { S.caixa = c.id; desenhar(); } }, c.nome)));
const topo = (titulo, acao) => h('div.topo', null, h('h1', null, titulo), acao);
const rotuloConta = (c) => { const cx = de(S.caixas, c.caixa_id); return c.nome + (cx && cx.tipo !== 'casa' ? ` (${cx.nome})` : ''); };

function linhaLanc(l) {
  const conta = de(S.contas, l.conta_id), dest = de(S.contas, l.conta_destino_id), cat = de(S.categorias, l.categoria_id), meta = de(S.metas, l.meta_id);
  const titulo = l.descricao || cat?.nome || (l.natureza && NATUREZAS[l.natureza]) || TIPOS[l.tipo];
  const onde = l.tipo === 'transferencia' || l.tipo === 'pagamento_fatura' ? `${conta?.nome} para ${dest?.nome}` : [conta?.nome, l.forma && conta?.tipo !== 'cartao' && FORMAS[l.forma]].filter(Boolean).join(', ');
  const sinal = { gasto: '-', receita: '+' }[l.tipo] || '';
  return h('button.item', { type: 'button', onclick: () => folhaLanc({ ...l }) },
    h('div', null, h('strong', null, titulo + (l.parcelas ? ` ${l.parcela}/${l.parcelas}` : '')),
      h('span.suave.pequeno', null, [onde, l.descricao && cat?.nome !== l.descricao && cat?.nome, meta?.nome, l.tipo !== 'gasto' && l.descricao && TIPOS[l.tipo]].filter(Boolean).join(' · '))),
    h('div.direita', null, h('strong.num', null, sinal + F.reais(l.valor)), h('span.suave.pequeno', null, `${dia(l.data)} · ${pessoa(l.criado_por)}`)));
}
const lista = (itens, vazio) => h('div.lista', null, itens.length ? itens : h('p.vazio', null, vazio));

/* ---------- lançamento ---------- */
function lancarTexto(texto) {
  const r = interpretar(texto, { contas: S.contas, categorias: S.categorias, metas: S.metas, hoje: F.hoje() });
  folhaLanc({ ...r, texto });
}
function folhaLanc(d) {
  const editando = !!d.id, erro = erroCaixa(), corpo = h('div');
  let valorTxt = d.valor ? F.reais(d.valor).replace('R$ ', '') : '', lembrar = true;
  const contas = S.contas.filter((c) => c.ativa || c.id === d.conta_id || c.id === d.conta_destino_id);
  const naoCartao = contas.filter((c) => c.tipo !== 'cartao'), cartoes = contas.filter((c) => c.tipo === 'cartao');
  const opc = (l, sugeridas) => [...l].sort((a, b) => (sugeridas?.includes(b.id) || 0) - (sugeridas?.includes(a.id) || 0)).map((c) => [c.id, rotuloConta(c)]);
  const muda = (k, redesenha) => (e) => { d[k] = e.target.value || null; if (redesenha) pintar(); };

  function pintar() {
    const conta = de(S.contas, d.conta_id), dest = de(S.contas, d.conta_destino_id), dupla = d.tipo === 'transferencia' || d.tipo === 'pagamento_fatura';
    const noCartao = d.tipo === 'gasto' && conta?.tipo === 'cartao';
    if (d.tipo !== 'gasto' && conta?.tipo === 'cartao') { d.conta_id = null; return pintar(); }
    if (dupla && dest && (dest.tipo === 'cartao') !== (d.tipo === 'pagamento_fatura')) { d.conta_destino_id = null; return pintar(); }
    d.natureza = d.tipo === 'transferencia' ? naturezaEntre(conta, dest, S.caixas, d.natureza) : null;
    const cats = S.categorias.filter((c) => c.tipo === d.tipo && (c.ativa || c.id === d.categoria_id));
    if (d.categoria_id && !cats.some((c) => c.id === d.categoria_id)) d.categoria_id = null;
    const abertas = d.tipo === 'pagamento_fatura' && dest ? F.faturasAbertas(S.contas, S.lancs.filter((l) => l.id !== d.id)).filter((f) => f.cartao === dest.id) : [];
    if (d.tipo === 'pagamento_fatura') {
      if (!abertas.some((f) => f.fatura === d.fatura)) d.fatura = abertas[0]?.fatura || (dest ? F.faturaDe(d.data, dest) : null);
      if (!valorTxt && abertas.length) valorTxt = F.reais(abertas.find((f) => f.fatura === d.fatura).valor).replace('R$ ', '');
    }
    const total = F.centavos(valorTxt), n = Number(d.parcelas) || 1;
    corpo.replaceChildren(...[
      campo('O que é', selecao(Object.entries(TIPOS), d.tipo, { onchange: (e) => { d.tipo = e.target.value; pintar(); }, disabled: !!d.parcelas && editando })),
      h('div.dupla', null,
        campo(d.parcelas && editando ? 'Valor desta parcela' : n > 1 ? 'Valor total' : 'Valor', h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00', value: valorTxt, oninput: (e) => { valorTxt = e.target.value; }, onchange: () => n > 1 && pintar() })),
        campo('Data', h('input', { type: 'date', value: d.data, required: true, onchange: (e) => { d.data = e.target.value || F.hoje(); pintar(); } }))),
      campo('Descrição', h('input', { value: d.descricao || '', maxlength: 200, autocomplete: 'off', oninput: (e) => { d.descricao = e.target.value; } })),
      campo(d.opcoes?.length && !d.conta_id ? 'Qual destas contas?' : dupla ? 'Sai de' : d.tipo === 'receita' || d.tipo === 'resgate' ? 'Entra em' : 'Conta ou cartão',
        selecao(opc(d.tipo === 'gasto' ? contas : naoCartao, d.opcoes), d.conta_id, { onchange: muda('conta_id', true) }, 'Escolha')),
      dupla && campo(d.tipo === 'pagamento_fatura' ? 'Cartão' : 'Vai para', selecao(opc(d.tipo === 'pagamento_fatura' ? cartoes : naoCartao, d.opcoesDestino), d.conta_destino_id, { onchange: muda('conta_destino_id', true) }, 'Escolha')),
      d.natureza && campo('Entre caixas, isto é', selecao(Object.entries(NATUREZAS), d.natureza, { onchange: muda('natureza') })),
      abertas.length > 0 && campo('Fatura', selecao(abertas.map((f) => [f.fatura, `Vence ${dia(f.vencimento)}: ${F.reais(f.valor)} em aberto`]), d.fatura, { onchange: muda('fatura') })),
      noCartao && !editando && campo('Parcelas', selecao([['', 'À vista'], ...Array.from({ length: 47 }, (_, i) => [i + 2, `${i + 2}x`])], d.parcelas, { onchange: muda('parcelas', true) })),
      noCartao && !editando && h('p.pequeno.suave', null, (n > 1 && total > 0 ? `${n}x de ${F.reais(Math.floor(total / n))}. ` : '') + `Entra na fatura que vence em ${dia(F.vencimentoFatura(F.faturaDe(d.data, conta), conta))}.`),
      (d.tipo === 'gasto' || d.tipo === 'receita') && !noCartao && campo('Forma', selecao(Object.entries(FORMAS).filter(([k]) => k !== 'credito'), d.forma === 'credito' ? null : d.forma, { onchange: muda('forma') }, 'Não informar')),
      (d.tipo === 'gasto' || d.tipo === 'receita') && campo('Categoria', selecao(cats.map((c) => [c.id, c.nome]), d.categoria_id, { onchange: muda('categoria_id', true) }, 'Escolha')),
      d.aprender && d.categoria_id && (d.tipo === 'gasto' || d.tipo === 'receita') && h('label.marca', null, h('input', { type: 'checkbox', checked: lembrar, onchange: (e) => { lembrar = e.target.checked; } }), `Lembrar que "${d.aprender}" é ${de(S.categorias, d.categoria_id).nome}`),
      (d.tipo === 'meta' || d.tipo === 'resgate') && campo('Meta', selecao(S.metas.filter((m) => m.ativa || m.id === d.meta_id).map((m) => [m.id, m.nome]), d.meta_id, { onchange: muda('meta_id') }, S.metas.length ? 'Escolha' : 'Crie uma meta na aba Metas')),
    ].filter(Boolean));
  }

  async function salvar(e) {
    e.preventDefault(); erro.hidden = true;
    const falta = (t) => { erro.textContent = t; erro.hidden = false; erro.scrollIntoView({ block: 'nearest' }); };
    const valor = F.centavos(valorTxt), conta = de(S.contas, d.conta_id), dest = de(S.contas, d.conta_destino_id);
    if (!(valor > 0)) return falta('Informe o valor.');
    if (!conta) return falta('Escolha a conta.');
    const dupla = d.tipo === 'transferencia' || d.tipo === 'pagamento_fatura', comCat = d.tipo === 'gasto' || d.tipo === 'receita', comMeta = d.tipo === 'meta' || d.tipo === 'resgate';
    if (dupla && !dest) return falta('Escolha para onde vai.');
    if (dupla && dest.id === conta.id) return falta('A origem e o destino são a mesma conta.');
    if (comCat && !d.categoria_id) return falta('Escolha a categoria.');
    if (comMeta && !d.meta_id) return falta('Escolha a meta.');
    if (d.tipo === 'resgate' && valor > F.progressoMeta(de(S.metas, d.meta_id), S.lancs.filter((l) => l.id !== d.id), F.hoje()).guardado) return falta('A meta não tem esse valor guardado.');
    const cartao = d.tipo === 'gasto' && conta.tipo === 'cartao';
    const base = { tipo: d.tipo, valor, data: d.data, descricao: (d.descricao || '').trim(), conta_id: conta.id, conta_destino_id: dupla ? dest.id : null, natureza: d.natureza,
      forma: cartao ? 'credito' : comCat ? (d.forma === 'credito' ? null : d.forma) : d.tipo === 'transferencia' ? 'transferencia' : null,
      categoria_id: comCat ? d.categoria_id : null, meta_id: comMeta ? d.meta_id : null, fatura: d.tipo === 'pagamento_fatura' ? d.fatura : null };
    const fixa = d.conta_fixa_id && comCat ? { conta_fixa_id: d.conta_fixa_id, competencia: d.competencia } : { conta_fixa_id: null, competencia: null };
    await gravar(async () => {
      if (editando) {
        const antes = S.lancs.find((l) => l.id === d.id);
        if (cartao) base.fatura = antes.fatura && antes.data === d.data && antes.conta_id === conta.id ? antes.fatura : F.faturaDe(d.data, conta);
        // Fora do cartão, a compra deixa de ser parcela.
        await q(db.from('lancamentos').update({ ...base, ...fixa, ...(cartao ? {} : { parcela: null, parcelas: null, grupo: null }) }).eq('id', d.id).select('id').single());
      } else {
        const n = fixa.conta_fixa_id ? 1 : Number(d.parcelas) || 1;
        const linhas = cartao ? F.parcelar({ ...base, parcelas: n }, conta, crypto.randomUUID()) : [base];
        await q(db.from('lancamentos').insert(linhas.map((l) => ({ ...l, ...fixa }))));
        S.rascunho = '';
        const cat = de(S.categorias, d.categoria_id);
        if (d.aprender && lembrar && comCat && cat) {
          // Falhar aqui não invalida o gasto, que já foi salvo.
          await db.from('categorias').update({ palavras: [...new Set([...cat.palavras, d.aprender])] }).eq('id', cat.id);
        }
      }
    }, 'Salvo.', erro);
  }
  pintar();
  const apagar = (filtro) => gravar(() => q(filtro(db.from('lancamentos').delete())), 'Apagado.', erro);
  abrir(editando ? 'Editar lançamento' : d.titulo || 'Confere?', h('form', { onsubmit: salvar }, erro, corpo, h('button.principal.cheio', { type: 'submit' }, 'Salvar')),
    editando && h('p.pequeno.suave', { style: 'margin-top:12px' }, `Lançado por ${pessoa(d.criado_por)}.`),
    editando && h('div.acoes', null, botaoConfirma(d.parcelas ? 'Apagar esta parcela' : 'Apagar', () => apagar((x) => x.eq('id', d.id))),
      d.grupo && botaoConfirma('Apagar a compra toda', () => apagar((x) => x.eq('grupo', d.grupo)))));
}

/* ---------- telas ---------- */
const telas = {
  lancar() {
    const mes = F.mesDe(F.hoje()), casa = S.caixas.find((c) => c.tipo === 'casa'), r = F.resumoMes(mes, casa.id, S.contas, S.lancs);
    const entrada = h('input', { value: S.rascunho, placeholder: 'mercado 180 pix nubank', 'aria-label': 'O que você gastou?', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'go', oninput: (e) => { S.rascunho = e.target.value; } });
    const somar = (p) => { entrada.value = S.rascunho = (entrada.value.trim() + ' ' + p).trim() + ' '; entrada.focus(); };
    const recentes = [...S.lancs].sort((a, b) => b.criado_em.localeCompare(a.criado_em) || (a.parcela || 0) - (b.parcela || 0)).filter((l) => !l.parcela || l.parcela === 1).slice(0, 12);
    return [topo('Contas da Casa', h('button.texto', { type: 'button', onclick: () => ir('ajustes') }, 'Ajustes')),
      h('p.suave', { style: 'margin:0' }, `Sobra da casa em ${MESES[F.partes(mes)[1] - 1]}`),
      h('div.grande.num' + (r.sobra < 0 ? '.alerta' : ''), null, F.reais(r.sobra)),
      h('p.suave.pequeno', null, `${F.reais(r.entradas + r.recebidoOutros)} entraram, ${F.reais(r.gastos)} gastos, ${F.reais(r.guardado)} para metas`),
      S.contas.length ? [
        h('form.lancar', { onsubmit: (e) => { e.preventDefault(); if (entrada.value.trim()) lancarTexto(entrada.value.trim()); } }, entrada, h('button.principal', { type: 'submit' }, 'Lançar')),
        h('div.fichas', null, ['pix', 'crédito', 'débito', 'ontem', ...new Set(S.contas.filter((c) => c.ativa).map((c) => c.nome))].map((p) => h('button', { type: 'button', onclick: () => somar(p) }, p))),
        h('p.suave.pequeno', { style: 'margin-top:8px' }, 'Também entende: "geladeira 3000 10x crédito", "recebi 5000 salário", "guardei 300 casamento", "transferi 500 do itaú para nubank".'),
      ] : h('div.caixa', { style: 'margin-top:20px' }, h('p', null, 'Para começar, cadastre as contas e os cartões que vocês usam.'), h('button.principal.cheio', { type: 'button', onclick: () => folhaConta() }, 'Cadastrar primeira conta')),
      h('h2', null, 'Últimos lançamentos'), lista(recentes.map(linhaLanc), 'Nada lançado ainda.')];
  },
  mes() {
    const r = F.resumoMes(S.mes, S.caixa, S.contas, S.lancs), casa = de(S.caixas, S.caixa).tipo === 'casa';
    const doCaixa = new Set(S.contas.filter((c) => c.caixa_id === S.caixa).map((c) => c.id));
    const doMes = S.lancs.filter((l) => F.mesDe(l.data) === S.mes && (doCaixa.has(l.conta_id) || doCaixa.has(l.conta_destino_id)));
    const cats = Object.entries(r.porCategoria).sort((a, b) => b[1] - a[1]), maior = cats[0]?.[1] || 1;
    const linha = (t, v, c = '') => h('div.linha' + c, null, h('span', null, t), h('span.num', null, F.reais(v)));
    const sal = F.saldos(S.contas, S.lancs, F.hoje()), andar = (n) => () => { S.mes = F.somaMeses(S.mes, n); desenhar(); };
    return [h('div.topo', null, h('button', { type: 'button', 'aria-label': 'Mês anterior', onclick: andar(-1) }, '‹'), h('h1', null, nomeMes(S.mes)), h('button', { type: 'button', 'aria-label': 'Próximo mês', onclick: andar(1) }, '›')),
      escolhaCaixa(),
      h('div.lista.conta-mes', { style: 'margin-top:8px' }, linha('Entradas', r.entradas), r.recebidoOutros > 0 && linha(casa ? 'Veio das empresas' : 'Veio de outros caixas', r.recebidoOutros), linha('Gastos', -r.gastos),
        r.enviadoOutros > 0 && linha(casa ? 'Foi para as empresas' : 'Foi para outros caixas', -r.enviadoOutros), r.guardado !== 0 && linha('Metas', -r.guardado), linha('Sobra', r.sobra, '.total')),
      h('h2', null, 'Para onde foi o dinheiro'),
      lista(cats.map(([id, v]) => h('button.item.cat', { type: 'button', onclick: () => abrir(de(S.categorias, id).nome, lista(doMes.filter((l) => l.tipo === 'gasto' && l.categoria_id === id && doCaixa.has(l.conta_id)).map(linhaLanc))) },
        h('div.linha', null, h('span', null, de(S.categorias, id).nome), h('span.num', null, `${F.reais(v)} · ${Math.round(v / r.gastos * 100)}%`)), h('div.barra', null, h('i', { style: `width:${v / maior * 100}%` })))), 'Nenhum gasto neste mês.'),
      cats.length > 0 && [h('h2', null, 'Quem lançou os gastos'), h('div.lista.conta-mes', null, Object.entries(r.porPessoa).map(([id, v]) => linha(pessoa(id), v)))],
      S.mes === F.mesDe(F.hoje()) && [h('h2', null, 'Saldo hoje'), h('div.lista.conta-mes', null, S.contas.filter((c) => c.caixa_id === S.caixa && c.ativa && c.tipo !== 'cartao').map((c) => linha(c.nome, sal[c.id])))],
      h('h2', null, 'Lançamentos do mês'), lista(doMes.map(linhaLanc), 'Nada lançado neste mês.')];
  },
  metas() {
    const hoje = F.hoje(), itens = S.metas.filter((m) => m.ativa).map((m) => ({ m, p: F.progressoMeta(m, S.lancs, hoje) }));
    const porMes = itens.reduce((s, i) => s + (i.p.porMes || 0), 0);
    const mover = (tipo, m) => folhaLanc({ tipo, meta_id: m.id, data: hoje, descricao: '', titulo: tipo === 'meta' ? `Guardar para ${m.nome}` : `Tirar de ${m.nome}` });
    return [topo('Metas', h('button', { type: 'button', onclick: () => folhaMeta() }, 'Nova meta')),
      porMes > 0 && h('p', null, 'Para cumprir os prazos, separem ', h('strong.num', null, F.reais(porMes)), ' por mês, antes de gastar.'),
      itens.length ? itens.map(({ m, p }) => h('div.caixa', null,
        h('div.linha', null, h('strong', null, m.nome), h('button.texto', { type: 'button', style: 'min-height:0;padding:0', onclick: () => folhaMeta(m) }, 'Editar')),
        h('div.num', { style: 'font-size:1.4rem;font-weight:650' }, F.reais(p.guardado)), h('span.suave.pequeno', null, `de ${F.reais(m.valor_alvo)}, ${Math.floor(p.guardado / m.valor_alvo * 100)}%`),
        h('div.barra', null, h('i', { style: `width:${Math.min(100, p.guardado / m.valor_alvo * 100)}%` })),
        h('p.pequeno' + (p.atrasada ? '.alerta' : '.suave'), { style: 'margin-top:8px' }, p.falta === 0 ? 'Meta cumprida.' : p.atrasada ? `O prazo passou e faltam ${F.reais(p.falta)}.` : p.porMes ? `Faltam ${F.reais(p.falta)}: ${F.reais(p.porMes)} por mês até ${nomeMes(F.mesDe(m.prazo))}.` : `Faltam ${F.reais(p.falta)}. Defina um prazo para saber quanto separar por mês.`),
        h('div.acoes', null, h('button.principal', { type: 'button', onclick: () => mover('meta', m) }, 'Guardar'), p.guardado > 0 && h('button', { type: 'button', onclick: () => mover('resgate', m) }, 'Tirar'))))
        : h('div.lista', null, h('p.vazio', null, 'Crie a primeira meta com valor e prazo. O app calcula quanto separar por mês.'))];
  },
  vencer() {
    const hoje = F.hoje(), prox = F.somaMeses(F.mesDe(hoje), 1), itens = F.aVencer(prox, S.contas, S.fixas, S.lancs);
    const depois = F.faturasAbertas(S.contas, S.lancs).filter((f) => f.fatura > prox).reduce((s, f) => s + f.valor, 0);
    const pagar = (i) => i.tipo === 'fatura'
      ? folhaLanc({ tipo: 'pagamento_fatura', data: hoje, descricao: '', valor: i.valor, conta_destino_id: i.fatura.cartao, fatura: i.fatura.fatura, titulo: 'Pagar fatura' })
      : folhaLanc({ tipo: 'gasto', data: hoje, descricao: i.nome, valor: i.valor, categoria_id: i.fixa.categoria_id, conta_fixa_id: i.fixa.id, competencia: i.competencia, titulo: 'Pagar ' + i.nome });
    const bloco = (t, l) => l.length > 0 && [h('h2', null, `${t}: ${F.reais(l.reduce((s, i) => s + i.valor, 0))}`), h('div.lista', null, l.map((i) => h('div.item', null,
      h('div', null, h('strong', null, i.nome), h('span.pequeno' + (i.vencimento < hoje ? '.alerta' : '.suave'), null, [(i.vencimento < hoje ? 'Venceu ' : 'Vence ') + dia(i.vencimento), i.tipo === 'fatura' && (hoje < i.fatura.fechamento ? `fecha ${dia(i.fatura.fechamento)}` : 'fechada'), i.caixa_id !== S.caixas.find((c) => c.tipo === 'casa').id && de(S.caixas, i.caixa_id).nome].filter(Boolean).join(' · ')), h('div.num', null, F.reais(i.valor))),
      h('button', { type: 'button', onclick: () => pagar(i) }, 'Pagar'))))];
    const mes = F.mesDe(hoje);
    return [topo('A vencer', h('button', { type: 'button', onclick: () => folhaFixa() }, 'Nova conta')),
      itens.length ? [bloco('Atrasadas', itens.filter((i) => i.vencimento < hoje)), bloco(`Ainda em ${MESES[F.partes(mes)[1] - 1]}`, itens.filter((i) => i.vencimento >= hoje && F.mesDe(i.vencimento) === mes)), bloco(MESES[F.partes(prox)[1] - 1][0].toUpperCase() + MESES[F.partes(prox)[1] - 1].slice(1), itens.filter((i) => i.vencimento >= prox))]
        : h('div.lista', null, h('p.vazio', null, 'Nada a vencer até o fim do mês que vem.')),
      depois > 0 && h('p.suave', { style: 'margin-top:16px' }, `Faturas seguintes já somam ${F.reais(depois)} em parcelas.`),
      h('h2', null, 'Contas cadastradas'), lista(S.fixas.filter((f) => f.ativa).map((f) => h('button.item', { type: 'button', onclick: () => folhaFixa(f) }, h('div', null, h('strong', null, f.nome), h('span.suave.pequeno', null, f.fim === f.inicio ? `Só em ${nomeMes(f.inicio)}, dia ${f.dia}` : `Todo dia ${f.dia}` + (f.fim ? ` até ${nomeMes(f.fim)}` : ''))), h('span.num', null, F.reais(f.valor)))), 'Cadastre aluguel, luz, internet e o que mais se repete.')];
  },
  ajustes() {
    const item = (t, sub, fn) => h('button.item', { type: 'button', onclick: fn }, h('div', null, h('strong', null, t), sub && h('span.suave.pequeno', null, sub)), h('span.suave', null, 'Editar'));
    return [topo('Ajustes', h('button.texto', { type: 'button', onclick: () => ir('lancar') }, 'Voltar')),
      h('div.topo', { style: 'margin:0' }, h('h2', null, 'Contas e cartões'), h('button.texto', { type: 'button', onclick: () => folhaConta() }, 'Adicionar')),
      lista(S.contas.filter((c) => c.ativa).map((c) => item(rotuloConta(c), c.tipo === 'cartao' ? `Cartão, fecha dia ${c.dia_fechamento}, vence dia ${c.dia_vencimento}` : c.tipo === 'dinheiro' ? 'Dinheiro vivo' : 'Conta', () => folhaConta(c))), 'Nenhuma conta ainda.'),
      h('div.topo', { style: 'margin:0' }, h('h2', null, 'Caixas'), h('button.texto', { type: 'button', onclick: () => folhaCaixa() }, 'Adicionar empresa')),
      lista(S.caixas.filter((c) => c.ativa).map((c) => item(c.nome, c.tipo === 'casa' ? 'O caixa de vocês dois' : 'Empresa, com caixa separado', () => folhaCaixa(c)))),
      h('div.topo', { style: 'margin:0' }, h('h2', null, 'Categorias e palavras'), h('button.texto', { type: 'button', onclick: () => folhaCategoria() }, 'Adicionar')),
      lista(S.categorias.filter((c) => c.ativa).map((c) => item(c.nome, (c.tipo === 'receita' ? 'Entrada. ' : '') + (c.palavras.slice(0, 6).join(', ') || 'Sem palavras'), () => folhaCategoria(c)))),
      h('h2', null, 'Pessoas'), h('div.lista', null, S.membros.map((m) => h('div.item', null, h('strong', null, m.nome + (m.user_id === S.eu ? ' (você)' : '')), m.user_id !== S.eu && h('button', { type: 'button', onclick: () => gerarCodigo(m) }, 'Nova senha')))),
      h('div.acoes', null, h('button', { type: 'button', onclick: () => gerarCodigo() }, 'Convidar pessoa'), h('button', { type: 'button', onclick: folhaSenha }, 'Trocar minha senha')),
      h('h2', null, 'Seus dados'), h('p.suave.pequeno', null, 'O plano gratuito do banco não faz backup. Baixe uma cópia de vez em quando.'),
      h('div.acoes', null, h('button', { type: 'button', onclick: exportarCSV }, 'Baixar planilha'), h('button', { type: 'button', onclick: exportarTudo }, 'Baixar cópia completa')),
      h('div.acoes', { style: 'margin-top:28px' }, botaoConfirma('Sair', async () => { await db.auth.signOut({ scope: 'local' }); location.reload(); }))];
  },
};
const ABAS = { lancar: 'Lançar', mes: 'Mês', metas: 'Metas', vencer: 'A vencer' };
function ir(aba) { S.aba = aba; desenhar(); scrollTo(0, 0); }
function desenhar() {
  app.replaceChildren(h('main', null, telas[S.aba]()), h('nav.abas', { 'aria-label': 'Telas' }, Object.entries(ABAS).map(([k, t]) => h('button', { type: 'button', 'aria-current': S.aba === k ? 'page' : null, onclick: () => ir(k) }, t))));
}

/* ---------- cadastros ---------- */
const salvarEm = (tabela, item, dados) => () => q(item ? db.from(tabela).update(dados).eq('id', item.id).select('id').single() : db.from(tabela).insert(dados));
const arquivar = (tabela, item) => botaoConfirma('Arquivar', () => gravar(() => q(db.from(tabela).update({ ativa: false }).eq('id', item.id)), 'Arquivado. O histórico continua valendo.'));
const caixasAtivas = () => S.caixas.filter((c) => c.ativa).map((c) => [c.id, c.nome]);

function folhaConta(c) {
  const usada = c && S.lancs.some((l) => l.conta_id === c.id || l.conta_destino_id === c.id);
  const nome = h('input', { value: c?.nome || '', maxlength: 60, required: true, placeholder: 'Nubank Ana', autocomplete: 'off' });
  const caixa = selecao(caixasAtivas(), c?.caixa_id || S.caixa, { disabled: usada }), tipo = selecao([['conta', 'Conta bancária'], ['cartao', 'Cartão de crédito'], ['dinheiro', 'Dinheiro vivo']], c?.tipo || 'conta', { disabled: !!c, onchange: () => troca() });
  const saldo = h('input', { inputmode: 'decimal', value: c ? F.reais(c.saldo_inicial).replace('R$ ', '') : '', placeholder: '0,00' });
  const fecha = h('input', { type: 'number', min: 1, max: 31, value: c?.dia_fechamento || '' }), vence = h('input', { type: 'number', min: 1, max: 31, value: c?.dia_vencimento || '' });
  const bSaldo = campo(c ? 'Saldo de partida' : 'Saldo hoje', saldo), bDias = h('div.dupla', null, campo('Dia do fechamento', fecha), campo('Dia do vencimento', vence));
  const troca = () => { bSaldo.hidden = tipo.value === 'cartao'; bDias.hidden = tipo.value !== 'cartao'; };
  troca();
  formulario(c ? 'Editar conta' : 'Nova conta', [campo('Apelido', nome), campo('Tipo', tipo), campo('De quem é o dinheiro', caixa), bSaldo, bDias, h('p.pequeno.suave', null, 'Use só um apelido. Número de conta, cartão ou senha não entram aqui.')], (erro) => {
    const cartao = tipo.value === 'cartao', s = cartao || !saldo.value.trim() ? 0 : F.centavos(saldo.value);
    if (!nome.value.trim()) return 'Dê um apelido.'; if (Number.isNaN(s)) return 'O saldo não parece um valor.';
    if (cartao && !(fecha.value && vence.value)) return 'Informe os dias de fechamento e vencimento.';
    return gravar(salvarEm('contas', c, { nome: nome.value.trim(), tipo: tipo.value, caixa_id: caixa.value, saldo_inicial: s, dia_fechamento: cartao ? +fecha.value : null, dia_vencimento: cartao ? +vence.value : null }), 'Conta salva.', erro);
  }, c && arquivar('contas', c));
}
function folhaCaixa(c) {
  const nome = h('input', { value: c?.nome || '', maxlength: 60, required: true, autocomplete: 'off' });
  formulario(c ? 'Editar caixa' : 'Nova empresa', [campo('Nome', nome), !c && h('p.pequeno.suave', null, 'O dinheiro da empresa fica separado da casa. Quando passa de um para o outro, entra como pró-labore, retirada ou aporte.')],
    (erro) => (nome.value.trim() ? gravar(salvarEm('caixas', c, { nome: nome.value.trim(), ...(c ? {} : { tipo: 'empresa' }) }), 'Salvo.', erro) : 'Dê um nome.'),
    c?.tipo === 'empresa' && !S.contas.some((x) => x.caixa_id === c.id && x.ativa) && arquivar('caixas', c));
}
function folhaCategoria(c) {
  const nome = h('input', { value: c?.nome || '', maxlength: 40, required: true, autocomplete: 'off' }), tipo = selecao([['gasto', 'Gasto'], ['receita', 'Entrada']], c?.tipo || 'gasto', { disabled: !!c });
  const pal = h('input', { value: c?.palavras.join(', ') || '', autocapitalize: 'off', placeholder: 'padaria, feira' });
  formulario(c ? 'Editar categoria' : 'Nova categoria', [campo('Nome', nome), campo('Tipo', tipo), campo('Palavras que levam a ela, separadas por vírgula', pal)], (erro) => (nome.value.trim()
    ? gravar(salvarEm('categorias', c, { nome: nome.value.trim(), tipo: tipo.value, palavras: [...new Set(pal.value.split(',').map((p) => normal(p.trim())).filter(Boolean))] }), 'Categoria salva.', erro) : 'Dê um nome.'), c && arquivar('categorias', c));
}
function folhaMeta(m) {
  const nome = h('input', { value: m?.nome || '', maxlength: 60, required: true, placeholder: 'Casamento', autocomplete: 'off' }), alvo = h('input', { inputmode: 'decimal', value: m ? F.reais(m.valor_alvo).replace('R$ ', '') : '', placeholder: '0,00', required: true });
  const ja = h('input', { inputmode: 'decimal', value: m ? F.reais(m.guardado_inicial).replace('R$ ', '') : '', placeholder: '0,00' }), prazo = h('input', { type: 'date', value: m?.prazo || '' }), caixa = selecao(caixasAtivas(), m?.caixa_id || S.caixa, {});
  formulario(m ? 'Editar meta' : 'Nova meta', [campo('Nome', nome), h('div.dupla', null, campo('Quanto precisam', alvo), campo('Até quando', prazo)), campo('Já tinham guardado antes do app', ja), S.caixas.length > 1 && campo('Caixa', caixa),
    h('p.pequeno.suave', null, 'O valor guardado sai do saldo da conta e fica reservado na meta.')], (erro) => {
    const a = F.centavos(alvo.value), g = ja.value.trim() ? F.centavos(ja.value) : 0;
    if (!nome.value.trim()) return 'Dê um nome.'; if (!(a > 0)) return 'Informe quanto precisam.'; if (!(g >= 0)) return 'O valor já guardado não parece um valor.';
    return gravar(salvarEm('metas', m, { nome: nome.value.trim(), valor_alvo: a, guardado_inicial: g, prazo: prazo.value || null, caixa_id: caixa.value }), 'Meta salva.', erro);
  }, m && arquivar('metas', m));
}
function folhaFixa(f) {
  const mes = F.mesDe(F.hoje());
  const nome = h('input', { value: f?.nome || '', maxlength: 60, required: true, placeholder: 'Aluguel', autocomplete: 'off' }), valor = h('input', { inputmode: 'decimal', value: f ? F.reais(f.valor).replace('R$ ', '') : '', placeholder: '0,00', required: true });
  const d = h('input', { type: 'number', min: 1, max: 31, value: f?.dia || '', required: true }), caixa = selecao(caixasAtivas(), f?.caixa_id || S.caixa, {});
  const cat = selecao(S.categorias.filter((c) => c.tipo === 'gasto' && c.ativa).map((c) => [c.id, c.nome]), f?.categoria_id, {}, 'Escolher na hora de pagar');
  const inicio = h('input', { type: 'month', value: (f?.inicio || mes).slice(0, 7), required: true }), fim = h('input', { type: 'month', value: f?.fim?.slice(0, 7) || '' });
  const rep = selecao([['sempre', 'Todo mês'], ['ate', 'Todo mês até uma data'], ['uma', 'Só uma vez']], !f?.fim ? 'sempre' : f.fim === f.inicio ? 'uma' : 'ate', { onchange: () => { bFim.hidden = rep.value !== 'ate'; } });
  const bFim = campo('Último mês', fim); bFim.hidden = rep.value !== 'ate';
  formulario(f ? 'Editar conta a vencer' : 'Nova conta a vencer', [campo('Nome', nome), h('div.dupla', null, campo('Valor', valor), campo('Dia do vencimento', d)), campo('Repete', rep), h('div.dupla', null, campo('Primeiro mês', inicio), bFim), campo('Categoria', cat), S.caixas.length > 1 && campo('Caixa', caixa),
    h('p.pequeno.suave', null, 'Se o valor varia, coloque a média. Dá para ajustar na hora de pagar.')], (erro) => {
    const v = F.centavos(valor.value), i = inicio.value + '-01', fm = rep.value === 'uma' ? i : rep.value === 'ate' ? fim.value && fim.value + '-01' : null;
    if (!nome.value.trim()) return 'Dê um nome.'; if (!(v > 0)) return 'Informe o valor.'; if (!/^\d{4}-\d{2}-01$/.test(i)) return 'Informe o primeiro mês.';
    if (rep.value === 'ate' && !/^\d{4}-\d{2}-01$/.test(fm)) return 'Informe o último mês.'; if (fm && fm < i) return 'O último mês vem antes do primeiro.';
    return gravar(salvarEm('contas_fixas', f, { nome: nome.value.trim(), valor: v, dia: +d.value, inicio: i, fim: fm, categoria_id: cat.value || null, caixa_id: caixa.value }), 'Conta salva.', erro);
  }, f && arquivar('contas_fixas', f));
}
async function gerarCodigo(m) {
  try {
    const cod = await q(db.rpc('criar_convite', m ? { para: m.user_id } : {})), bonito = cod.match(/.{4}/g).join('-');
    abrir(m ? `Nova senha para ${m.nome}` : 'Convite', h('div.lista.codigo', null, bonito), h('p', { style: 'margin-top:12px' }, m ? `${m.nome} abre o app, toca em "Tenho um código" e escolhe a senha nova.` : 'A pessoa abre o app, toca em "Tenho um código" e cria o próprio acesso. Ela vai ver e editar tudo.'),
      h('p.suave.pequeno', null, 'Vale 7 dias e só pode ser usado uma vez.'), h('button.principal.cheio', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(bonito); avisar('Código copiado.'); } catch { avisar('Toque e segure o código para copiar.'); } } }, 'Copiar código'));
  } catch (e) { avisar(explicar(e)); }
}
function folhaSenha() {
  const s = h('input', { type: 'password', minlength: 8, required: true, autocomplete: 'new-password' });
  formulario('Trocar minha senha', [campo('Senha nova, com 8 caracteres ou mais', s)], (erro) => gravar(() => q(db.auth.updateUser({ password: s.value })), 'Senha trocada.', erro));
}

/* ---------- exportar ---------- */
function baixar(nome, conteudo, tipo) { const a = h('a', { href: URL.createObjectURL(new Blob([conteudo], { type: tipo })), download: nome }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
function exportarCSV() {
  // Aspas em tudo; texto que começaria uma fórmula no Excel ganha um apóstrofo.
  const cel = (v) => { let t = String(v ?? ''); if (/^[=+\-@\t]/.test(t) && !/^-?\d+,\d{2}$/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  const linhas = S.lancs.map((l) => { const c = de(S.contas, l.conta_id); return [l.data.split('-').reverse().join('/'), TIPOS[l.tipo], (l.valor / 100).toFixed(2).replace('.', ','), l.descricao, de(S.categorias, l.categoria_id)?.nome, c?.nome, de(S.contas, l.conta_destino_id)?.nome, FORMAS[l.forma], l.parcelas ? `${l.parcela} de ${l.parcelas}` : '', de(S.metas, l.meta_id)?.nome, NATUREZAS[l.natureza], de(S.caixas, c?.caixa_id)?.nome, pessoa(l.criado_por)]; });
  baixar(`contas-${F.hoje()}.csv`, '\ufeff' + [['Data', 'Tipo', 'Valor', 'Descrição', 'Categoria', 'Conta', 'Destino', 'Forma', 'Parcela', 'Meta', 'Entre caixas', 'Caixa', 'Quem lançou'], ...linhas].map((l) => l.map(cel).join(';')).join('\r\n'), 'text/csv');
}
function exportarTudo() { const { membros, caixas, contas, categorias, metas, fixas, lancs } = S; baixar(`contas-copia-${F.hoje()}.json`, JSON.stringify({ versao: 1, membros, caixas, contas, categorias, metas, contas_fixas: fixas, lancamentos: lancs }, null, 1), 'application/json'); }

/* ---------- entrada ---------- */
function telaEntrar(modo = 'entrar') {
  const erro = erroCaixa(), cod = h('input', { required: true, autocapitalize: 'characters', autocomplete: 'off' }), nome = h('input', { autocomplete: 'given-name', maxlength: 40 }), email = h('input', { type: 'email', autocomplete: 'username', inputmode: 'email' });
  const senha = h('input', { type: 'password', required: true, autocomplete: modo === 'entrar' ? 'current-password' : 'new-password', ...(modo === 'entrar' ? {} : { minlength: 8 }) });
  if (modo !== 'senha') email.required = true; if (modo === 'novo') nome.required = true;
  const botao = h('button.principal.cheio', { type: 'submit' }, { entrar: 'Entrar', novo: 'Criar meu acesso', senha: 'Trocar senha' }[modo]);
  const enviar = async (e) => {
    e.preventDefault(); erro.hidden = true; botao.disabled = true;
    try {
      let login = email.value.trim();
      if (modo !== 'entrar') {
        const { data, error } = await db.functions.invoke('cadastro', { body: { codigo: cod.value, senha: senha.value, ...(modo === 'novo' ? { nome: nome.value, email: login } : {}) } });
        if (error) { const c = await error.context?.json?.().catch(() => null); throw Object.assign(new Error(c?.erro || error.message), { pronto: !!c?.erro }); }
        login = data.email;
      }
      await q(db.auth.signInWithPassword({ email: login, password: senha.value }));
      await iniciar();
    } catch (x) { erro.textContent = x.pronto ? x.message : explicar(x); erro.hidden = false; botao.disabled = false; }
  };
  const link = (t, m) => h('button.texto', { type: 'button', onclick: () => telaEntrar(m) }, t);
  app.replaceChildren(h('main', { style: 'padding-top:12vh' }, h('h1', { style: 'font-size:1.9rem;margin-bottom:4px' }, 'Contas da Casa'), h('p.suave', { style: 'margin-bottom:24px' }, { entrar: 'Entre para lançar e acompanhar.', novo: 'Use o código que você recebeu para criar seu acesso.', senha: 'Use o código que você recebeu para escolher uma senha nova.' }[modo]),
    h('form', { onsubmit: enviar }, erro, modo !== 'entrar' && campo('Código', cod), modo === 'novo' && campo('Seu nome', nome), modo !== 'senha' && campo('E-mail', email), campo(modo === 'entrar' ? 'Senha' : 'Senha, com 8 caracteres ou mais', senha), botao),
    h('div.acoes', null, modo === 'entrar' ? link('Tenho um código', 'novo') : link('Já tenho acesso', 'entrar'), modo === 'novo' ? link('Esqueci a senha', 'senha') : modo === 'senha' && link('Primeiro acesso', 'novo'))));
}
async function iniciar() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return telaEntrar();
  S.eu = session.user.id;
  try { await carregar(); } catch (e) {
    return app.replaceChildren(h('div.vazio', null, h('p', null, explicar(e).replace('Nada foi salvo; tente', 'Tente')), h('button.principal', { type: 'button', onclick: () => location.reload() }, 'Tentar de novo')));
  }
  if (!S.membros.some((m) => m.user_id === S.eu)) {
    await db.auth.signOut({ scope: 'local' }); telaEntrar(); return avisar('Este login não tem acesso às contas.');
  }
  desenhar();
}
db.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT' && S.eu) { S.eu = null; if (folha.open) folha.close(); telaEntrar(); } });
// Ao voltar para o app, busca o que o outro lançou.
document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && S.eu && !folha.open) { try { await carregar(); if (!folha.open && document.activeElement?.tagName !== 'INPUT') desenhar(); } catch { /* sem sinal: mantém o que está na tela */ } } });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
iniciar();
