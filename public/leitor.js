// Entende "mercado 180 crédito nubank" sem IA: regras fixas + palavras cadastradas nas categorias.
import { centavos, somaDias, somaMeses, iso, partes, ultimoDia } from './financas.js';

export const normal = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const GENERICAS = new Set(['conta', 'cartao', 'banco', 'de', 'do', 'da', 'credito', 'debito', 'corrente', 'poupanca', 'pix', 'o', 'a', 'e']);
const SOLTAS = new Set(['de', 'do', 'da', 'dos', 'das', 'no', 'na', 'nos', 'nas', 'em', 'com', 'para', 'pra', 'pro', 'por', 'o', 'a', 'os', 'as', 'um', 'uma', 'e', 'via', 'conta', 'cartao', 'reais', 'real', 'r$', 'gastei', 'paguei', 'comprei', 'gasto', 'compra', 'pagamento', 'pago', 'recebi', 'meu', 'minha', 'dia', 'vezes', 'entrou', 'foi', 'valor']);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const achar = (texto, termo) => new RegExp(`(^|[^a-z0-9])${esc(termo)}(?=$|[^a-z0-9])`).exec(texto);

const TIPOS = [
  ['pagamento_fatura', /\bfatura\b/],
  ['transferencia', /\b(transferi|transferencia|transferir|transfere|passei|prolabore|aporte|retirada)\b/],
  ['resgate', /\b(resgatei|resgate|resgatar)\b/],
  ['meta', /\b(guardei|guardar|guardado|poupei|separei)\b/],
  ['receita', /\b(recebi|recebimento|entrou|entrada|ganhei)\b/],
];
const FORMAS = [
  ['credito', /\bcredito\b/], ['debito', /\bdebito\b/], ['pix', /\bpix\b/],
  ['boleto', /\bboleto\b/], ['dinheiro', /\b(dinheiro|especie)\b/],
];

// Devolve as contas empatadas com mais palavras em comum e o que casou no texto.
function acharContas(texto, contas) {
  let melhor = 0, achadas = [];
  for (const c of contas) {
    const nome = normal(c.nome), palavras = nome.split(/\s+/).filter((p) => p && !GENERICAS.has(p));
    const casou = palavras.filter((p) => achar(texto, p));
    const pontos = casou.length + (achar(texto, nome) ? 0.5 : 0);
    if (!pontos) continue;
    if (pontos > melhor) { melhor = pontos; achadas = []; }
    if (pontos === melhor) achadas.push({ conta: c, casou });
  }
  return achadas;
}

export function lerData(texto, hoje) {
  let m;
  if ((m = /\banteontem\b/.exec(texto))) return [somaDias(hoje, -2), m[0]];
  if ((m = /\bontem\b/.exec(texto))) return [somaDias(hoje, -1), m[0]];
  if ((m = /\bhoje\b/.exec(texto))) return [hoje, m[0]];
  const [ha, hm] = partes(hoje);
  if ((m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/.exec(texto))) {
    const d = +m[1], me = +m[2]; let a = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : ha;
    if (me >= 1 && me <= 12 && d >= 1 && d <= ultimoDia(a, me)) {
      if (!m[3] && iso(a, me, d) > hoje) a--;
      return [iso(a, me, d), m[0]];
    }
  }
  if ((m = /\bdia (\d{1,2})\b/.exec(texto)) && +m[1] >= 1 && +m[1] <= 31) {
    const d = +m[1];
    for (let i = 0; i < 3; i++) {
      const [a, me] = partes(somaMeses(iso(ha, hm, 1), -i));
      if (d <= ultimoDia(a, me) && iso(a, me, d) <= hoje) return [iso(a, me, d), m[0]];
    }
  }
  return [hoje, null];
}

export function lerValor(texto) {
  const re = /(r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(\s*mil\b)?(?![\d])/g;
  let melhor = null, m;
  while ((m = re.exec(texto))) {
    const antes = texto[m.index - 1], depois = texto[m.index + m[0].length];
    if ((antes && /[a-z0-9]/.test(antes)) || (depois && /[a-z]/.test(depois))) continue;
    const v = centavos(m[2]) * (m[3] ? 1000 : 1);
    if (!(v > 0)) continue;
    const peso = m[1] ? 3 : /,\d{1,2}$|\.\d{1,2}$/.test(m[2]) || m[3] ? 2 : 1;
    if (!melhor || peso > melhor.peso || (peso === melhor.peso && v > melhor.v)) melhor = { v, peso, trecho: m[0] };
  }
  return melhor;
}

export function interpretar(entrada, { contas, categorias, metas, hoje }) {
  const ativas = contas.filter((c) => c.ativa), bancos = ativas.filter((c) => c.tipo !== 'cartao'), cartoes = ativas.filter((c) => c.tipo === 'cartao');
  let t = ' ' + normal(entrada).replace(/pro[- ]?labore/g, 'prolabore').replace(/\s+/g, ' ').trim() + ' ';
  const original = t;
  const r = { tipo: 'gasto', valor: null, descricao: '', data: hoje, forma: null, conta_id: null, conta_destino_id: null, natureza: null, categoria_id: null, meta_id: null, parcelas: null, opcoes: [], opcoesDestino: [], aprender: null };
  const tira = (trecho) => { if (trecho) t = t.replace(trecho, ' '); };
  const tiraPalavra = (p) => { t = t.replace(new RegExp(`(^|[^a-z0-9])${esc(p)}(?=$|[^a-z0-9])`), '$1 '); };

  for (const [tipo, re] of TIPOS) if (re.test(t)) { r.tipo = tipo; t = t.replace(re, ' '); break; }
  if (/prolabore/.test(original)) r.natureza = 'pro_labore';
  for (const [forma, re] of FORMAS) if (re.test(t)) { r.forma = forma; t = t.replace(re, ' '); break; }

  // Contas antes dos números, para "C6" não virar valor.
  const usar = (campo, opc, texto, lista) => {
    const achadas = acharContas(texto, lista);
    if (achadas.length === 1) r[campo] = achadas[0].conta.id;
    else r[opc] = achadas.map((a) => a.conta.id);
    achadas.forEach((a) => a.casou.forEach(tiraPalavra));
  };
  if (r.tipo === 'transferencia') {
    const corte = t.search(/ (para|pra|pro) /);
    const esq = corte < 0 ? t : t.slice(0, corte), dir = corte < 0 ? '' : t.slice(corte);
    usar('conta_id', 'opcoes', esq + ' ', bancos);
    if (dir) usar('conta_destino_id', 'opcoesDestino', dir, bancos);
    r.forma = r.forma || 'transferencia';
  } else if (r.tipo === 'pagamento_fatura') {
    usar('conta_destino_id', 'opcoesDestino', t, cartoes);
    usar('conta_id', 'opcoes', t, bancos); // já sem o nome do cartão, que pode ser igual ao da conta
    if (!r.conta_destino_id && !r.opcoesDestino.length && cartoes.length === 1) r.conta_destino_id = cartoes[0].id;
  } else {
    if (r.tipo === 'meta' || r.tipo === 'resgate') {
      const achadas = acharContas(t, metas.filter((m) => m.ativa));
      if (achadas.length === 1) { r.meta_id = achadas[0].conta.id; achadas[0].casou.forEach(tiraPalavra); }
    }
    const parcelado = /\b\d{1,2} ?x\b|\b\d{1,2} vezes\b/.test(t);
    let lista = r.tipo !== 'gasto' ? bancos : r.forma === 'credito' || (parcelado && !r.forma) ? cartoes : r.forma ? bancos : ativas;
    if (r.forma === 'dinheiro') {
      const esp = bancos.filter((c) => c.tipo === 'dinheiro');
      if (esp.length === 1) r.conta_id = esp[0].id; else if (esp.length) lista = esp;
    }
    if (!r.conta_id) usar('conta_id', 'opcoes', t, lista);
    if (!r.conta_id && !r.opcoes.length && r.forma && lista.length === 1) r.conta_id = lista[0].id;
  }

  let m, nParc = null;
  if ((m = /\b(?:em )?(\d{1,2}) ?(?:x|vezes)\b( de)?/.exec(t)) && +m[1] >= 2 && +m[1] <= 72 && r.tipo === 'gasto') {
    nParc = +m[1]; r.parcelas = nParc; tira(m[0]);
    const v = lerValor(t);
    if (v) { r.valor = m[2] ? v.v * nParc : v.v; tira(v.trecho); }
  }
  const [data, trecho] = lerData(t, hoje);
  r.data = data; tira(trecho);
  if (r.valor == null) { const v = lerValor(t); if (v) { r.valor = v.v; tira(v.trecho); } }

  const conta = contas.find((c) => c.id === r.conta_id);
  if (r.tipo === 'gasto' && conta) {
    if (conta.tipo === 'cartao') r.forma = 'credito';
    else { r.forma = r.forma || (conta.tipo === 'dinheiro' ? 'dinheiro' : null); r.parcelas = null; }
  }

  const resto = t.replace(/[^a-z0-9$ ]/g, ' ').split(/\s+/).filter((p) => p && !SOLTAS.has(p));
  // Devolve a grafia original (com acento) de cada palavra que sobrou.
  const grafia = {};
  entrada.split(/\s+/).forEach((p) => { const l = p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); grafia[normal(l)] ??= l; });
  r.descricao = resto.map((p) => grafia[p] || p).join(' ');
  if (r.descricao) r.descricao = r.descricao[0].toUpperCase() + r.descricao.slice(1);

  if (r.tipo === 'gasto' || r.tipo === 'receita') {
    let melhor = 0;
    const buscar = (tipo) => {
      for (const c of categorias.filter((x) => x.ativa && x.tipo === tipo)) for (const p of c.palavras) {
        const n = normal(p);
        if (n.length > melhor && achar(t, n)) { melhor = n.length; r.categoria_id = c.id; }
      }
    };
    buscar(r.tipo);
    // "salário 5000 itaú" sem verbo: só a palavra de receita foi reconhecida.
    if (!r.categoria_id && r.tipo === 'gasto' && !r.parcelas && r.forma !== 'credito' && conta?.tipo !== 'cartao') {
      buscar('receita'); if (r.categoria_id) r.tipo = 'receita';
    }
    if (!r.categoria_id) r.aprender = resto.find((p) => p.length >= 3 && !/^\d+$/.test(p)) || null;
  }
  return r;
}

export function naturezaEntre(origem, destino, caixas, atual) {
  if (!origem || !destino || origem.caixa_id === destino.caixa_id) return null;
  const tipo = (c) => caixas.find((x) => x.id === c.caixa_id)?.tipo;
  if (tipo(origem) === 'empresa' && tipo(destino) === 'casa') return ['pro_labore', 'retirada'].includes(atual) ? atual : 'retirada';
  if (tipo(origem) === 'casa') return 'aporte';
  return 'repasse';
}
