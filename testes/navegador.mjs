// Teste de ponta a ponta: app real no navegador, PostgREST real, Postgres com a migração real; login e cadastro são imitados.
import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process'; import assert from 'node:assert/strict';
const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
const raiz = new URL('../public/', import.meta.url).pathname, SEG = 'segredo-de-teste-com-mais-de-32-caracteres', fotos = '/tmp/fotos'; fs.mkdirSync(fotos, { recursive: true });
const sql = (s) => execFileSync('psql', ['-h', '/tmp/pg', '-p', '5544', '-U', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', s]).toString().trim();
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const jwt = (sub, role = 'authenticated') => { const c = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub, role, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 }); return c + '.' + crypto.createHmac('sha256', SEG).update(c).digest('base64url'); };
const srv = http.createServer((q, r) => { const f = path.join(raiz, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)); }).listen(8123);

sql(`truncate auth.users cascade; delete from lancamentos; delete from contas_fixas; delete from metas; delete from contas; delete from caixas where tipo='empresa'; delete from convites; update categorias set palavras = array_remove(palavras,'geladeira');
insert into convites(codigo_hash) values (encode(sha256('ABCD1234EFGH'),'hex')); insert into auth.users(email,senha) values('estranho@x.com','12345678')`);
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
async function rota(route) {
  const req = route.request(), u = new URL(req.url()), j = (status, o) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(o) });
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  if (u.pathname.startsWith('/rest/v1')) {
    const hd = { ...req.headers() }; delete hd.host; delete hd['content-length'];
    if (!/^Bearer ey/.test(hd.authorization || '')) delete hd.authorization;
    const r = await fetch('http://127.0.0.1:3055' + u.pathname.slice(8) + u.search, { method: req.method(), headers: hd, body: req.postData() ?? undefined });
    return route.fulfill({ status: r.status, headers: { ...cors, 'content-type': r.headers.get('content-type') || 'application/json' }, body: await r.text() });
  }
  const b = req.postDataJSON() || {};
  if (u.pathname.includes('/auth/v1/token')) {
    const id = sql(`select id from auth.users where email='${b.email}' and senha='${b.password}'`); if (!id) return j(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' });
    return j(200, { access_token: jwt(id), refresh_token: 'r', token_type: 'bearer', expires_in: 3600, user: { id, email: b.email, aud: 'authenticated' } });
  }
  if (u.pathname.endsWith('/functions/v1/cadastro')) {
    const cod = String(b.codigo).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const ok = sql(`update convites set usado_em=now() where codigo_hash=encode(sha256('${cod}'),'hex') and usado_em is null and expira_em>now() returning coalesce(user_id::text,'novo')`);
    if (!ok) return j(403, { erro: 'Código inválido, vencido ou já usado.' });
    if (ok !== 'novo') return j(200, { email: sql(`update auth.users set senha='${b.senha}' where id='${ok}' returning email`) });
    const id = sql(`insert into auth.users(email,senha) values('${b.email}','${b.senha}') returning id`); sql(`insert into membros values('${id}','${b.nome}')`); return j(200, { email: b.email });
  }
  return j(200, {});
}
const nav = await chromium.launch(), falhas = [];
async function abrirApp(esquema = 'light') {
  const cx = await nav.newContext({ viewport: { width: 390, height: 844 }, colorScheme: esquema, locale: 'pt-BR', acceptDownloads: true }), p = await cx.newPage();
  p.on('pageerror', (e) => falhas.push('pageerror ' + e.message)); p.on('console', (m) => m.type() === 'error' && !/40[03]/.test(m.text()) && falhas.push(m.text()));
  await p.route('https://guoyvyfygdurpgcqnkkm.supabase.co/**', rota); await p.goto('http://localhost:8123/'); return p;
}
const foto = (p, n) => p.screenshot({ path: `${fotos}/${n}.png` });
const bt = (p, n, ex = true) => p.getByRole('button', { name: n, exact: ex });
const folha = (p) => p.locator('#folha');
const salvar = async (p) => { await folha(p).locator('button[type=submit]').click(); await folha(p).waitFor({ state: 'hidden', timeout: 5000 }).catch(async () => { await foto(p, 'erro'); throw new Error('não salvou: ' + await folha(p).locator('.erro').innerText()); }); };
const aba = (p, n) => p.locator('nav.abas').getByRole('button', { name: n, exact: true }).click();

const p = await abrirApp();
await bt(p, 'Tenho um código').click(); await foto(p, '01-cadastro');
const cad = async (pg, cod, nome, email, senha) => { await pg.getByLabel('Código').fill(cod); await pg.getByLabel('Seu nome').fill(nome); await pg.getByLabel('E-mail').fill(email); await pg.getByLabel(/^Senha/).fill(senha); await bt(pg, 'Criar meu acesso').click(); };
await cad(p, 'errado', 'Jota', 'j@x.com', 'senha1234'); await p.getByText('Código inválido').waitFor();
await cad(p, 'abcd-1234-efgh', 'Júnior', 'j@x.com', 'senha1234'); await p.getByText('Nada lançado ainda.').waitFor();

const conta = async (o) => { await folha(p).getByLabel('Apelido').fill(o.nome); if (o.tipo) await folha(p).getByLabel('Tipo').selectOption(o.tipo); if (o.caixa) await folha(p).getByLabel('De quem é o dinheiro').selectOption({ label: o.caixa }); if (o.saldo) await folha(p).getByLabel('Saldo hoje').fill(o.saldo); if (o.f) { await folha(p).getByLabel('Dia do fechamento').fill(o.f); await folha(p).getByLabel('Dia do vencimento').fill(o.v); } await salvar(p); };
await bt(p, 'Cadastrar primeira conta').click(); await conta({ nome: 'Itaú Júnior', saldo: '2.000,00' });
await bt(p, 'Ajustes').click(); await bt(p, 'Adicionar empresa').click(); await folha(p).getByLabel('Nome').fill('Alcateia'); await salvar(p);
for (const c of [{ nome: 'Nubank', tipo: 'cartao', f: '3', v: '10' }, { nome: 'Nubank Cíntia', saldo: '500' }, { nome: 'C6 Alcateia', caixa: 'Alcateia', saldo: '10.000' }]) { await bt(p, 'Adicionar').first().click(); await conta(c); }
await foto(p, '02-ajustes');
await p.getByRole('button', { name: 'Voltar' }).click();

const lancar = async (t, antes) => { await p.getByLabel('O que você gastou?').fill(t); await bt(p, 'Lançar').first().click(); if (antes) await antes(folha(p)); await salvar(p); };
await lancar('recebi 5000 salário itaú');
await lancar('mercado 180,50 pix itaú', () => foto(p, '03-confere'));
await lancar('geladeira 3000 10x crédito nubank', async (f) => { await f.locator('button[type=submit]').click(); await f.getByText('Escolha a categoria.').waitFor(); await f.getByLabel('Categoria').selectOption({ label: 'Compras' }); await f.getByText('Lembrar que "geladeira" é Compras').waitFor(); await foto(p, '04-parcelado'); });
await lancar('transferi 500 do itaú para nubank cintia');
await lancar('pró-labore 3000 c6 para itaú', async (f) => assert.equal(await f.getByLabel('Entre caixas, isto é').inputValue(), 'pro_labore'));
assert.equal(sql("select count(*)||' '||sum(valor) from lancamentos where parcelas=10"), '10 300000');
assert.equal(sql("select palavras @> '{geladeira}' from categorias where nome='Compras'"), 't');
await aba(p, 'Metas'); await bt(p, 'Nova meta').click(); await folha(p).getByLabel('Nome').fill('Casamento'); await folha(p).getByLabel('Quanto precisam').fill('30.000'); await folha(p).getByLabel('Até quando').fill('2027-10-10'); await salvar(p);
await aba(p, 'Lançar'); await lancar('guardei 1000 casamento itaú');
await aba(p, 'Metas'); await foto(p, '05-metas');
await bt(p, 'Tirar').click(); await folha(p).getByLabel('Valor').fill('2000'); await folha(p).getByLabel('Entra em').selectOption({ label: 'Itaú Júnior' }); await folha(p).locator('button[type=submit]').click(); await folha(p).getByText('A meta não tem esse valor guardado.').waitFor(); await bt(p, 'Fechar').click();
await aba(p, 'A vencer'); await bt(p, 'Nova conta').click(); await folha(p).getByLabel('Nome').fill('Aluguel'); await folha(p).getByLabel('Valor').fill('1500'); await folha(p).getByLabel('Dia do vencimento').fill('5'); await folha(p).getByLabel('Categoria').selectOption({ label: 'Moradia' }); await salvar(p); await foto(p, '06-vencer');
const pagarItem = (n) => p.locator('.item', { hasText: n }).getByRole('button', { name: 'Pagar', exact: true }).first().click();
await pagarItem('Aluguel'); await folha(p).getByLabel('Conta ou cartão').selectOption({ label: 'Itaú Júnior' }); await salvar(p);
await pagarItem('Fatura Nubank'); assert.equal(await folha(p).getByLabel('Valor').inputValue(), '300,00'); await folha(p).getByLabel('Sai de').selectOption({ label: 'Itaú Júnior' }); await salvar(p);
assert.equal(await p.locator('.item', { hasText: 'Fatura Nubank' }).count(), sql("select count(*) from lancamentos where parcela=2 and fatura <= (date_trunc('month', current_date) + interval '1 month')") === '1' ? 1 : 0);
await aba(p, 'Mês'); await foto(p, '07-mes');
const mesTxt = await p.locator('.conta-mes').first().innerText();
// Entradas 5000 + 3000 da empresa; gastos 180,50 + 300 + 1500; meta 1000. Transferência e fatura fora.
for (const v of ['5.000,00', '3.000,00', '1.980,50', '1.000,00', '5.019,50']) assert.ok(mesTxt.includes(v), v + ' em ' + mesTxt);
const saldoItau = await p.locator('.conta-mes .linha', { hasText: 'Itaú Júnior' }).innerText(); assert.ok(saldoItau.includes('6.519,50'), saldoItau);
await bt(p, 'Alcateia').click(); assert.ok((await p.locator('.conta-mes').first().innerText()).includes('-R$ 3.000,00')); await bt(p, 'Casa').click();
// editar e apagar
await p.locator('.item', { hasText: 'Mercado' }).last().click(); await folha(p).getByLabel('Valor').fill('200'); await salvar(p); assert.equal(sql("select valor from lancamentos where descricao='Mercado'"), '20000');
await p.locator('.item', { hasText: 'Geladeira' }).last().click(); await foto(p, '08-editar'); await bt(p, 'Apagar a compra toda').click(); await bt(p, 'Toque de novo para confirmar').click(); await folha(p).waitFor({ state: 'hidden' }); assert.equal(sql('select count(*) from lancamentos where parcelas is not null'), '0');
// exportar
await aba(p, 'Lançar'); await bt(p, 'Ajustes').click(); const [dl] = await Promise.all([p.waitForEvent('download'), bt(p, 'Baixar planilha').click()]); assert.ok(fs.readFileSync(await dl.path(), 'utf8').includes('"Mercado"'));
// convidar a segunda pessoa
await bt(p, 'Convidar pessoa').click(); const cod = await folha(p).locator('.codigo').innerText(); await foto(p, '09-convite');
const c = await abrirApp('dark'); await bt(c, 'Tenho um código').click(); await cad(c, cod, 'Cíntia', 'c@x.com', 'senha5678'); await c.getByText('Mercado').first().waitFor(); await foto(c, '10-escuro');
await c.getByLabel('O que você gastou?').fill('farmácia 45 pix nubank'); await bt(c, 'Lançar').first().click(); await salvar(c); assert.equal(sql("select m.nome from lancamentos l join membros m on m.user_id=l.criado_por where descricao='Farmácia'"), 'Cíntia');
await bt(p, 'Fechar').click(); await p.reload(); await p.getByText('Farmácia').first().waitFor(); await p.getByLabel('O que você gastou?').fill('padaria 32,50 pix itaú'); await foto(p, '11-entrada'); await bt(p, 'Lançar').first().click(); await foto(p, '12-entrada-confere'); await bt(p, 'Fechar').click();
// estranho logado e anônimo não veem nem gravam nada
const api = (cam, tok, op = {}) => fetch('http://127.0.0.1:3055/' + cam, { ...op, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) } });
const est = jwt(sql("select id from auth.users where email='estranho@x.com'")), eu = jwt(sql("select user_id from membros where nome='Júnior'"));
for (const t of ['lancamentos', 'contas', 'caixas', 'categorias', 'metas', 'contas_fixas', 'membros']) { assert.deepEqual(await (await api(t, est)).json(), [], t); assert.ok((await api(t)).status >= 400, t); }
assert.ok((await api('convites', est)).status >= 400); assert.ok((await api('convites', eu)).status >= 400);
assert.ok((await api('caixas', est, { method: 'POST', body: '{"nome":"x","tipo":"empresa"}' })).status >= 400);
assert.ok((await api('membros', eu, { method: 'POST', body: '{"nome":"x"}' })).status >= 400);
assert.ok((await api('rpc/criar_convite', est, { method: 'POST', body: '{}' })).status >= 400); assert.ok((await api('rpc/criar_convite', null, { method: 'POST', body: '{}' })).status >= 400);
const e = await abrirApp(); await e.getByLabel('E-mail').fill('estranho@x.com'); await e.getByLabel('Senha').fill('12345678'); await bt(e, 'Entrar').click(); await e.getByText('não tem acesso').waitFor();
for (const pg of [p, c]) { const larg = await pg.evaluate(() => document.documentElement.scrollWidth); assert.ok(larg <= 390, 'rolagem lateral ' + larg); }
await nav.close(); srv.close(); assert.deepEqual(falhas, []); console.log('TUDO CERTO');
