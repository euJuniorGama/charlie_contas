import test from 'node:test'; import assert from 'node:assert/strict';
import { interpretar, naturezaEntre } from '../public/leitor.js';
const c = (id, nome, tipo, caixa_id = 'casa') => ({ id, nome, tipo, caixa_id, ativa: true });
const ctx = {
  hoje: '2026-12-28',
  contas: [c('nuc', 'Nubank Júnior', 'conta'), c('nux', 'Nubank cartão', 'cartao'), c('ita', 'Itaú Cíntia', 'conta'), c('c6', 'C6', 'conta', 'emp'), c('din', 'Carteira', 'dinheiro')],
  categorias: [{ id: 'mer', nome: 'Mercado', tipo: 'gasto', ativa: true, palavras: ['mercado'] }, { id: 'com', tipo: 'gasto', ativa: true, palavras: ['mercado livre'] }, { id: 'tra', tipo: 'gasto', ativa: true, palavras: ['uber', '99'] }, { id: 'sal', tipo: 'receita', ativa: true, palavras: ['salario'] }],
  metas: [{ id: 'cas', nome: 'Casamento', ativa: true }, { id: 'via', nome: 'Viagem', ativa: true }],
};
const ler = (s) => interpretar(s, ctx);
const confere = (s, e) => test(s, () => { const r = ler(s); for (const k in e) assert.deepEqual(r[k], e[k], `${k}: ${JSON.stringify(r)}`); });

confere('mercado 180 crédito Nubank', { tipo: 'gasto', valor: 18000, conta_id: 'nux', forma: 'credito', categoria_id: 'mer', descricao: 'Mercado' });
confere('mercado 180,50 pix nubank ontem', { valor: 18050, conta_id: 'nuc', forma: 'pix', data: '2026-12-27' });
confere('mercado 1.500 pix itau', { valor: 150000, conta_id: 'ita' });
confere('mercado 1.234,56 itau', { valor: 123456, conta_id: 'ita', forma: null });
confere('mercado 180 nubank', { conta_id: null, opcoes: ['nuc', 'nux'] });
confere('geladeira 3000 10x nubank crédito', { valor: 300000, parcelas: 10, conta_id: 'nux', aprender: 'geladeira', categoria_id: null, descricao: 'Geladeira' });
confere('sofá 10x de 300 nubank', { valor: 300000, parcelas: 10, conta_id: 'nux', descricao: 'Sofá' });
confere('mercado livre 90 pix c6', { valor: 9000, conta_id: 'c6', categoria_id: 'com' });
confere('uber 23 débito c6 dia 5', { valor: 2300, conta_id: 'c6', data: '2026-12-05', categoria_id: 'tra' });
confere('2 pizzas 80 dinheiro', { valor: 8000, conta_id: 'din', forma: 'dinheiro', aprender: 'pizzas' });
confere('99 25 pix itaú', { valor: 9900 });
confere('99 R$ 25 pix itaú', { valor: 2500, categoria_id: 'tra' });
confere('transferi 500 do itaú para nubank', { tipo: 'transferencia', valor: 50000, conta_id: 'ita', conta_destino_id: 'nuc' });
confere('pró-labore 3000 c6 para nubank', { tipo: 'transferencia', valor: 300000, conta_id: 'c6', conta_destino_id: 'nuc', natureza: 'pro_labore' });
confere('recebi 5 mil salário itaú', { tipo: 'receita', valor: 500000, conta_id: 'ita', categoria_id: 'sal' });
confere('salário 5000 itaú', { tipo: 'receita', categoria_id: 'sal' });
confere('guardei 300 casamento itaú', { tipo: 'meta', valor: 30000, meta_id: 'cas', conta_id: 'ita' });
confere('paguei fatura nubank 1200 itaú', { tipo: 'pagamento_fatura', valor: 120000, conta_destino_id: 'nux', conta_id: 'ita' });
confere('mercado 50 pix itaú 25/12', { data: '2026-12-25', valor: 5000 });
confere('mercado 50 pix itaú 30/12', { data: '2025-12-30' });
confere('mercado', { valor: null });
test('natureza entre caixas', () => {
  const caixas = [{ id: 'casa', tipo: 'casa' }, { id: 'emp', tipo: 'empresa' }], a = ctx.contas[0], e = ctx.contas[3];
  assert.equal(naturezaEntre(e, a, caixas), 'retirada'); assert.equal(naturezaEntre(e, a, caixas, 'pro_labore'), 'pro_labore');
  assert.equal(naturezaEntre(a, e, caixas), 'aporte'); assert.equal(naturezaEntre(a, ctx.contas[2], caixas), null);
});
