import test from 'node:test'; import assert from 'node:assert/strict';
import * as f from '../docs/financas.js';
const eq = assert.deepEqual;
test('valores', () => { eq(f.centavos('1.234,56'), 123456); eq(f.centavos('19.99'), 1999); eq(f.centavos('1.500'), 150000); eq(f.centavos('-50'), -5000); eq(f.centavos('abc'), NaN); eq(f.reais(123456), 'R$ 1.234,56'); });
test('meses', () => { eq(f.somaMeses('2026-12-31', 2), '2027-02-28'); eq(f.somaMeses('2026-01-15', -1), '2025-12-15'); });
test('fatura', () => {
  const a = { dia_fechamento: 3, dia_vencimento: 10 }, b = { dia_fechamento: 28, dia_vencimento: 5 };
  eq(f.faturaDe('2026-12-02', a), '2026-12-01'); eq(f.faturaDe('2026-12-03', a), '2027-01-01');
  eq(f.faturaDe('2026-12-27', b), '2027-01-01'); eq(f.faturaDe('2026-12-28', b), '2027-02-01');
  eq(f.fechamentoFatura('2027-01-01', b), '2026-12-28'); eq(f.fechamentoFatura('2027-01-01', a), '2027-01-03');
});
test('parcelas somam o total', () => {
  const p = f.parcelar({ valor: 10000, data: '2026-12-31', parcelas: 3 }, { dia_fechamento: 3, dia_vencimento: 10 }, 'g');
  eq(p.map((x) => x.valor), [3334, 3333, 3333]); eq(p.map((x) => x.data), ['2026-12-31', '2027-01-31', '2027-02-28']);
  eq(p.map((x) => x.fatura), ['2027-01-01', '2027-02-01', '2027-03-01']);
});
const contas = [{ id: 'a', caixa_id: 'casa', tipo: 'conta', saldo_inicial: 100000 }, { id: 'b', caixa_id: 'casa', tipo: 'conta', saldo_inicial: 0 }, { id: 'x', caixa_id: 'casa', tipo: 'cartao', nome: 'X', dia_fechamento: 3, dia_vencimento: 10, saldo_inicial: 0 }, { id: 'e', caixa_id: 'emp', tipo: 'conta', saldo_inicial: 0 }];
const D = '2026-12-10', lancs = [
  { tipo: 'receita', valor: 500000, data: D, conta_id: 'a', categoria_id: 's', criado_por: 'j' },
  { tipo: 'gasto', valor: 20000, data: D, conta_id: 'x', categoria_id: 'm', fatura: '2027-01-01', criado_por: 'j' },
  { tipo: 'gasto', valor: 5000, data: D, conta_id: 'a', categoria_id: 'm', criado_por: 'c' },
  { tipo: 'transferencia', valor: 7000, data: D, conta_id: 'a', conta_destino_id: 'b' },
  { tipo: 'transferencia', valor: 30000, data: D, conta_id: 'e', conta_destino_id: 'a', natureza: 'pro_labore' },
  { tipo: 'pagamento_fatura', valor: 15000, data: D, conta_id: 'a', conta_destino_id: 'x', fatura: '2027-01-01' },
  { tipo: 'meta', valor: 40000, data: D, conta_id: 'a', meta_id: 'g' }, { tipo: 'resgate', valor: 10000, data: D, conta_id: 'a', meta_id: 'g' },
];
test('transferência interna e pagamento de fatura não são gasto', () => {
  const r = f.resumoMes('2026-12-01', 'casa', contas, lancs);
  eq([r.entradas, r.gastos, r.recebidoOutros, r.guardado, r.sobra], [500000, 25000, 30000, 30000, 475000]); eq(r.porPessoa, { j: 20000, c: 5000 });
  const e = f.resumoMes('2026-12-01', 'emp', contas, lancs); eq([e.enviadoOutros, e.gastos, e.sobra], [30000, 0, -30000]);
});
test('saldos', () => eq(f.saldos(contas, lancs, D), { a: 100000 + 500000 - 5000 - 7000 + 30000 - 15000 - 30000, b: 7000, e: -30000 }));
test('meta', () => { const p = f.progressoMeta({ id: 'g', valor_alvo: 130000, guardado_inicial: 0, prazo: '2027-10-01' }, lancs, '2026-12-28'); eq([p.guardado, p.falta, p.meses, p.porMes], [30000, 100000, 10, 10000]); });
test('a vencer', () => {
  const fixas = [{ id: 'f', nome: 'Aluguel', valor: 1, dia: 31, inicio: '2026-11-01', fim: null, ativa: true, caixa_id: 'casa' }];
  const v = f.aVencer('2027-01-01', contas, fixas, [...lancs, { tipo: 'gasto', valor: 1, conta_id: 'a', data: D, conta_fixa_id: 'f', competencia: '2026-12-01' }]);
  eq(v.map((i) => [i.nome, i.vencimento, i.valor]), [['Aluguel', '2026-11-30', 1], ['Fatura X', '2027-01-10', 5000], ['Aluguel', '2027-01-31', 1]]);
});
test('débito automático e cartão', () => {
  const fx = (o) => ({ id: o.pagamento, nome: o.pagamento, valor: 10, dia: 15, inicio: '2026-11-01', fim: null, ativa: true, caixa_id: 'casa', automatico_desde: '2026-12-01', ...o });
  const cs = contas.map((c) => ({ ...c, ativa: true })), v = f.aVencer('2026-12-01', cs, [fx({ pagamento: 'debito', conta_id: 'a' }), fx({ pagamento: 'cartao', conta_id: 'x' })], [], [], [{ conta_fixa_id: 'debito', competencia: '2026-12-01' }]);
  eq(v.map((i) => [i.nome, i.vencimento, i.sozinha]), [['debito', '2026-11-15', null], ['cartao', '2026-11-15', null], ['debito', '2026-12-15', null], ['cartao', '2026-12-15', 'cartao']]);
});
test('painel: comprometido, falta lançar e comparação', () => {
  const cs = [{ id: 'a', nome: 'A', tipo: 'conta', caixa_id: 'casa', ativa: true }, { id: 'x', nome: 'X', tipo: 'cartao', caixa_id: 'casa', ativa: true, dia_fechamento: 3, dia_vencimento: 10 }, { id: 'e', nome: 'E', tipo: 'conta', caixa_id: 'loja', ativa: true }];
  const fx = (o) => ({ nome: o.id, valor: 100, dia: null, inicio: '2026-12-01', fim: null, ativa: true, caixa_id: 'casa', pagamento: 'manual', ...o });
  const fixas = [fx({ id: 'semdia' }), fx({ id: 'parc', dia: 5, parcela_inicial: 1, fim: '2027-01-01' }), fx({ id: 'car', dia: 20, pagamento: 'cartao', conta_id: 'x', automatico_desde: '2026-12-01' }), fx({ id: 'varia', dia: 5, valor: null, valor_variavel: true }), fx({ id: 'loja', caixa_id: 'loja' })];
  const g = (o) => ({ tipo: 'gasto', conta_id: 'a', categoria_id: 'c', valor: 10, ...o });
  const lancs = [g({ data: '2026-12-10', conta_id: 'x', fatura: '2027-01-01', valor: 7 }), g({ data: '2026-12-05', conta_fixa_id: 'parc', competencia: '2026-12-01' }), g({ data: '2026-11-28' }), g({ data: '2026-11-29', valor: 99 }), g({ data: '2026-12-01', conta_id: 'e' })];
  const r = f.comprometido('2027-01-01', 3, 'casa', cs, fixas, lancs);
  // jan: a variável atrasada de dezembro também conta; sem dia 100 + cartão de 20/12 100; parcela 2/2 100 + fatura 7. fev: a de 20/01 no cartão.
  eq(r.map((m) => [m.mes, m.fixas, m.parcelas, m.semValor]), [['2027-01-01', 200, 107, 2], ['2027-02-01', 200, 0, 1], ['2027-03-01', 200, 0, 1]]);
  eq(r[0].itens.find((i) => i.tipo === 'parcelas' && i.nome.startsWith('parc')).nome, 'parc 2/2');
  const c = f.compararCategorias('2026-12-28', 'casa', cs, lancs); eq([c.total, c.antes, c.corte], [17, 10, '2026-11-28']);
  eq(f.compararCategorias('2026-11-30', 'casa', cs, lancs).corte, '2026-10-31');
});
test('equilíbrio: parte do saldo real, passa a sobra adiante e não conta nada duas vezes', () => {
  const cs = [{ id: 'a', nome: 'A', tipo: 'conta', caixa_id: 'casa', ativa: true, saldo_inicial: 100000 }, { id: 'b', nome: 'B', tipo: 'conta', caixa_id: 'casa', ativa: true, saldo_inicial: 0 }, { id: 'x', nome: 'X', tipo: 'cartao', caixa_id: 'casa', ativa: true, dia_fechamento: 3, dia_vencimento: 10, saldo_inicial: 0 }, { id: 'e', nome: 'E', tipo: 'conta', caixa_id: 'loja', ativa: true, saldo_inicial: 500000 }];
  const l = (tipo, valor, data, o = {}) => ({ tipo, valor, data, conta_id: 'a', ...o });
  const lancs = [l('receita', 20000, '2026-11-20'), l('gasto', 5000, '2026-11-25'),
    l('receita', 300000, '2026-12-05', { entrada_id: 's', entrada_mes: '2026-12-01' }), l('gasto', 10000, '2026-12-08'), l('transferencia', 7000, '2026-12-09', { conta_destino_id: 'b' }),
    l('gasto', 4000, '2026-11-10', { conta_id: 'x', fatura: '2026-12-01' }), l('pagamento_fatura', 4000, '2026-12-10', { conta_destino_id: 'x', fatura: '2026-12-01' }),
    l('gasto', 9000, '2026-12-12', { conta_id: 'x', fatura: '2027-01-01' }), l('meta', 6000, '2026-12-15', { meta_id: 'm' }), l('transferencia', 50000, '2026-12-16', { conta_id: 'e', conta_destino_id: 'a' })];
  const d = { contas: cs, lancs, valores: [], sozinhas: [], metas: [{ id: 'm', nome: 'M', ativa: true, caixa_id: 'casa', valor_alvo: 26001, guardado_inicial: 0, prazo: '2027-02-10' }],
    fixas: [{ id: 'f', nome: 'F', valor: 30000, dia: 30, inicio: '2026-12-01', fim: null, ativa: true, caixa_id: 'casa', pagamento: 'manual' }],
    entradas: [{ id: 's', nome: 'S', valor: 300000, inicio: '2026-11-01', fim: null, ativa: true, caixa_id: 'casa' }, { id: 'p', nome: 'P', valor: 80000, inicio: '2027-01-01', fim: '2027-01-01', ativa: true, caixa_id: 'casa', origem_caixa_id: 'loja' }] };
  const [dez, jan, fev, mar] = f.equilibrio('2026-12-28', 4, 'casa', d);
  eq([dez.anterior, dez.entrou, dez.aEntrar, dez.saiu, dez.aSair, dez.guardado, dez.aGuardar], [115000, 350000, 0, 14000, 30000, 6000, 0]);
  const hoje = f.saldos(cs, lancs, '2026-12-28'); eq(hoje.a + hoje.b, dez.anterior + dez.entrou - dez.saiu - dez.guardado); eq(dez.fim, hoje.a + hoje.b - 30000);
  eq([jan.anterior, jan.aEntrar, jan.aSair, jan.aGuardar], [dez.fim, 380000, 39000, 10001]); eq([fev.anterior, fev.aSair, fev.aGuardar, mar.aGuardar], [jan.fim, 30000, 10000, 0]);
  const loja = f.equilibrio('2026-12-28', 2, 'loja', d); eq([loja[0].anterior, loja[0].saiu, loja[1].aSair, loja[1].fim], [500000, 50000, 80000, 370000]);
  // pagar a fatura prevista não muda o fim do mês; conta atrasada de mês anterior pesa no mês atual
  const pago = f.equilibrio('2027-01-10', 1, 'casa', { ...d, metas: [], lancs: [...lancs, l('pagamento_fatura', 9000, '2027-01-10', { conta_destino_id: 'x', fatura: '2027-01-01' })] })[0], antes = f.equilibrio('2027-01-10', 1, 'casa', { ...d, metas: [] })[0];
  eq(pago.fim, antes.fim); eq(antes.aSair, 30000 + 30000 + 9000); eq(antes.saidas.length, 3);
  const ab = f.entradasAbertas({ tipo: 'receita', data: '2026-12-20', conta_id: 'a' }, cs, d.entradas, lancs); eq(ab.map((x) => [x.e.id, x.mes]), [['s', '2027-01-01']]);
});
test('lançamento anterior ao saldo informado não conta duas vezes', () => {
  const cs = [{ id: 'a', nome: 'A', tipo: 'conta', caixa_id: 'casa', ativa: true, saldo_inicial: 100000, saldo_em: '2026-12-28' }], l = (tipo, valor, data) => ({ tipo, valor, data, conta_id: 'a' });
  const lancs = [l('receita', 300000, '2026-12-05'), l('gasto', 40000, '2026-12-10'), l('gasto', 5000, '2026-12-28')];
  eq(f.saldos(cs, lancs, '2026-12-28').a, 95000); eq(f.saldos(cs, lancs, '2026-12-06').a, 140000); eq(f.saldos(cs, lancs, '2026-11-30').a, -160000);
  const [e] = f.equilibrio('2026-12-28', 1, 'casa', { contas: cs, lancs, fixas: [], valores: [], sozinhas: [], metas: [], entradas: [] }); eq([e.anterior, e.entrou, e.saiu, e.fim], [-160000, 300000, 45000, 95000]);
});
test('parcelamentos: cadastrados e do cartão', () => {
  const cs = [{ id: 'x', nome: 'X', tipo: 'cartao', caixa_id: 'casa', dia_fechamento: 3, dia_vencimento: 10 }, { id: 'a', nome: 'A', tipo: 'conta', caixa_id: 'casa' }];
  const compra = f.parcelar({ tipo: 'gasto', descricao: 'TV', valor: 10000, data: '2026-12-01', parcelas: 3, conta_id: 'x' }, cs[0], 'g');
  const pago = { tipo: 'pagamento_fatura', valor: compra[0].valor, conta_id: 'a', conta_destino_id: 'x', fatura: compra[0].fatura, data: '2026-12-10' };
  const fixas = [{ id: 's', nome: 'S', ativa: true, caixa_id: 'casa', parcela_inicial: 3, inicio: '2026-12-01', fim: '2027-07-01', valor: 100 }];
  const l = f.parcelamentos('casa', cs, fixas, [...compra, pago, { tipo: 'gasto', valor: 100, conta_id: 'a', data: '2026-12-15', conta_fixa_id: 's', competencia: '2026-12-01' }]);
  eq(l.map((p) => [p.nome, p.pagas, p.total, p.resta, p.fim]), [['TV', 1, 3, 6666, '2027-02-01'], ['S', 3, 10, 700, '2027-07-01']]);
  eq(f.parcelamentos('loja', cs, fixas, compra), []);
});
