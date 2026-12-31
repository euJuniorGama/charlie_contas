import { SUPABASE_URL, SUPABASE_CHAVE } from './config.js';
import * as F from './financas.js';
import { interpretar, naturezaEntre, normal } from './leitor.js';

// O GitHub Pages não permite cabeçalho contra moldura; então o app se recusa a abrir dentro de outro site.
if (window.top !== window.self) throw new Error('Abra o app direto no endereço dele.');

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_CHAVE);
const app = document.getElementById('app'), folha = document.getElementById('folha');
const S = { eu: null, aba: 'inicio', consulta: { ver: 'fixas', conta: '', mes: F.mesDe(F.hoje()), busca: '' }, oculto: localStorage.getItem('oculto') === '1', rolagem: 0, mes: F.mesDe(F.hoje()), caixa: null, rascunho: '', membros: [], fotos: [], caixas: [], contas: [], categorias: [], metas: [], fixas: [], entradas: [], valores: [], sozinhas: [], pendencias: [], lancs: [] };

const TIPOS = { gasto: 'Gasto', receita: 'Entrada', transferencia: 'Transferência', pagamento_fatura: 'Pagamento de fatura', meta: 'Guardar na meta', resgate: 'Tirar da meta' };
const FORMAS = { pix: 'Pix', debito: 'Débito', dinheiro: 'Dinheiro', boleto: 'Boleto', transferencia: 'Transferência', credito: 'Crédito' };
const NATUREZAS = { pro_labore: 'Pró-labore', retirada: 'Retirada', aporte: 'Aporte', repasse: 'Repasse' };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMes = (m) => { const [a, n] = F.partes(m); return `${MESES[n - 1]} de ${a}`; };
const dia = (d) => { const [a, m, x] = d.split('-'); return `${x}/${m}` + (a === F.hoje().slice(0, 4) ? '' : '/' + a.slice(2)); };
const de = (lista, id) => lista.find((x) => x.id === id);
const pessoa = (id) => (!id || id === 'null' ? 'Automático' : null) || S.membros.find((m) => m.user_id === id)?.nome || 'Alguém';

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
// Ícones em traço, desenhados para o app.
const TRACOS = {
  lupa: 'M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.500 15.500 20.500 20.500',
  entradaFixa: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M12 12v5M9.500 15l2.500 2.500 2.500-2.500',
  painel: 'M4 20V11M10 20V4M16 20v-6M21 20H3',
  inicio: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', mes: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', mais: 'M12 5v14M5 12h14', metas: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
  sino: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4', menu: 'M4 7h16M4 12h16M9 17h11', olho: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', olhoFechado: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM4 20 20 4',
  casa: 'M4 11 12 4l8 7v9H4zM10 20v-6h4v6', conta: 'M3 9 12 4l9 5zM5 9v8M10 9v8M14 9v8M19 9v8M3 20h18', cartao: 'M3 6h18v12H3zM3 10h18M7 15h4', dinheiro: 'M3 7h18v10H3zM12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
  fixa: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4', parcelas: 'M4 5h16v4H4zM4 11h11v4H4zM4 17h6v3H4z', entrada: 'M12 4v11M7 10l5 5 5-5M4 20h16', transferir: 'M4 9h15M15 5l4 4-4 4M20 16H5M9 12l-4 4 4 4',
};
function icone(nome) {
  const ns = 'http://www.w3.org/2000/svg', v = document.createElementNS(ns, 'svg'), c = document.createElementNS(ns, 'path');
  v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('class', 'icone'); v.setAttribute('aria-hidden', 'true'); c.setAttribute('d', TRACOS[nome]); v.append(c); return v;
}
// Lobo e nome, com os desenhos que estão no index.html.
function desenho(id, caixa) {
  const ns = 'http://www.w3.org/2000/svg', v = document.createElementNS(ns, 'svg'), u = document.createElementNS(ns, 'use');
  v.setAttribute('viewBox', caixa); v.setAttribute('class', id); u.setAttribute('href', '#' + id); v.append(u); return v;
}
const marca = () => h('div.marca-topo', { role: 'img', 'aria-label': 'Charlie Contas' }, desenho('lobo', '0 0 288 336'), h('span.nome', null, desenho('charlie', '0 0 1395 160'), desenho('contas', '0 0 1395 160')));
// Valor na tela, respeitando a opção de ocultar. Formulários mostram sempre o valor.
const din = (v) => (S.oculto ? 'R$ ••••' : F.reais(v));
let tAviso;
function avisar(t) { const a = document.getElementById('aviso'); a.textContent = t; a.classList.add('ver'); clearTimeout(tAviso); tAviso = setTimeout(() => a.classList.remove('ver'), 3200); }
function explicar(e) {
  const m = e?.message || '';
  if (e?.code === '23505') return /entrada_prevista/.test(m) ? 'Esta entrada já foi recebida neste mês.' : /conta_fixa/.test(m) ? 'Esta conta já foi paga neste mês.' : 'Já existe um cadastro com esse nome.';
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
  const [membros, caixas, contas, categorias, metas, fixas, lancs, valores, sozinhas, fotos, entradas, pendencias] = await Promise.all([
    tudo('membros', ['criado_em', 'user_id']), tudo('caixas', ['criado_em', 'id']), tudo('contas', ['nome', 'id']), tudo('categorias', ['nome', 'id']),
    tudo('metas', ['criado_em', 'id']), tudo('contas_fixas', ['dia', 'id']), tudo('lancamentos', ['data', 'criado_em', 'id']),
    tudo('valores_mes', ['competencia', 'conta_fixa_id']), tudo('lancadas_sozinhas', ['competencia', 'conta_fixa_id']), tudo('fotos', ['user_id']), tudo('entradas_previstas', ['criado_em', 'id']), q(db.rpc('pendencias', { hoje: F.hoje() })),
  ]);
  Object.assign(S, { membros, fotos, entradas, caixas, contas, categorias, metas, fixas, valores, sozinhas, lancs: lancs.reverse(), pendencias: pendencias.filter((p) => p.user_id === S.eu && p.tipo !== 'debito') });
  numeroNoIcone(qtdPendente());
  if (!de(S.caixas, S.caixa)) S.caixa = caixas.find((c) => c.tipo === 'casa')?.id;
}
const qtdPendente = () => new Set(S.pendencias.map((p) => p.item_id + p.competencia)).size;
function numeroNoIcone(n) { if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); }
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
const fotoDe = (id) => S.fotos.find((f) => f.user_id === id)?.imagem;
const retrato = (m) => (fotoDe(m.user_id) ? h('img.inicial', { src: fotoDe(m.user_id), alt: '' }) : h('span.inicial', { 'aria-hidden': 'true' }, m.nome[0].toUpperCase()));
// Corta no centro e reduz no próprio aparelho: só a imagem pequena é enviada.
async function reduzirFoto(arquivo) {
  let img; try { img = await createImageBitmap(arquivo); } catch { throw new Error('Não consegui abrir essa imagem. Tente outra foto.'); }
  const lado = Math.min(img.width, img.height), tela = document.createElement('canvas'); tela.width = tela.height = 320;
  const c = tela.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, 320, 320);
  c.drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, 320, 320);
  return tela.toDataURL('image/jpeg', 0.85);
}
function folhaFoto() {
  const eu = S.membros.find((m) => m.user_id === S.eu), erro = h('p.erro', { hidden: true, role: 'alert' });
  const arquivo = h('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-label': 'Arquivo da foto', onchange: () => arquivo.files[0] && gravar(async () => q(db.from('fotos').upsert({ user_id: S.eu, imagem: await reduzirFoto(arquivo.files[0]) })), 'Foto salva.', erro) });
  abrir('Sua foto', h('div.foto', null, retrato(eu)), arquivo, h('button.principal.cheio', { type: 'button', onclick: () => arquivo.click() }, fotoDe(S.eu) ? 'Trocar foto' : 'Escolher foto'),
    fotoDe(S.eu) && h('button.cheio', { type: 'button', style: 'margin-top:10px', onclick: () => gravar(() => q(db.from('fotos').delete().eq('user_id', S.eu)), 'Foto removida.', erro) }, 'Remover foto'),
    erro, h('p.pequeno.suave', null, 'Só quem tem acesso ao app vê a foto.'));
}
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
    h('div.direita', null, h('strong.num', null, sinal + din(l.valor)), h('span.suave.pequeno', null, `${dia(l.data)} · ${pessoa(l.criado_por)}`)));
}
const lista = (itens, vazio) => h('div.lista', null, itens.length ? itens : h('p.vazio', null, vazio));

/* ---------- lançamento ---------- */
function lancarTexto(texto) {
  const r = interpretar(texto, { contas: S.contas, categorias: S.categorias, metas: S.metas, hoje: F.hoje() });
  folhaLanc({ ...r, texto });
}
function folhaLanc(d) {
  const editando = !!d.id, jaParcela = editando && !!d.parcelas, erro = erroCaixa(), corpo = h('div');
  let parcelado = !jaParcela && Number(d.parcelas) > 1;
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
    d.natureza = d.tipo === 'transferencia' ? naturezaEntre(conta, dest, S.caixas, d.natureza || d.naturezaPedida) : null;
    const cats = S.categorias.filter((c) => c.tipo === d.tipo && (c.ativa || c.id === d.categoria_id));
    if (d.categoria_id && !cats.some((c) => c.id === d.categoria_id)) d.categoria_id = null;
    const abertas = d.tipo === 'pagamento_fatura' && dest ? F.faturasAbertas(S.contas, S.lancs.filter((l) => l.id !== d.id)).filter((f) => f.cartao === dest.id) : [];
    if (d.tipo === 'pagamento_fatura') {
      if (!abertas.some((f) => f.fatura === d.fatura)) d.fatura = abertas[0]?.fatura || (dest ? F.faturaDe(d.data, dest) : null);
      if (!valorTxt && abertas.length) valorTxt = F.reais(abertas.find((f) => f.fatura === d.fatura).valor).replace('R$ ', '');
    }
    const previstas = F.entradasAbertas(d, S.contas, S.entradas, S.lancs), chave = (x) => x && `${x.e.id}|${x.mes}`;
    if (!previstas.some((x) => x.e.id === d.entrada_id && x.mes === d.entrada_mes)) d.entrada_id = d.entrada_mes = null;
    // Vinda do botão Recebi: volta a ligar assim que as duas contas forem escolhidas.
    if (!d.entrada_id && !d.entradaEscolhida && previstas.some((x) => chave(x) === d.entradaPedida)) [d.entrada_id, d.entrada_mes] = d.entradaPedida.split('|');
    if (!d.entrada_id && !d.entradaEscolhida && !editando) {
      // Reconhece a entrada prevista pelo nome, pelo valor ou pela categoria. Na dúvida, a pessoa escolhe.
      const doMes = previstas.filter((x) => x.mes === F.mesDe(d.data)), nome = normal(d.descricao || ''), v = F.centavos(valorTxt), unica = (l) => (l.length === 1 ? l[0] : null);
      const cat = doMes.filter((x) => d.tipo === 'transferencia' || (d.categoria_id && x.e.categoria_id === d.categoria_id));
      const achou = unica(doMes.filter((x) => nome && normal(x.e.nome) === nome)) || unica(cat.filter((x) => x.e.valor === v)) || unica(cat);
      if (achou) { d.entrada_id = achou.e.id; d.entrada_mes = achou.mes; }
    }
    const total = F.centavos(valorTxt), n = parcelado && noCartao ? Number(d.parcelas) || 1 : 1;
    const modo = (t, v) => h('button', { type: 'button', 'aria-pressed': String(parcelado === v), onclick: () => { parcelado = v; pintar(); } }, t), vencFatura = noCartao && dia(F.vencimentoFatura(F.faturaDe(d.data, conta), conta));
    corpo.replaceChildren(...[
      campo('O que é', selecao(Object.entries(TIPOS), d.tipo, { onchange: (e) => { d.tipo = e.target.value; pintar(); }, disabled: jaParcela })),
      h('div.dupla', null,
        campo(jaParcela ? 'Valor desta parcela' : parcelado && noCartao ? 'Valor total' : 'Valor', h('input', { inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00', value: valorTxt, oninput: (e) => { valorTxt = e.target.value; }, onchange: () => parcelado && pintar() })),
        campo('Data', h('input', { type: 'date', value: d.data, required: true, onchange: (e) => { d.data = e.target.value || F.hoje(); pintar(); } }))),
      campo('Descrição', h('input', { value: d.descricao || '', maxlength: 200, autocomplete: 'off', oninput: (e) => { d.descricao = e.target.value; } })),
      campo(d.opcoes?.length && !d.conta_id ? 'Qual destas contas?' : dupla ? 'Sai de' : d.tipo === 'receita' || d.tipo === 'resgate' ? 'Entra em' : 'Conta ou cartão',
        selecao(opc(d.tipo === 'gasto' ? contas : naoCartao, d.opcoes), d.conta_id, { onchange: muda('conta_id', true) }, 'Escolha')),
      dupla && campo(d.tipo === 'pagamento_fatura' ? 'Cartão' : 'Vai para', selecao(opc(d.tipo === 'pagamento_fatura' ? cartoes : naoCartao, d.opcoesDestino), d.conta_destino_id, { onchange: muda('conta_destino_id', true) }, 'Escolha')),
      d.natureza && campo('Entre caixas, isto é', selecao(Object.entries(NATUREZAS), d.natureza, { onchange: muda('natureza') })),
      abertas.length > 0 && campo('Fatura', selecao(abertas.map((f) => [f.fatura, `Vence ${dia(f.vencimento)}: ${F.reais(f.valor)} em aberto`]), d.fatura, { onchange: muda('fatura') })),
      [conta, dupla && dest].filter((c) => c && c.tipo !== 'cartao' && d.data < c.saldo_em).slice(0, 1).map((c) => h('p.pequeno.suave', null, `É anterior ao saldo de ${c.nome}, informado em ${dia(c.saldo_em)}. Entra no histórico do mês, sem mudar o saldo de hoje.`))[0],
      noCartao && !jaParcela && !d.conta_fixa_id && h('div.modo', { role: 'group', 'aria-label': 'Como foi no cartão' }, modo('À vista', false), modo('Parcelado', true)),
      noCartao && !jaParcela && !d.conta_fixa_id && parcelado && campo('Em quantas vezes', selecao(Array.from({ length: 47 }, (_, i) => [i + 2, total > 0 ? `${i + 2}x de ${F.reais(Math.floor(total / (i + 2)))}` : `${i + 2}x`]), d.parcelas, { onchange: muda('parcelas', true) }, 'Escolha')),
      noCartao && !jaParcela && h('p.pequeno.suave', null, n > 1 ? `A 1ª parcela entra na fatura que vence em ${vencFatura}. A última, na de ${nomeMes(F.somaMeses(F.faturaDe(d.data, conta), n - 1))}.` : parcelado ? `A 1ª parcela entra na fatura que vence em ${vencFatura}.` : `Entra na fatura que vence em ${vencFatura}.`),
      jaParcela && h('p.pequeno.suave', null, `Parcela ${d.parcela} de ${d.parcelas}.`),
      (d.tipo === 'gasto' || d.tipo === 'receita') && !noCartao && campo('Forma', selecao(Object.entries(FORMAS).filter(([k]) => k !== 'credito'), d.forma === 'credito' ? null : d.forma, { onchange: muda('forma') }, 'Não informar')),
      (d.tipo === 'gasto' || d.tipo === 'receita') && campo('Categoria', selecao(cats.map((c) => [c.id, c.nome]), d.categoria_id, { onchange: muda('categoria_id', true) }, 'Escolha')),
      previstas.length > 0 && campo('É uma entrada prevista?', selecao(previstas.map((x) => [chave(x), `${x.e.nome}, ${nomeMes(x.mes)}`]), d.entrada_id ? `${d.entrada_id}|${d.entrada_mes}` : '', { onchange: (e) => { const [i, m] = e.target.value.split('|'); d.entradaEscolhida = true; d.entrada_id = i || null; d.entrada_mes = m || null; } }, 'Não, é uma entrada a mais')),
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
    const cartao = d.tipo === 'gasto' && conta.tipo === 'cartao', emVezes = cartao && parcelado && !d.conta_fixa_id;
    if (emVezes && !(Number(d.parcelas) > 1)) return falta('Escolha em quantas vezes.');
    const base = { tipo: d.tipo, valor, data: d.data, descricao: (d.descricao || '').trim(), conta_id: conta.id, conta_destino_id: dupla ? dest.id : null, natureza: d.natureza,
      forma: cartao ? 'credito' : comCat ? (d.forma === 'credito' ? null : d.forma) : d.tipo === 'transferencia' ? 'transferencia' : null,
      categoria_id: comCat ? d.categoria_id : null, meta_id: comMeta ? d.meta_id : null, fatura: d.tipo === 'pagamento_fatura' ? d.fatura : null, entrada_id: d.entrada_id || null, entrada_mes: d.entrada_mes || null };
    const fixa = d.conta_fixa_id && comCat ? { conta_fixa_id: d.conta_fixa_id, competencia: d.competencia } : { conta_fixa_id: null, competencia: null };
    await gravar(async () => {
      if (editando && emVezes) {
        // Compra lançada à vista que vira parcelada: a original é a 1ª parcela, e tudo é gravado de uma vez.
        await q(db.from('lancamentos').upsert(F.parcelar({ ...base, parcelas: Number(d.parcelas) }, conta, crypto.randomUUID()).map((l, i) => ({ ...l, ...fixa, id: i ? crypto.randomUUID() : d.id }))));
      } else if (editando) {
        const antes = S.lancs.find((l) => l.id === d.id);
        if (cartao) base.fatura = antes.fatura && antes.data === d.data && antes.conta_id === conta.id ? antes.fatura : F.faturaDe(d.data, conta);
        // Fora do cartão, a compra deixa de ser parcela.
        await q(db.from('lancamentos').update({ ...base, ...fixa, ...(cartao ? {} : { parcela: null, parcelas: null, grupo: null }) }).eq('id', d.id).select('id').single());
      } else {
        const n = emVezes ? Number(d.parcelas) : 1;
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
    editando && h('div.acoes', null, botaoConfirma(jaParcela ? 'Apagar esta parcela' : 'Apagar', () => apagar((x) => x.eq('id', d.id))),
      d.grupo && botaoConfirma('Apagar a compra toda', () => apagar((x) => x.eq('grupo', d.grupo)))));
}

/* ---------- telas ---------- */
function ocultar() { S.oculto = !S.oculto; localStorage.setItem('oculto', S.oculto ? '1' : '0'); desenhar(); }
function campoLancar(noTopo) {
  const entrada = h('input', { value: S.rascunho, placeholder: 'mercado 180 pix nubank', 'aria-label': 'O que você gastou?', autocomplete: 'off', autocapitalize: 'off', enterkeyhint: 'go', oninput: (e) => { S.rascunho = e.target.value; } });
  const somar = (p) => { entrada.value = S.rascunho = (entrada.value.trim() + ' ' + p).trim() + ' '; entrada.focus(); };
  return h('div', null,
    h('form.lancar', { onsubmit: (e) => { e.preventDefault(); const t = entrada.value.trim(); if (t) lancarTexto(t); else emBranco(); } }, entrada, h('button.principal', { type: 'submit' }, 'Lançar')),
    h('div.fichas', null, ['pix', 'crédito', 'débito', 'ontem', ...new Set(S.contas.filter((c) => c.ativa).map((c) => c.nome))].map((p) => h('button', { type: 'button', onclick: () => somar(p) }, p))));
}
const emBranco = (conta) => folhaLanc({ tipo: 'gasto', data: F.hoje(), descricao: '', conta_id: conta?.id, titulo: conta ? `Lançar em ${conta.nome}` : 'Novo lançamento' });
// Botão central da barra: lança de qualquer tela.
function folhaLancar() {
  if (!S.contas.length) return folhaConta();
  abrir('Lançar', campoLancar(), h('button.cheio', { type: 'button', style: 'margin-top:14px', onclick: () => emBranco() }, 'Preencher na mão'));
  folha.querySelector('input').focus();
}
function extrato(c) {
  const l = S.lancs.filter((x) => x.conta_id === c.id || x.conta_destino_id === c.id);
  abrir(`Extrato ${c.nome}`, lista(l.slice(0, 100).map(linhaLanc), 'Nada lançado nesta conta.'), l.length > 100 && h('p.suave.pequeno', { style: 'margin-top:12px' }, 'Mostrando os 100 mais recentes. A planilha completa está em Ajustes.'));
}
function carrossel(mes, casa) {
  const [eq] = F.equilibrio(F.hoje(), 1, casa.id, S), sal = F.saldos(S.contas, S.lancs, F.hoje()), faturas = F.faturasAbertas(S.contas, S.lancs);
  const cartao = (ic, titulo, etiqueta, rotulo, valor, nota, a, b) => h('section.cartao-conta', { 'aria-label': titulo },
    h('div.nome', null, icone(ic), h('strong', null, titulo), etiqueta && h('span.etiqueta', null, etiqueta)),
    h('div.saldo', null, h('span.pequeno.suave', null, rotulo), h('div', null, h('span.valor.num' + (valor < 0 ? '.alerta' : ''), null, din(valor)), h('button.olho', { type: 'button', 'aria-label': S.oculto ? 'Mostrar valores' : 'Ocultar valores', onclick: ocultar }, icone(S.oculto ? 'olhoFechado' : 'olho'))), h('span.pequeno.suave', null, nota)),
    h('div.pares', null, h('button.principal', { type: 'button', onclick: a[1] }, a[0]), h('button.leve', { type: 'button', onclick: b[1] }, b[0])));
  const ordem = S.contas.filter((c) => c.ativa).sort((a, b) => (a.caixa_id !== casa.id) - (b.caixa_id !== casa.id) || (a.tipo === 'cartao') - (b.tipo === 'cartao'));
  const el = h('div.carrossel', { tabindex: 0, role: 'group', 'aria-label': 'Contas', onscroll: (e) => { S.rolagem = e.currentTarget.scrollLeft; } },
    cartao('casa', 'Casa', null, `Equilíbrio de ${MESES[F.partes(mes)[1] - 1]}`, eq.fim, eq.semValor ? `Previsto, sem ${eq.semValor} ainda sem valor` : 'Previsto para o fim do mês', ['Novo gasto', () => emBranco()], ['Ver painel', () => { S.caixa = casa.id; ir('painel'); }]),
    ordem.map((c) => {
      const cx = de(S.caixas, c.caixa_id), et = cx.tipo !== 'casa' && cx.nome, b = ['Ver extrato', () => extrato(c)], a = ['Novo gasto', () => emBranco(c)];
      if (c.tipo !== 'cartao') return cartao(c.tipo, c.nome, et, 'Saldo hoje', sal[c.id], c.tipo === 'dinheiro' ? 'Dinheiro vivo' : 'Conta bancária', a, b);
      const f = faturas.find((x) => x.cartao === c.id);
      return cartao('cartao', c.nome, et, 'Próxima fatura', f?.valor || 0, f ? `Vence em ${dia(f.vencimento)}` : 'Nenhuma fatura em aberto', a, b);
    }));
  requestAnimationFrame(() => { el.scrollLeft = S.rolagem; });
  return el;
}
const telas = {
  inicio() {
    const mes = F.mesDe(F.hoje()), casa = S.caixas.find((c) => c.tipo === 'casa'), eu = pessoa(S.eu), n = qtdPendente();
    const recentes = [...S.lancs].sort((a, b) => b.criado_em.localeCompare(a.criado_em) || (a.parcela || 0) - (b.parcela || 0)).filter((l) => !l.parcela || l.parcela === 1).slice(0, 8);
    const novo = (o) => () => folhaLanc({ data: F.hoje(), descricao: '', ...o });
    const atalho = (nome, ic, fn) => h('button.atalho', { type: 'button', onclick: fn }, h('span', null, icone(ic)), nome);
    return [h('div.faixa', { 'aria-hidden': 'true' }),
      h('header.perfil', null, h('button.retrato', { type: 'button', 'aria-label': 'Sua foto', onclick: folhaFoto }, retrato({ user_id: S.eu, nome: eu })), h('div', null, h('h1', null, `Olá, ${eu}`), h('span.pequeno', null, 'Contas da Casa')),
        h('button.redondo', { type: 'button', 'aria-label': n ? `Avisos: ${n} pedem atenção` : 'Avisos', onclick: () => ir('vencer') }, icone('sino'), n > 0 && h('span.numero', null, String(n))),
        h('button.redondo', { type: 'button', 'aria-label': 'Ajustes', onclick: () => ir('ajustes') }, icone('menu'))),
      carrossel(mes, casa),
      h('button.consultar', { type: 'button', onclick: () => ir('consulta') }, icone('lupa'), h('span', null, h('strong', null, 'Consultar'), h('span.suave.pequeno', null, 'Contas fixas, parcelamentos e lançamentos de cada conta')), h('span.suave', { 'aria-hidden': 'true' }, '›')),
      h('div.duas', null, h('div', null, avisoPendencias(),
      h('h2', null, 'Acesso rápido'),
      h('div.atalhos', null, atalho('Conta fixa', 'fixa', () => folhaFixa()), atalho('Parcelamento', 'parcelas', () => folhaFixa(null, 'parcelas')), atalho('Entrada', 'entrada', novo({ tipo: 'receita', titulo: 'Nova entrada' })), atalho('Entrada fixa', 'entradaFixa', () => folhaEntrada()), atalho('Transferir', 'transferir', novo({ tipo: 'transferencia', titulo: 'Nova transferência' })),
        atalho('Pagar fatura', 'cartao', novo({ tipo: 'pagamento_fatura', titulo: 'Pagar fatura' })), atalho('Nova meta', 'metas', () => folhaMeta()), atalho('Nova conta', 'conta', () => folhaConta())),
      S.contas.length ? [campoLancar(), h('details.pequeno.suave', null, h('summary', null, 'O que dá para escrever'), h('p', null, '"mercado 180 pix nubank", "geladeira 3000 10x crédito", "recebi 5000 salário", "guardei 300 casamento", "transferi 500 do itaú para nubank". Com o campo vazio, Lançar abre o formulário em branco.'))]
        : h('div.caixa', { style: 'margin-top:20px' }, h('p', null, 'Para começar, cadastre as contas e os cartões que vocês usam.'), h('button.principal.cheio', { type: 'button', onclick: () => folhaConta() }, 'Cadastrar primeira conta')),
      convitePush()),
      h('div', null, h('div.topo', null, h('h2', null, 'Últimos lançamentos'), h('button.texto', { type: 'button', onclick: () => ir('mes') }, 'Ver todos')), lista(recentes.map(linhaLanc), 'Nada lançado ainda.')))];
  },
  painel() {
    const hoje = F.hoje(), mes = F.mesDe(hoje), nm = (m) => MESES[F.partes(m)[1] - 1], cx = de(S.caixas, S.caixa), cid = cx.id;
    const contas = S.contas.filter((c) => c.caixa_id === cid && c.ativa), fixas = S.fixas.filter((f) => f.ativa && f.caixa_id === cid), soma = (l, f) => l.reduce((s, x) => s + f(x), 0);
    const bloco = (titulo, acao, ...c) => h('section.bloco', { 'aria-label': titulo }, h('div.topo', null, h('h2', null, titulo), acao && h('button.texto', { type: 'button', onclick: acao[1] }, acao[0])), c);
    const falta = (txt, botao, fn) => h('div.falta', null, h('p.suave', null, txt), botao && h('button', { type: 'button', onclick: fn }, botao));
    const linha = (t, sub, v, fn, alerta) => h(fn ? 'button.item' : 'div.item', fn ? { type: 'button', onclick: fn } : null, h('div', null, h('strong', null, t), sub && h('span.pequeno' + (alerta ? '.alerta' : '.suave'), null, sub)), h('strong.num' + (v < 0 ? '.alerta' : ''), null, v === undefined ? '' : v === null ? 'A informar' : din(v)));

    // 1. Equilíbrio do mês e dos próximos
    const eq = F.equilibrio(hoje, 7, cid, S), e0 = eq[0], temConta = contas.some((c) => c.tipo !== 'cartao'), previstas = S.entradas.filter((e) => e.ativa && e.caixa_id === cid && (!e.fim || e.fim >= mes));
    const primeiro = !S.lancs.some((l) => l.data < mes && de(S.contas, l.conta_id).caixa_id === cid), pct = (v, e) => Math.round(v / e.disponivel * 100);
    const extratoMes = (e, i) => { // sobra anterior + entradas - saídas - metas
      const l = (t, sub, v, c = '') => h('div.linha' + c, null, h('span', null, t, sub && h('span.suave.pequeno', { style: 'display:block' }, sub)), h('span.num' + (c && v < 0 ? '.alerta' : ''), null, din(v)));
      const partes = (a, ta, b, tb) => (b && a ? `${din(a)} ${ta}, ${din(b)} ${tb}` : b ? tb[0].toUpperCase() + tb.slice(1) : null);
      return h('div.conta-mes', { style: 'padding:0' }, l(i > 0 ? `Passa de ${nm(F.somaMeses(e.mes, -1))}` : primeiro ? 'Saldo de partida das contas' : `Sobrou de ${nm(F.somaMeses(e.mes, -1))}`, null, e.anterior),
        l('Entradas', partes(e.entrou, 'já entrou', e.aEntrar, i ? 'previsto' : 'ainda previsto'), e.entrou + e.aEntrar), l('Saídas', partes(e.saiu, 'já saiu', e.aSair, i ? 'previsto' : 'ainda vai sair'), -(e.saiu + e.aSair)),
        (e.guardado !== 0 || e.aGuardar !== 0) && l('Reserva para metas', partes(e.guardado, 'já guardado', e.aGuardar, i ? 'previsto' : 'ainda a guardar'), -(e.guardado + e.aGuardar)), l('Equilíbrio', null, e.fim, '.total'));
    };
    const barraUso = (e) => { const t = Math.max(e.disponivel, e.saiu + e.aSair + e.guardado + e.aGuardar), w = (v) => `width:${Math.max(0, v) / t * 100}%`; return t > 0 && h('div.trilho.fundo', { 'aria-hidden': 'true' }, e.saiu > 0 && h('i', { style: w(e.saiu) }), e.aSair > 0 && h('i.v', { style: w(e.aSair) }), e.guardado + e.aGuardar > 0 && h('i.p', { style: w(e.guardado + e.aGuardar) })); };
    const legenda = (atual) => h('div.legenda', { 'aria-hidden': 'true' }, atual && h('span.k1', null, 'Já saiu'), h('span.kv', null, atual ? 'Ainda vai sair' : 'Saídas previstas'), h('span.k2', null, 'Metas'), h('span.kf', null, 'Livre'));
    const itensDe = (t, l) => l.length > 0 && [h('h2', null, t), h('div.lista', null, [...l].sort((a, b) => (b.valor || 0) - (a.valor || 0)).map((x) => linha(x.nome, null, x.valor)))];
    const verMes = (e, i) => abrir(`Equilíbrio de ${nomeMes(e.mes)}`, h('div.caixa', null, extratoMes(e, i)), itensDe('Entradas previstas', e.entradas), itensDe(i ? 'Saídas previstas' : 'Ainda vai sair', e.saidas), itensDe('Para as metas', e.metas),
      h('p.suave.pequeno', { style: 'margin-top:14px' }, 'A compra no cartão conta no mês em que a fatura vence. Gastos do dia a dia que ainda não aconteceram não entram.'));
    const todas = e0.saiu + e0.aSair + e0.guardado + e0.aGuardar;
    const sobra = h('section.bloco.sobra', { 'aria-label': 'Equilíbrio do mês' },
      temConta ? [h('div', null, h('span.suave', null, `Equilíbrio de ${nm(mes)}`), h('div.linha', { style: 'align-items:center;justify-content:flex-start;gap:4px' }, h('span.grande.num' + (e0.fim < 0 ? '.alerta' : ''), null, din(e0.fim)), h('button.olho', { type: 'button', 'aria-label': S.oculto ? 'Mostrar valores' : 'Ocultar valores', onclick: ocultar }, icone(S.oculto ? 'olhoFechado' : 'olho'))),
        h('p.suave.pequeno', null, e0.fim < 0 ? 'É o que falta para fechar o mês.' : `É o que deve passar para ${nm(F.somaMeses(mes, 1))}.`),
        e0.disponivel > 0 && h('p', { style: 'margin:12px 0 8px' }, 'Já usaram ', h('strong', null, `${pct(e0.saiu, e0)}%`), ` do disponível: ${din(e0.saiu)} de ${din(e0.disponivel)}.`, todas > e0.saiu && ` Com o que ainda está previsto, ${pct(todas, e0)}%.`), barraUso(e0), legenda(true)),
        h('div', null, extratoMes(e0, 0), e0.semValor > 0 && h('p.alerta.pequeno', null, e0.semValor === 1 ? '1 conta variável está sem valor e ficou de fora.' : `${e0.semValor} contas variáveis estão sem valor e ficaram de fora.`), h('button.texto', { type: 'button', onclick: () => verMes(e0, 0) }, 'Ver o que está previsto'))]
        : [h('span.suave', null, `Equilíbrio de ${nm(mes)}`), falta('Cadastre as contas com o saldo de hoje. O equilíbrio parte desse saldo, soma as entradas e desconta as saídas.', 'Cadastrar conta', () => folhaConta())]);

    // Entradas previstas
    const recebida = (e, m) => S.lancs.find((l) => l.entrada_id === e.id && l.entrada_mes === m), umaConta = (cx) => { const l = S.contas.filter((c) => c.ativa && c.tipo !== 'cartao' && c.caixa_id === cx); return l.length === 1 ? l[0].id : null; };
    const receber = (e, m) => folhaLanc({ tipo: e.origem_caixa_id ? 'transferencia' : 'receita', data: hoje, descricao: e.nome, valor: e.valor, categoria_id: e.categoria_id, conta_id: umaConta(e.origem_caixa_id || e.caixa_id), conta_destino_id: e.origem_caixa_id ? umaConta(e.caixa_id) : null, entrada_id: e.id, entrada_mes: m, entradaPedida: `${e.id}|${m}`, naturezaPedida: /pr[oó][- ]?labore/i.test(e.nome) ? 'pro_labore' : null, titulo: `Receber ${e.nome}` });
    const entradas = bloco('Entradas previstas', ['Adicionar', () => folhaEntrada()],
      previstas.length ? previstas.map((e) => { const m = e.inicio > mes ? e.inicio : mes, r = recebida(e, m); return h('div.item', null, h('button.nu', { type: 'button', 'aria-label': `Editar ${e.nome}`, onclick: () => folhaEntrada(e) }, h('strong', null, e.nome), h('span.suave.pequeno', null, [din(e.valor), r ? `recebida em ${dia(r.data)}` : e.dia ? `prevista para ${dia(F.diaNoMes(m, e.dia))}` : `prevista em ${nm(m)}`, e.origem_caixa_id && `vem de ${de(S.caixas, e.origem_caixa_id).nome}`].filter(Boolean).join(' · '))),
        r ? h('span.etiqueta', null, 'Recebida') : m === mes && h('button', { type: 'button', onclick: () => receber(e, m) }, 'Recebi')); })
        : falta('Cadastre salário, pró-labore e outras entradas que se repetem. Sem elas, os próximos meses só mostram saídas.', 'Cadastrar entrada', () => folhaEntrada()));

    // 2. Quanto tem em cada conta
    const sal = F.saldos(S.contas, S.lancs, hoje), comSaldo = contas.filter((c) => c.tipo !== 'cartao'), cartoes = contas.filter((c) => c.tipo === 'cartao'), abertas = F.faturasAbertas(S.contas, S.lancs);
    const saldos = bloco('Quanto tem em cada conta', contas.length > 0 && ['Adicionar', () => folhaConta()],
      comSaldo.length ? [h('div.total', null, h('span.grande.num' + (soma(comSaldo, (c) => sal[c.id]) < 0 ? '.alerta' : ''), null, din(soma(comSaldo, (c) => sal[c.id]))), h('span.suave.pequeno', null, 'no total, hoje')), comSaldo.map((c) => linha(c.nome, c.tipo === 'dinheiro' ? 'Dinheiro vivo' : null, sal[c.id], () => extrato(c)))]
        : falta('Cadastre as contas de cada banco com o saldo de hoje para ver o total.', 'Cadastrar conta', () => folhaConta()),
      cartoes.length > 0 && [h('h3', null, 'Cartões'), cartoes.map((c) => { const l = abertas.filter((f) => f.cartao === c.id); return linha(c.nome, l.length ? `Próxima fatura vence ${dia(l[0].vencimento)}` : 'Nenhuma fatura em aberto', l[0]?.valor, () => extrato(c)); })]);

    // 3. O que vence
    const ate = F.somaDias(hoje, 15), venc = F.aVencer(F.mesDe(ate), S.contas, S.fixas, S.lancs, S.valores, S.sozinhas).filter((i) => i.caixa_id === cid && i.sozinha !== 'cartao' && i.vencimento <= ate);
    const semDia = fixas.filter((f) => !f.dia), semValor = venc.filter((i) => i.valor == null).length;
    const vence = bloco('Vence nos próximos 15 dias', ['Ver todas', () => ir('vencer')],
      venc.length > 0 && [h('div.total', null, h('span.grande.num', null, din(soma(venc, (i) => i.valor || 0))), h('span.suave.pequeno', null, semValor ? `mais ${semValor} sem valor informado` : `até ${dia(ate)}`)),
        venc.slice(0, 6).map((i) => linha(i.nome, (i.vencimento < hoje ? 'Venceu ' : i.sozinha ? 'Débito automático em ' : 'Vence ') + dia(i.vencimento), i.valor, () => ir('vencer'), i.vencimento < hoje)), venc.length > 6 && h('p.suave.pequeno', { style: 'margin:10px 0 0' }, `E mais ${venc.length - 6}.`)],
      !venc.length && (fixas.length > semDia.length || abertas.some((f) => f.conta.caixa_id === cid)) && h('p.suave', null, `Nada com data marcada até ${dia(ate)}.`),
      semDia.length > 0 && falta(`${semDia.length === 1 ? '1 conta fixa está' : `${semDia.length} contas fixas estão`} sem dia de vencimento e não ${semDia.length === 1 ? 'aparece' : 'aparecem'} aqui.`, 'Completar', () => ir('vencer')),
      !fixas.length && falta('Cadastre as contas fixas para ver o que vem pela frente.', 'Cadastrar conta fixa', () => folhaFixa()));

    // 4. Para onde foi
    const g = F.compararCategorias(hoje, cid, S.contas, S.lancs), ant = nm(F.somaMeses(mes, -1)), maior = Math.max(1, ...g.itens.map((i) => Math.max(i.valor, i.antes)));
    const verCat = (id) => abrir(de(S.categorias, id).nome, lista(S.lancs.filter((l) => l.tipo === 'gasto' && l.categoria_id === id && l.data >= mes && l.data <= hoje && de(S.contas, l.conta_id).caixa_id === cid).map(linhaLanc), `Nenhum gasto em ${nm(mes)}.`));
    const dif = (v, a) => (a === 0 ? `nada em ${ant}` : v === a ? `igual a ${ant}` : `${din(Math.abs(v - a))} a ${v > a ? 'mais' : 'menos'} que em ${ant}`);
    const cats = bloco('Para onde foi o dinheiro', ['Ver o mês', () => { S.mes = mes; ir('mes'); }],
      g.itens.length ? [h('p.suave.pequeno', null, g.antes ? `Até ${dia(hoje)}, comparado com ${ant} até ${dia(g.corte)}.` : `Até ${dia(hoje)}. Ainda não há gastos em ${ant} para comparar.`),
        g.antes > 0 && h('div.legenda', { 'aria-hidden': 'true' }, h('span.k1', null, nm(mes)), h('span.k0', null, ant)),
        g.itens.slice(0, 7).map((i) => h('button.item.cat', { type: 'button', onclick: () => verCat(i.id) }, h('div.linha', null, h('span', null, de(S.categorias, i.id).nome), h('strong.num', null, din(i.valor))),
          h('div.trilho', null, h('i', { style: `width:${i.valor / maior * 100}%` }), i.antes > 0 && h('b', { style: `left:${i.antes / maior * 100}%` })), g.antes > 0 && h('span.suave.pequeno', null, dif(i.valor, i.antes)))),
        g.itens.length > 7 && linha(`Outras ${g.itens.length - 7}`, null, soma(g.itens.slice(7), (i) => i.valor), () => { S.mes = mes; ir('mes'); })]
        : falta('Os gastos aparecem aqui por categoria, comparados com o mês anterior, assim que forem lançados.', contas.length ? 'Lançar gasto' : null, () => emBranco()));

    // 5. Próximos meses, com a sobra de um passando para o outro
    const futuros = eq.slice(1), semV = futuros.some((e) => e.semValor);
    const frente = bloco('Equilíbrio dos próximos meses', null,
      temConta || futuros.some((e) => e.entradas.length || e.saidas.length) ? [!previstas.length && h('p.alerta.pequeno', null, 'Nenhuma entrada prevista cadastrada: a projeção só desconta as saídas.'), !temConta && h('p.alerta.pequeno', null, 'Sem contas cadastradas, a projeção parte de zero.'), legenda(false),
        futuros.map((e, i) => h('button.item.cat', { type: 'button', onclick: () => verMes(e, i + 1) }, h('div.linha', null, h('span', null, nomeMes(e.mes)), h('strong.num' + (e.fim < 0 ? '.alerta' : ''), null, din(e.fim))), barraUso(e),
          h('span.suave.pequeno', null, `Entra ${din(e.entrou + e.aEntrar)}, sai ${din(e.saiu + e.aSair)}` + (e.aGuardar > 0 ? `, metas ${din(e.aGuardar)}` : '') + (e.disponivel > 0 ? ` · ${pct(e.aSair + e.aGuardar, e)}% do disponível` : '')))),
        h('p.suave.pequeno', { style: 'margin:10px 0 0' }, 'A sobra de cada mês passa para o seguinte. Toque em um mês para ver a conta.' + (semV ? ' Contas variáveis só entram depois que o valor do mês é informado.' : ''))]
        : falta('Com as entradas e as contas fixas cadastradas, o painel mostra quanto sobra em cada mês.', 'Cadastrar conta fixa', () => folhaFixa()));

    // 6. Metas
    const mt = S.metas.filter((m) => m.ativa && m.caixa_id === cid).map((m) => ({ m, p: F.progressoMeta(m, S.lancs, hoje) })), porMes = soma(mt, (i) => i.p.porMes || 0);
    const metas = bloco('Metas', mt.length > 0 && ['Ver metas', () => ir('metas')],
      mt.length ? [mt.map(({ m, p }) => h('button.item.cat', { type: 'button', onclick: () => ir('metas') }, h('div.linha', null, h('span', null, m.nome), h('strong.num', null, `${Math.floor(p.guardado / m.valor_alvo * 100)}%`)), h('div.trilho', null, h('i', { style: `width:${Math.max(0, Math.min(100, p.guardado / m.valor_alvo * 100))}%` })),
        h('span.pequeno' + (p.atrasada ? '.alerta' : '.suave'), null, p.falta === 0 ? 'Meta cumprida.' : `${din(p.guardado)} de ${din(m.valor_alvo)}` + (p.atrasada ? ', prazo vencido' : p.porMes ? `, ${din(p.porMes)} por mês até ${nomeMes(F.mesDe(m.prazo))}` : ', sem prazo')))),
        porMes > 0 && h('p', { style: 'margin:12px 0 0' }, 'Para cumprir os prazos, separar ', h('strong.num', null, din(porMes)), ' por mês.')]
        : falta('Crie uma meta com valor e prazo para acompanhar o quanto já foi guardado e quanto separar por mês.', 'Criar meta', () => folhaMeta()));

    return [topo('Painel'), escolhaCaixa(), h('div.painel', null, sobra, h('div.colunas', null, frente, entradas, saldos, vence, cats, metas))];
  },
  mes() {
    const r = F.resumoMes(S.mes, S.caixa, S.contas, S.lancs), casa = de(S.caixas, S.caixa).tipo === 'casa';
    const doCaixa = new Set(S.contas.filter((c) => c.caixa_id === S.caixa).map((c) => c.id));
    const doMes = S.lancs.filter((l) => F.mesDe(l.data) === S.mes && (doCaixa.has(l.conta_id) || doCaixa.has(l.conta_destino_id)));
    const cats = Object.entries(r.porCategoria).sort((a, b) => b[1] - a[1]), maior = cats[0]?.[1] || 1;
    const linha = (t, v, c = '') => h('div.linha' + c, null, h('span', null, t), h('span.num', null, din(v)));
    const sal = F.saldos(S.contas, S.lancs, F.hoje()), andar = (n) => () => { S.mes = F.somaMeses(S.mes, n); desenhar(); };
    return [h('div.topo', null, h('button', { type: 'button', 'aria-label': 'Mês anterior', onclick: andar(-1) }, '‹'), h('h1', null, nomeMes(S.mes)), h('button', { type: 'button', 'aria-label': 'Próximo mês', onclick: andar(1) }, '›')),
      h('button.texto', { type: 'button', onclick: () => ir('painel') }, 'Voltar ao painel'),
      escolhaCaixa(),
      h('div.duas', null, h('div', null, h('div.lista.conta-mes', { style: 'margin-top:8px' }, linha('Entradas', r.entradas), r.recebidoOutros > 0 && linha(casa ? 'Veio das empresas' : 'Veio de outros caixas', r.recebidoOutros), linha('Gastos', -r.gastos),
        r.enviadoOutros > 0 && linha(casa ? 'Foi para as empresas' : 'Foi para outros caixas', -r.enviadoOutros), r.guardado !== 0 && linha('Metas', -r.guardado), linha('Entradas menos saídas', r.sobra, '.total')),
      h('h2', null, 'Para onde foi o dinheiro'),
      lista(cats.map(([id, v]) => h('button.item.cat', { type: 'button', onclick: () => abrir(de(S.categorias, id).nome, lista(doMes.filter((l) => l.tipo === 'gasto' && l.categoria_id === id && doCaixa.has(l.conta_id)).map(linhaLanc))) },
        h('div.linha', null, h('span', null, de(S.categorias, id).nome), h('span.num', null, `${din(v)} · ${Math.round(v / r.gastos * 100)}%`)), h('div.barra', null, h('i', { style: `width:${v / maior * 100}%` })))), 'Nenhum gasto neste mês.'),
      cats.length > 0 && [h('h2', null, 'Quem lançou os gastos'), h('div.lista.conta-mes', null, Object.entries(r.porPessoa).map(([id, v]) => linha(pessoa(id), v)))],
      S.mes === F.mesDe(F.hoje()) && [h('h2', null, 'Saldo hoje'), h('div.lista.conta-mes', null, S.contas.filter((c) => c.caixa_id === S.caixa && c.ativa && c.tipo !== 'cartao').map((c) => linha(c.nome, sal[c.id])))]),
      h('div', null, h('h2', null, 'Lançamentos do mês'), lista(doMes.map(linhaLanc), 'Nada lançado neste mês.')))];
  },
  metas() {
    const hoje = F.hoje(), itens = S.metas.filter((m) => m.ativa).map((m) => ({ m, p: F.progressoMeta(m, S.lancs, hoje) }));
    const porMes = itens.reduce((s, i) => s + (i.p.porMes || 0), 0);
    const mover = (tipo, m) => folhaLanc({ tipo, meta_id: m.id, data: hoje, descricao: '', titulo: tipo === 'meta' ? `Guardar para ${m.nome}` : `Tirar de ${m.nome}` });
    return [topo('Metas', h('button', { type: 'button', onclick: () => folhaMeta() }, 'Nova meta')),
      porMes > 0 && h('p', null, 'Para cumprir os prazos, separem ', h('strong.num', null, din(porMes)), ' por mês, antes de gastar.'),
      itens.length ? h('div.grade', null, itens.map(({ m, p }) => h('div.caixa', null,
        h('div.linha', null, h('strong', null, m.nome), h('button.texto', { type: 'button', style: 'min-height:0;padding:0', onclick: () => folhaMeta(m) }, 'Editar')),
        h('div.num', { style: 'font-size:1.4rem;font-weight:650' }, din(p.guardado)), h('span.suave.pequeno', null, `de ${din(m.valor_alvo)}, ${Math.floor(p.guardado / m.valor_alvo * 100)}%`),
        h('div.barra', null, h('i', { style: `width:${Math.min(100, p.guardado / m.valor_alvo * 100)}%` })),
        h('p.pequeno' + (p.atrasada ? '.alerta' : '.suave'), { style: 'margin-top:8px' }, p.falta === 0 ? 'Meta cumprida.' : p.atrasada ? `O prazo passou e faltam ${din(p.falta)}.` : p.porMes ? `Faltam ${din(p.falta)}: ${din(p.porMes)} por mês até ${nomeMes(F.mesDe(m.prazo))}.` : `Faltam ${din(p.falta)}. Defina um prazo para saber quanto separar por mês.`),
        h('div.acoes', null, h('button.principal', { type: 'button', onclick: () => mover('meta', m) }, 'Guardar'), p.guardado > 0 && h('button', { type: 'button', onclick: () => mover('resgate', m) }, 'Tirar')))))
        : h('div.lista', null, h('p.vazio', null, 'Crie a primeira meta com valor e prazo. O app calcula quanto separar por mês.'))];
  },
  vencer() {
    const hoje = F.hoje(), prox = F.somaMeses(F.mesDe(hoje), 1), itens = F.aVencer(prox, S.contas, S.fixas, S.lancs, S.valores, S.sozinhas);
    const depois = F.faturasAbertas(S.contas, S.lancs).filter((f) => f.fatura > prox).reduce((s, f) => s + f.valor, 0);
    const pagar = (i) => i.tipo === 'fatura'
      ? folhaLanc({ tipo: 'pagamento_fatura', data: hoje, descricao: '', valor: i.valor, conta_destino_id: i.fatura.cartao, fatura: i.fatura.fatura, titulo: 'Pagar fatura' })
      : folhaLanc({ tipo: 'gasto', data: hoje, descricao: i.nome, valor: i.valor, categoria_id: i.fixa.categoria_id, conta_fixa_id: i.fixa.id, competencia: i.competencia, titulo: 'Pagar ' + i.nome });
    const bloco = (t, l) => l.length > 0 && [h('h2', null, `${t}: ${din(l.reduce((s, i) => s + (i.sozinha === 'cartao' ? 0 : i.valor), 0))}`), h('div.lista', null, l.map((i) => h('div.item', null,
      h('div', null, h('strong', null, i.nome), h('span.pequeno' + (i.vencimento < hoje ? '.alerta' : '.suave'), null, [(i.sozinha === 'cartao' ? 'Entra na fatura ' + i.conta.nome + ' em ' : i.sozinha ? 'Débito automático em ' + i.conta.nome + ', ' : i.vencimento < hoje ? 'Venceu ' : 'Vence ') + dia(i.vencimento), i.tipo === 'fatura' && (hoje < i.fatura.fechamento ? `fecha ${dia(i.fatura.fechamento)}` : 'fechada'), i.caixa_id !== S.caixas.find((c) => c.tipo === 'casa').id && de(S.caixas, i.caixa_id).nome].filter(Boolean).join(' · ')), h('div.num', null, i.valor == null ? 'Valor a informar' : din(i.valor))),
      i.valor == null ? h('button.principal', { type: 'button', onclick: () => folhaValor(i) }, 'Colocar valor')
        : h('div.direita', null, i.sozinha ? h('span.etiqueta', null, 'Automático') : h('button', { type: 'button', onclick: () => pagar(i) }, 'Pagar'), i.fixa?.valor_variavel && h('button.texto.pequeno', { type: 'button', style: 'display:block;margin-left:auto', onclick: () => folhaValor(i) }, 'Mudar valor')))))];
    const mes = F.mesDe(hoje), ordemCaixa = (f) => S.caixas.findIndex((c) => c.id === f.caixa_id);
    const semDia = S.fixas.filter((f) => f.ativa && !f.dia).sort((a, b) => ordemCaixa(a) - ordemCaixa(b) || a.nome.localeCompare(b.nome));
    const linhaFixa = (f) => h('button.item', { type: 'button', onclick: () => folhaFixa(f) }, h('div', null, h('strong', null, f.nome), h('span.suave.pequeno', null, resumoFixa(f) + (de(S.caixas, f.caixa_id).tipo === 'empresa' ? ` · ${de(S.caixas, f.caixa_id).nome}` : ''))), h('span.num', null, f.valor_variavel ? 'Varia' : din(f.valor)));
    return [topo('A vencer', h('button', { type: 'button', onclick: () => folhaFixa() }, 'Nova conta fixa')),
      h('div.duas', null, h('div', null, itens.length ? [bloco('Atrasadas', itens.filter((i) => i.vencimento < hoje)), bloco(`Ainda em ${MESES[F.partes(mes)[1] - 1]}`, itens.filter((i) => i.vencimento >= hoje && F.mesDe(i.vencimento) === mes)), bloco(MESES[F.partes(prox)[1] - 1][0].toUpperCase() + MESES[F.partes(prox)[1] - 1].slice(1), itens.filter((i) => i.vencimento >= prox))]
        : h('div.lista', null, h('p.vazio', null, 'Nada a vencer até o fim do mês que vem.')),
      depois > 0 && h('p.suave', { style: 'margin-top:16px' }, `Faturas seguintes já somam ${din(depois)} em parcelas.`)),
      h('div', null,
      semDia.length > 0 && [h('h2', null, `Falta o vencimento: ${din(semDia.reduce((s, f) => s + f.valor, 0))}`), h('p.suave.pequeno', null, 'Toque em cada uma para completar. Sem o dia, ela não entra nas datas nem gera aviso.'),
        lista(semDia.map(linhaFixa))],
      h('div.topo', { style: 'margin:0' }, h('h2', null, 'Contas fixas e parcelamentos'), h('button.texto', { type: 'button', onclick: () => folhaFixa(null, 'parcelas') }, 'Novo parcelamento')),
      lista(S.fixas.filter((f) => f.ativa && f.dia).map(linhaFixa), 'Cadastre aluguel, luz, internet e parcelamentos. O app avisa antes de vencer.')))];
  },
  consulta() {
    const C = S.consulta, mes = F.mesDe(F.hoje()), hoje = F.hoje(), cid = S.caixa, soma = (l, f) => l.reduce((s, x) => s + f(x), 0);
    const guia = (k, t) => h('button', { type: 'button', 'aria-pressed': String(C.ver === k), onclick: () => { C.ver = k; desenhar(); } }, t);
    const resumo = (valor, texto, extra) => h('div.caixa.resumo', null, h('span.grande.num', null, din(valor)), h('p.suave', { style: 'margin:2px 0 0' }, texto), extra);
    const vistas = {
      fixas() {
        const l = S.fixas.filter((f) => f.ativa && f.caixa_id === cid && !f.parcela_inicial && (!f.fim || f.fim >= mes)).sort((a, b) => (a.dia || 99) - (b.dia || 99) || a.nome.localeCompare(b.nome));
        const doMes = (f) => (f.valor_variavel ? S.valores.find((v) => v.conta_fixa_id === f.id && v.competencia === mes)?.valor ?? null : f.valor);
        const situacao = (f) => {
          if (S.lancs.some((x) => x.conta_fixa_id === f.id && x.competencia === mes)) return ['Paga', ''];
          if (f.inicio > mes) return [`Começa em ${MESES[F.partes(f.inicio)[1] - 1]}`, ''];
          if (!f.dia) return ['Falta o dia', ''];
          const v = F.diaNoMes(mes, f.dia); return v < hoje ? ['Atrasada', '.alerta'] : [`Vence ${dia(v)}`, ''];
        };
        const grupo = (t, g) => g.length > 0 && h('section', null, h('div.topo', null, h('h2', null, t), h('strong.num', null, din(soma(g, (f) => doMes(f) || 0)))), lista(g.map((f) => { const [st, cor] = situacao(f), v = doMes(f), conta = de(S.contas, f.conta_id); return h('button.item', { type: 'button', onclick: () => folhaFixa(f) },
          h('div', null, h('strong', null, f.nome), h('span.pequeno.suave', null, [f.dia && `Dia ${f.dia}`, conta?.nome].filter(Boolean).join(' · '), (f.dia || conta) && ' · ', h('span' + cor, null, st))), h('strong.num', null, v == null ? 'Varia' : din(v))); })));
        const semValor = l.filter((f) => doMes(f) == null).length;
        return l.length ? [resumo(soma(l, (f) => doMes(f) || 0), `por mês, em ${l.length} ${l.length === 1 ? 'conta fixa' : 'contas fixas'}` + (semValor ? `, sem contar ${semValor} de valor variável` : '')),
          h('div.secoes', null, grupo('A gente paga', l.filter((f) => f.pagamento === 'manual')), grupo('Débito automático', l.filter((f) => f.pagamento === 'debito')), grupo('Direto no cartão', l.filter((f) => f.pagamento === 'cartao')))]
          : h('div.lista', null, h('p.vazio', null, 'Nenhuma conta fixa aqui.'), h('button.cheio', { type: 'button', onclick: () => folhaFixa() }, 'Cadastrar conta fixa'));
      },
      parcelas() {
        const l = F.parcelamentos(cid, S.contas, S.fixas, S.lancs), ativos = l.filter((p) => p.resta > 0), fim = l.filter((p) => p.resta === 0);
        const nome = (p) => p.nome || de(S.categorias, p.categoria_id)?.nome || 'Compra';
        const abrirP = (p) => (p.fixa ? folhaFixa(p.fixa) : abrir(nome(p), h('p.suave', null, `${p.total}x no ${p.conta.nome}. Toque em uma parcela para editar.`), lista(p.compra.map(linhaLanc))));
        const item = (p) => h('button.item.cat', { type: 'button', onclick: () => abrirP(p) }, h('div.linha', null, h('strong', null, nome(p)), h('strong.num', null, `${din(p.valor)} por mês`)),
          h('div.barra', null, h('i', { style: `width:${p.pagas / p.total * 100}%` })), h('div.linha.pequeno.suave', { style: 'margin-top:6px' }, h('span', null, `${p.pagas} de ${p.total} pagas` + (p.conta ? ` · ${p.conta.nome}` : '')), h('span.num', null, p.resta ? `Falta ${din(p.resta)}` : 'Quitado')), p.resta > 0 && h('div.pequeno.suave', null, `Termina em ${nomeMes(p.fim)}`));
        return l.length ? [resumo(soma(ativos, (p) => p.resta), `ainda a pagar, em ${ativos.length} ${ativos.length === 1 ? 'parcelamento' : 'parcelamentos'}`, h('p.suave', { style: 'margin:2px 0 0' }, `Parcelas atuais: ${din(soma(ativos, (p) => p.valor))} por mês.`)),
          ativos.length > 0 && lista(ativos.map(item)), fim.length > 0 && h('details', null, h('summary', null, `Quitados (${fim.length})`), lista(fim.map(item)))]
          : h('div.lista', null, h('p.vazio', null, 'Nenhum parcelamento aqui. Compras parceladas no cartão e parcelamentos cadastrados aparecem nesta lista.'));
      },
      lancs() {
        const contas = S.contas.filter((c) => c.caixa_id === cid), ids = new Set(contas.map((c) => c.id)), conta = contas.find((c) => c.id === C.conta), cartao = conta?.tipo === 'cartao', noMes = (l) => (cartao ? l.fatura : F.mesDe(l.data));
        const base = S.lancs.filter((l) => (conta ? l.conta_id === conta.id || l.conta_destino_id === conta.id : ids.has(l.conta_id) || ids.has(l.conta_destino_id)));
        const meses = [...new Set([mes, ...base.map(noMes)])].filter(Boolean).sort().reverse(); if (C.mes && !meses.includes(C.mes)) C.mes = mes;
        const area = h('div'); let limite = 100;
        const texto = (l) => normal([l.descricao, de(S.categorias, l.categoria_id)?.nome, de(S.contas, l.conta_id)?.nome, de(S.contas, l.conta_destino_id)?.nome, de(S.metas, l.meta_id)?.nome, F.reais(l.valor)].filter(Boolean).join(' '));
        const pintar = () => {
          const b = normal(C.busca), l = base.filter((x) => (!C.mes || noMes(x) === C.mes) && (!b || texto(x).includes(b)));
          const entra = (x) => (conta ? (x.conta_destino_id === conta.id || ((x.tipo === 'receita' || x.tipo === 'resgate') && x.conta_id === conta.id)) : x.tipo === 'receita'), sai = (x) => (conta ? !entra(x) : x.tipo === 'gasto');
          const linha = (t, v) => h('div.linha', null, h('span', null, t), h('strong.num', null, din(v)));
          area.replaceChildren(h('div.lista.conta-mes', { style: 'margin-bottom:12px' }, linha(cartao ? 'Compras' : conta ? 'Saiu' : 'Gastos', soma(l.filter(sai), (x) => x.valor)), linha(cartao ? 'Pagamentos da fatura' : conta ? 'Entrou' : 'Entradas', soma(l.filter(entra), (x) => x.valor))),
            lista(l.slice(0, limite).map(linhaLanc), b ? 'Nada encontrado com essa busca.' : 'Nada lançado neste período.'), ...(l.length > limite ? [h('button.cheio', { type: 'button', style: 'margin-top:12px', onclick: () => { limite += 100; pintar(); } }, `Mostrar mais (${l.length - limite})`)] : []));
        };
        pintar();
        return [h('div.filtros', null, campo('Conta ou cartão', selecao(contas.map((c) => [c.id, c.nome + (c.ativa ? '' : ' (arquivada)')]), conta?.id, { onchange: (e) => { C.conta = e.target.value; desenhar(); } }, 'Todas as contas')),
          campo(cartao ? 'Fatura' : 'Mês', selecao(meses.map((m) => [m, nomeMes(m)]), C.mes, { onchange: (e) => { C.mes = e.target.value; pintar(); } }, cartao ? 'Todas as faturas' : 'Todos os meses')),
          campo('Buscar', h('input', { type: 'search', value: C.busca, placeholder: 'Nome, categoria ou valor', autocomplete: 'off', oninput: (e) => { C.busca = e.target.value; pintar(); } }))), area];
      },
    };
    return [topo('Consultar', h('button.texto', { type: 'button', onclick: () => ir('inicio') }, 'Voltar')), h('div.modo.tres', { role: 'group', 'aria-label': 'O que ver' }, guia('fixas', 'Contas fixas'), guia('parcelas', 'Parcelas'), guia('lancs', 'Lançamentos')), escolhaCaixa(), h('div', { style: 'margin-top:10px' }, vistas[C.ver]())];
  },
  ajustes() {
    const item = (t, sub, fn) => h('button.item', { type: 'button', onclick: fn }, h('div', null, h('strong', null, t), sub && h('span.suave.pequeno', null, sub)), h('span.suave', null, 'Editar'));
    return [topo('Ajustes', h('button.texto', { type: 'button', onclick: () => ir('inicio') }, 'Voltar')),
      h('div.secoes', null, h('section', null, h('div.topo', null, h('h2', null, 'Contas e cartões'), h('button.texto', { type: 'button', onclick: () => folhaConta() }, 'Adicionar')),
      lista(S.contas.filter((c) => c.ativa).map((c) => item(rotuloConta(c), c.tipo === 'cartao' ? `Cartão, fecha dia ${c.dia_fechamento}, vence dia ${c.dia_vencimento}` : c.tipo === 'dinheiro' ? 'Dinheiro vivo' : 'Conta', () => folhaConta(c))), 'Nenhuma conta ainda.')),
      h('section', null, h('div.topo', null, h('h2', null, 'Caixas'), h('button.texto', { type: 'button', onclick: () => folhaCaixa() }, 'Adicionar empresa')),
      lista(S.caixas.filter((c) => c.ativa).map((c) => item(c.nome, c.tipo === 'casa' ? 'O caixa de vocês dois' : 'Empresa, com caixa separado', () => folhaCaixa(c))))),
      h('section', null, h('div.topo', null, h('h2', null, 'Categorias e palavras'), h('button.texto', { type: 'button', onclick: () => folhaCategoria() }, 'Adicionar')),
      lista(S.categorias.filter((c) => c.ativa).map((c) => item(c.nome, (c.tipo === 'receita' ? 'Entrada. ' : '') + (c.palavras.slice(0, 6).join(', ') || 'Sem palavras'), () => folhaCategoria(c))))),
      h('section', null, h('h2', null, 'Pessoas'), h('div.lista', null, S.membros.map((m) => h('div.item', null, h('div.pessoa', null, retrato(m), h('strong', null, m.nome + (m.user_id === S.eu ? ' (você)' : ''))), m.user_id === S.eu ? h('button', { type: 'button', onclick: folhaFoto }, 'Foto') : h('button', { type: 'button', onclick: () => gerarCodigo(m) }, 'Nova senha')))),
      h('div.acoes', null, h('button', { type: 'button', onclick: () => gerarCodigo() }, 'Convidar pessoa'), h('button', { type: 'button', onclick: folhaSenha }, 'Trocar minha senha'))),
      h('section', null, h('h2', null, 'Avisos no celular'), h('div.caixa', null, ajustePush())),
      h('section', null, h('h2', null, 'Seus dados'), h('p.suave.pequeno', null, 'O plano gratuito do banco não faz backup. Baixe uma cópia de vez em quando.'),
      h('div.acoes', null, h('button', { type: 'button', onclick: exportarCSV }, 'Baixar planilha'), h('button', { type: 'button', onclick: exportarTudo }, 'Baixar cópia completa')))),
      h('div.acoes', { style: 'margin-top:28px' }, botaoConfirma('Sair', async () => { await desligarPush().catch(() => {}); numeroNoIcone(0); await db.auth.signOut({ scope: 'local' }); location.reload(); }))];
  },
};
const ABAS = { inicio: ['Início', 'inicio'], painel: ['Painel', 'painel'], lancar: ['Lançar', 'mais'], metas: ['Metas', 'metas'], vencer: ['A vencer', 'fixa'], consulta: ['Consultar', 'lupa'] };
function ir(aba) { S.aba = aba; desenhar(); scrollTo(0, 0); }
function desenhar() {
  app.replaceChildren(marca(), h('main', null, telas[S.aba]()), h('nav.abas', { 'aria-label': 'Telas' }, Object.entries(ABAS).map(([k, [t, ic]]) => (k === 'lancar'
    ? h('button.central', { type: 'button', onclick: folhaLancar }, h('span', null, icone(ic)), t)
    : h(k === 'consulta' ? 'button.so-pc' : 'button', { type: 'button', 'aria-current': S.aba === k || (k === 'painel' && S.aba === 'mes') ? 'page' : null, onclick: () => ir(k) }, icone(ic), t, k === 'vencer' && qtdPendente() > 0 && h('span.numero', { 'aria-label': `${qtdPendente()} pedem atenção` }, String(qtdPendente())))))));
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
  const saldoEm = h('input', { type: 'date', value: c?.saldo_em || F.hoje() }), bSaldo = c ? h('div.dupla', null, campo('Saldo informado', saldo), campo('No dia', saldoEm)) : campo('Saldo hoje', saldo), bDias = h('div.dupla', null, campo('Dia do fechamento', fecha), campo('Dia do vencimento', vence));
  const troca = () => { bSaldo.hidden = tipo.value === 'cartao'; bDias.hidden = tipo.value !== 'cartao'; };
  troca();
  formulario(c ? 'Editar conta' : 'Nova conta', [campo('Apelido', nome), campo('Tipo', tipo), campo('De quem é o dinheiro', caixa), bSaldo, bDias, h('p.pequeno.suave', null, 'Use só um apelido. Número de conta, cartão ou senha não entram aqui.')], (erro) => {
    const cartao = tipo.value === 'cartao', s = cartao || !saldo.value.trim() ? 0 : F.centavos(saldo.value);
    if (!nome.value.trim()) return 'Dê um apelido.'; if (Number.isNaN(s)) return 'O saldo não parece um valor.';
    if (cartao && !(fecha.value && vence.value)) return 'Informe os dias de fechamento e vencimento.';
    return gravar(salvarEm('contas', c, { nome: nome.value.trim(), tipo: tipo.value, caixa_id: caixa.value, saldo_inicial: s, saldo_em: saldoEm.value || F.hoje(), dia_fechamento: cartao ? +fecha.value : null, dia_vencimento: cartao ? +vence.value : null }), 'Conta salva.', erro);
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
const quemRecebe = (id) => (id ? pessoa(id) : 'todos');
function resumoFixa(f) {
  if (!f.dia) return (f.parcela_inicial ? `Parcela ${f.parcela_inicial} de ${F.totalParcelas(f)} · ` : '') + 'sem vencimento, sem aviso';
  const quando = f.parcela_inicial ? `Parcelamento em ${F.totalParcelas(f)}x, dia ${f.dia}` : f.fim === f.inicio ? `Só em ${nomeMes(f.inicio)}, dia ${f.dia}` : `Todo dia ${f.dia}` + (f.fim ? ` até ${nomeMes(f.fim)}` : '');
  const conta = de(S.contas, f.conta_id)?.nome;
  if (f.pagamento === 'cartao') return `${quando} · no cartão ${conta}`;
  return `${quando}${f.pagamento === 'debito' ? ` · débito automático em ${conta}` : ''} · avisa ${quemRecebe(f.avisar_user)}`;
}
function folhaFixa(f, repete) {
  const mes = F.mesDe(F.hoje()), num = (v, max = 31) => h('input', { type: 'number', inputmode: 'numeric', min: 1, max, value: v ?? '' });
  const nome = h('input', { value: f?.nome || '', maxlength: 60, required: true, placeholder: repete === 'parcelas' ? 'Sofá' : 'Luz', autocomplete: 'off' }), valor = h('input', { inputmode: 'decimal', value: f?.valor ? F.reais(f.valor).replace('R$ ', '') : '', placeholder: '0,00' });
  const rep = selecao([['sempre', 'Conta fixa, todo mês'], ['parcelas', 'Parcelamento'], ['ate', 'Todo mês até uma data'], ['uma', 'Só uma vez']], f ? (f.parcela_inicial ? 'parcelas' : !f.fim ? 'sempre' : f.fim === f.inicio ? 'uma' : 'ate') : repete || 'sempre', { onchange: () => pintar() });
  const tipoValor = selecao([['fixo', 'Fixo, sempre igual'], ['varia', 'Variável, muda todo mês']], f?.valor_variavel ? 'varia' : 'fixo', { onchange: () => pintar() });
  const d = num(f?.dia), lembrete = num(f?.lembrete_dia ?? 30), atual = num(f?.parcela_inicial ?? 1, 600), total = num(f?.parcela_inicial ? F.totalParcelas(f) : '', 600);
  const inicio = h('input', { type: 'month', value: (f?.inicio || mes).slice(0, 7), required: true }), fim = h('input', { type: 'month', value: f?.fim?.slice(0, 7) || '' });
  const caixa = selecao(caixasAtivas(), f?.caixa_id || S.caixa, {}), avisar = selecao(S.membros.map((m) => [m.user_id, m.nome]), f?.avisar_user, {}, 'Todos');
  const cat = selecao(S.categorias.filter((c) => c.tipo === 'gasto' && c.ativa).map((c) => [c.id, c.nome]), f?.categoria_id, {}, 'Escolher na hora de pagar');
  const paga = selecao([['manual', 'Manual, a gente paga'], ['debito', 'Débito automático'], ['cartao', 'Direto no cartão']], f?.pagamento || 'manual', { onchange: () => { listarContas(); pintar(); } });
  const conta = h('select'), rotuloConta2 = document.createTextNode(''), rotuloDia = document.createTextNode(''), bConta = h('label', null, rotuloConta2, conta);
  const listarContas = () => {
    const l = S.contas.filter((c) => (c.ativa || c.id === f?.conta_id) && c.tipo === (paga.value === 'cartao' ? 'cartao' : 'conta')), antes = conta.value || f?.conta_id;
    conta.replaceChildren(h('option', { value: '' }, l.length ? 'Escolha' : paga.value === 'cartao' ? 'Cadastre o cartão em Ajustes' : 'Cadastre a conta em Ajustes'), ...l.map((c) => h('option', { value: c.id }, rotuloConta(c))));
    conta.value = l.some((c) => c.id === antes) ? antes : l.length === 1 ? l[0].id : '';
  };
  listarContas();
  const rotuloInicio = document.createTextNode(''), rotuloValor = document.createTextNode(''), explica = h('p.pequeno.suave');
  const bTipo = campo('O valor é', tipoValor), bValor = h('label', null, rotuloValor, valor), bLembra = campo('Dia do lembrete para colocar o valor', lembrete), bFim = campo('Último mês', fim), bAvisar = campo('Quem recebe os avisos', avisar), bCaixa = campo('Caixa', caixa);
  const bParc = h('div.dupla', null, campo('Próxima parcela a pagar', atual), campo('Total de parcelas', total));
  function pintar() {
    const parc = rep.value === 'parcelas', varia = !parc && tipoValor.value === 'varia', v = +d.value, l = +lembrete.value;
    const pg = paga.value, noCartao = pg === 'cartao';
    bConta.hidden = pg === 'manual'; bCaixa.hidden = pg !== 'manual'; bAvisar.hidden = noCartao && !varia; rotuloConta2.data = noCartao ? 'Em qual cartão' : 'Sai de qual conta'; rotuloDia.data = noCartao ? 'Dia da cobrança' : pg === 'debito' ? 'Dia do débito' : 'Dia do vencimento';
    bTipo.hidden = parc; bValor.hidden = varia; bLembra.hidden = !varia; bFim.hidden = rep.value !== 'ate'; bParc.hidden = !parc;
    rotuloValor.data = parc ? 'Valor de cada parcela' : 'Valor'; rotuloInicio.data = parc ? 'Mês dessa parcela' : rep.value === 'uma' ? 'Mês' : 'Primeiro mês';
    explica.textContent = (varia && v && l ? `Todo dia ${l}, o app pede o valor da conta que vence no dia ${v} ${l > v ? 'do mês seguinte' : 'do mesmo mês'}. ` : '') + (noCartao ? 'No dia, o app lança sozinho e o valor entra na fatura do cartão. O aviso é o da fatura, 2 dias antes de ela vencer.' : pg === 'debito' ? 'No dia, o app lança sozinho. O aviso para deixar saldo na conta chega 2 dias antes.' : v ? 'O aviso de vencimento chega 2 dias antes.' : 'Sem o dia do vencimento, a conta fica guardada, mas não gera aviso.')
      + (varia && pg !== 'manual' ? ' Se o valor do mês não for informado, o app espera por ele para lançar.' : '') + (parc && noCartao ? ' Se essa compra já foi lançada no crédito em parcelas, não cadastre de novo.' : '');
  }
  // Dia que já passou neste mês: começa no mês que vem, para a conta não nascer atrasada. Quem escolher o mês na mão manda.
  let mexeu = !!f; inicio.addEventListener('input', () => { mexeu = true; });
  d.addEventListener('input', () => { if (!mexeu && +d.value) inicio.value = F.somaMeses(mes, +d.value < F.partes(F.hoje())[2] ? 1 : 0).slice(0, 7); });
  [d, lembrete].forEach((x) => x.addEventListener('input', pintar)); pintar();
  formulario(f ? 'Editar conta' : repete === 'parcelas' ? 'Novo parcelamento' : 'Nova conta fixa', [campo('Nome', nome), campo('Tipo', rep), campo('Como é paga', paga), bConta, bTipo, bValor, bParc, h('div.dupla', null, h('label', null, rotuloDia, d), h('label', null, rotuloInicio, inicio)), bFim, bLembra, bAvisar, campo('Categoria', cat), S.caixas.length > 1 && bCaixa, explica], (erro) => {
    const parc = rep.value === 'parcelas', varia = !parc && tipoValor.value === 'varia', v = varia ? null : F.centavos(valor.value), i = inicio.value + '-01', ok = (x, max) => Number.isInteger(+x.value) && +x.value >= 1 && +x.value <= max;
    if (!nome.value.trim()) return 'Dê um nome.'; if (!varia && !(v > 0)) return 'Informe o valor.'; const pg = paga.value; if (pg !== 'manual' && !conta.value) return pg === 'cartao' ? 'Escolha o cartão.' : 'Escolha a conta do débito.'; if (pg !== 'manual' && !cat.value) return 'Escolha a categoria, porque o app vai lançar sozinho.';
    if ((d.value || varia || pg !== 'manual') && !ok(d, 31)) return 'Informe o dia, de 1 a 31.'; if (!/^\d{4}-\d{2}-01$/.test(i)) return 'Informe o mês.';
    if (varia && !ok(lembrete, 31)) return 'Informe o dia do lembrete, de 1 a 31.';
    if (parc && (!ok(total, 600) || !ok(atual, 600) || +atual.value > +total.value)) return 'Confira as parcelas: a próxima não pode passar do total.';
    if (rep.value === 'ate' && !fim.value) return 'Informe o último mês.';
    const fm = rep.value === 'uma' ? i : parc ? F.somaMeses(i, +total.value - +atual.value) : rep.value === 'ate' ? fim.value + '-01' : null;
    if (fm && fm < i) return 'O último mês vem antes do primeiro.';
    return gravar(salvarEm('contas_fixas', f, { nome: nome.value.trim(), valor: v, valor_variavel: varia, lembrete_dia: varia ? +lembrete.value : null, avisar_user: avisar.value || null, parcela_inicial: parc ? +atual.value : null, dia: d.value ? +d.value : null, inicio: i, fim: fm, categoria_id: cat.value || null, pagamento: pg, conta_id: pg === 'manual' ? null : conta.value, caixa_id: pg === 'manual' ? caixa.value : de(S.contas, conta.value).caixa_id }), parc ? 'Parcelamento salvo.' : 'Conta fixa salva.', erro);
  }, f && arquivar('contas_fixas', f));
}
function folhaEntrada(e) {
  const mes = F.mesDe(F.hoje()), txt = (v) => (v ? F.reais(v).replace('R$ ', '') : '');
  const nome = h('input', { value: e?.nome || '', maxlength: 60, placeholder: 'Salário', autocomplete: 'off' }), valor = h('input', { inputmode: 'decimal', value: txt(e?.valor), placeholder: '0,00' }), d = h('input', { type: 'number', inputmode: 'numeric', min: 1, max: 31, value: e?.dia ?? '' });
  const rep = selecao([['sempre', 'Todo mês'], ['ate', 'Todo mês até uma data'], ['uma', 'Só uma vez']], !e?.fim ? 'sempre' : e.fim === e.inicio ? 'uma' : 'ate', { onchange: () => pintar() });
  const inicio = h('input', { type: 'month', value: (e?.inicio || mes).slice(0, 7) }), fim = h('input', { type: 'month', value: e?.fim?.slice(0, 7) || '' });
  const caixa = selecao(caixasAtivas(), e?.caixa_id || S.caixa, { onchange: () => origens() }), origem = h('select', { onchange: () => pintar() }), cat = selecao(S.categorias.filter((c) => c.tipo === 'receita' && c.ativa).map((c) => [c.id, c.nome]), e?.categoria_id, {}, 'Escolher ao receber');
  const rInicio = document.createTextNode(''), bFim = campo('Último mês', fim), bCat = campo('Categoria', cat);
  const origens = () => { const antes = origem.value || e?.origem_caixa_id || ''; origem.replaceChildren(h('option', { value: '' }, 'De fora: cliente, empregador'), ...caixasAtivas().filter(([id]) => id !== caixa.value).map(([v, t]) => h('option', { value: v }, `Do caixa ${t}`))); origem.value = antes === caixa.value ? '' : antes; if (origem.selectedIndex < 0) origem.value = ''; pintar(); };
  const pintar = () => { bFim.hidden = rep.value !== 'ate'; bCat.hidden = !!origem.value; rInicio.data = rep.value === 'uma' ? 'Mês' : 'Primeiro mês'; };
  origens();
  formulario(e ? 'Editar entrada prevista' : 'Nova entrada prevista', [campo('Nome', nome), campo('Valor', valor), campo('Repete', rep), h('div.dupla', null, campo('Dia que cai (opcional)', d), h('label', null, rInicio, inicio)), bFim, S.caixas.length > 1 && [campo('Entra em qual caixa', caixa), campo('De onde vem', origem)], bCat,
    h('p.pequeno.suave', null, 'Entra na projeção do painel. Quando o dinheiro cair, toque em Recebi ou lance a entrada, e o previsto vira realizado.')], (erro) => {
    const v = F.centavos(valor.value), i = inicio.value + '-01', fm = rep.value === 'uma' ? i : rep.value === 'ate' ? fim.value + '-01' : null, mesOk = (m) => /^\d{4}-\d{2}-01$/.test(m);
    if (!nome.value.trim()) return 'Dê um nome.'; if (!(v > 0)) return 'Informe o valor.'; if (d.value && !(Number.isInteger(+d.value) && +d.value >= 1 && +d.value <= 31)) return 'O dia vai de 1 a 31.';
    if (!mesOk(i) || (fm && !mesOk(fm))) return 'Informe o mês.'; if (fm && fm < i) return 'O último mês vem antes do primeiro.';
    return gravar(salvarEm('entradas_previstas', e, { nome: nome.value.trim(), valor: v, dia: d.value ? +d.value : null, inicio: i, fim: fm, caixa_id: caixa.value, origem_caixa_id: origem.value || null, categoria_id: origem.value ? null : cat.value || null }), 'Entrada prevista salva.', erro);
  }, e && arquivar('entradas_previstas', e));
}
function folhaValor(i) {
  const valor = h('input', { inputmode: 'decimal', value: i.valor ? F.reais(i.valor).replace('R$ ', '') : '', placeholder: '0,00', required: true });
  formulario(`Valor de ${i.nome}`, [h('p.suave', null, `Conta que vence em ${dia(i.vencimento)}.`), campo('Valor do mês', valor)], (erro) => {
    const v = F.centavos(valor.value); if (!(v > 0)) return 'Informe o valor.';
    return gravar(() => q(db.from('valores_mes').upsert({ conta_fixa_id: i.fixa.id, competencia: i.competencia, valor: v })), 'Valor salvo.', erro);
  });
}

/* ---------- avisos no celular ---------- */
const temPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ehIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let pushLigado = false;
async function inscrever(criar) {
  if (!temPush || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.ready; let ins = await reg.pushManager.getSubscription();
  if (!ins && criar) {
    const { publica } = await q(db.from('config_push').select('publica').single()); if (!publica) throw new Error('avisos ainda não configurados');
    const chave = Uint8Array.from(atob(publica.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    ins = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
  }
  if (!ins) return false;
  const { endpoint, keys } = ins.toJSON();
  await q(db.rpc('registrar_aparelho', { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth }));
  return true;
}
async function ligarPush(e) {
  const b = e.currentTarget; b.disabled = true;
  try {
    // O iPhone só mostra o pedido de permissão se ele vier direto do toque.
    if (await Notification.requestPermission() !== 'granted') { avisar('Sem permissão. Libere nos ajustes de notificação do celular.'); desenhar(); return; }
    pushLigado = await inscrever(true); numeroNoIcone(qtdPendente()); desenhar(); await testarPush();
  } catch (x) { avisar(explicar(x)); b.disabled = false; }
}
async function testarPush() {
  const { data, error } = await db.functions.invoke('avisos', { body: { acao: 'teste' } });
  avisar(error || !data?.aparelhos ? 'Este aparelho está ligado, mas o teste não saiu. Tente de novo em Ajustes.' : 'Enviei um aviso de teste.');
}
async function desligarPush() {
  if (!temPush) return;
  const ins = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription(); if (!ins) return;
  await q(db.rpc('remover_aparelho', { p_endpoint: ins.endpoint })); await ins.unsubscribe(); pushLigado = false;
}
function ajustePush() {
  if (ehIphone && !instalado) return h('p', { style: 'margin:0' }, 'No iPhone, os avisos só funcionam com o app instalado: no Safari, toque em Compartilhar e em "Adicionar à Tela de Início". Depois abra pelo ícone e volte aqui.');
  if (!temPush) return h('p', { style: 'margin:0' }, 'Este navegador não recebe avisos.');
  if (Notification.permission === 'denied') return h('p', { style: 'margin:0' }, 'Os avisos estão bloqueados. Libere nos ajustes de notificação do celular, no app Contas.');
  if (!pushLigado) return [h('p', null, 'Receba o lembrete das contas variáveis e o aviso 2 dias antes de cada vencimento.'), h('button.principal.cheio', { type: 'button', onclick: ligarPush }, 'Ligar avisos neste aparelho')];
  return [h('p', null, 'Ligados neste aparelho.'), h('div.acoes', null, h('button', { type: 'button', onclick: testarPush }, 'Enviar teste'), h('button', { type: 'button', onclick: () => desligarPush().then(() => { desenhar(); avisar('Avisos desligados neste aparelho.'); }, (x) => avisar(explicar(x))) }, 'Desligar'))];
}
// Na tela inicial, só aparece quando dá para ligar com um toque.
const convitePush = () => temPush && !pushLigado && Notification.permission === 'default' && (!ehIphone || instalado) && h('div.caixa', { style: 'margin-top:16px' }, ajustePush());
function avisoPendencias() {
  const n = qtdPendente(); if (!n) return null;
  const nomes = [...new Set(S.pendencias.map((p) => p.nome))];
  return h('button.cheio.chamada', { type: 'button', onclick: () => ir('vencer') }, h('strong', null, n === 1 ? '1 conta pede atenção' : `${n} contas pedem atenção`), h('span.pequeno', null, nomes.slice(0, 3).join(', ') + (nomes.length > 3 ? ` e mais ${nomes.length - 3}` : '')));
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
function exportarTudo() { const { membros, fotos, entradas, caixas, contas, categorias, metas, fixas, valores, sozinhas, lancs } = S; baixar(`contas-copia-${F.hoje()}.json`, JSON.stringify({ versao: 1, membros, fotos, entradas_previstas: entradas, caixas, contas, categorias, metas, contas_fixas: fixas, valores_mes: valores, lancadas_sozinhas: sozinhas, lancamentos: lancs }, null, 1), 'application/json'); }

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
  app.replaceChildren(h('main', { style: 'padding-top:4vh' }, h('img.marca-app', { src: 'icones/lobo-512.png', alt: '' }), h('h1', { style: 'font-size:1.9rem;margin-bottom:4px' }, 'Charlie Contas'), h('p.suave', { style: 'margin-bottom:24px' }, { entrar: 'Entre para lançar e acompanhar.', novo: 'Use o código que você recebeu para criar seu acesso.', senha: 'Use o código que você recebeu para escolher uma senha nova.' }[modo]),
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
  if (location.hash === '#vencer') { S.aba = 'vencer'; history.replaceState(null, '', './'); }
  desenhar();
  try { pushLigado = await inscrever(false); if (pushLigado && !folha.open && document.activeElement?.tagName !== 'INPUT') desenhar(); } catch { /* tenta de novo na próxima abertura */ }
}
db.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT' && S.eu) { S.eu = null; if (folha.open) folha.close(); telaEntrar(); } });
// Ao voltar para o app, busca o que o outro lançou.
document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && S.eu && !folha.open) { try { await carregar(); if (!folha.open && document.activeElement?.tagName !== 'INPUT') desenhar(); } catch { /* sem sinal: mantém o que está na tela */ } } });
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js');
  navigator.serviceWorker.addEventListener('message', async (e) => { if (e.data?.ir === 'vencer' && S.eu && !folha.open) { try { await carregar(); } catch { /* mostra o que tem */ } ir('vencer'); } });
}
// O teclado do celular cobre a página sem avisar o CSS: mede a parte visível e mantém o campo dentro dela.
const visivel = window.visualViewport;
function ajustarTeclado(e) {
  const raiz = document.documentElement, campoAtivo = document.activeElement, aberto = innerHeight - visivel.height * visivel.scale > 120 && /^(INPUT|SELECT)$/.test(campoAtivo?.tagName);
  raiz.style.setProperty('--visivel', visivel.height + 'px'); raiz.style.setProperty('--visivel-topo', visivel.offsetTop + 'px');
  const mudou = raiz.classList.toggle('teclado', aberto);
  if (mudou && e.type === 'resize' && folha.contains(campoAtivo)) campoAtivo.scrollIntoView({ block: 'center' });
}
if (visivel) for (const ev of ['resize', 'scroll']) visivel.addEventListener(ev, ajustarTeclado);
// A abertura fica só o tempo do desenho ou do carregamento, o que terminar por último. Tocar pula.
const abertura = document.getElementById('abertura');
function fecharAbertura() { abertura.classList.add('fim'); setTimeout(() => abertura.remove(), 350); }
abertura.addEventListener('click', fecharAbertura);
iniciar().finally(() => setTimeout(fecharAbertura, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.max(0, 1900 - performance.now())));
