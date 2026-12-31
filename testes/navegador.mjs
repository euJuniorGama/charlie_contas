// Teste de ponta a ponta: app real no navegador, PostgREST real, Postgres com a migração real; login e cadastro são imitados.
import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process'; import assert from 'node:assert/strict';
const { chromium } = createRequire('/opt/node22/lib/node_modules/')('playwright');
const raiz = new URL('../docs/', import.meta.url).pathname, SEG = 'segredo-de-teste-com-mais-de-32-caracteres', fotos = '/tmp/fotos'; fs.mkdirSync(fotos, { recursive: true });
const sql = (s) => execFileSync('psql', ['-h', '/tmp/pg', '-p', '5544', '-U', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', s]).toString().trim();
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const jwt = (sub, role = 'authenticated') => { const c = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub, role, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 }); return c + '.' + crypto.createHmac('sha256', SEG).update(c).digest('base64url'); };
const srv = http.createServer((q, r) => { const f = path.join(raiz, q.url === '/' ? 'index.html' : q.url.split('?')[0]); if (!fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }).end(fs.readFileSync(f)); }).listen(8123);

sql(`update config_push set publica='BPp0', privada='x' where publica is null; truncate auth.users cascade; delete from lancamentos; delete from entradas_previstas; delete from avisos_enviados; delete from valores_mes; delete from contas_fixas; delete from metas; delete from contas; delete from caixas where tipo='empresa'; delete from convites; update categorias set palavras = array_remove(palavras,'geladeira');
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
  if (u.pathname.endsWith('/functions/v1/avisos')) return j(200, { aparelhos: 1 });
  return j(200, {});
}
const nav = await chromium.launch(), falhas = [];
async function abrirApp(esquema = 'light', reducedMotion = 'reduce') {
  const cx = await nav.newContext({ viewport: { width: 390, height: 844 }, colorScheme: esquema, reducedMotion, locale: 'pt-BR', acceptDownloads: true, serviceWorkers: 'block' }), p = await cx.newPage(); p.setDefaultTimeout(8000);
  await p.addInitScript(simularPush);
  p.on('pageerror', (e) => falhas.push('pageerror ' + e.message)); p.on('console', (m) => m.type() === 'error' && !/40[03]/.test(m.text()) && falhas.push(m.text()));
  await p.route('https://guoyvyfygdurpgcqnkkm.supabase.co/**', rota); await p.goto('http://localhost:8123/'); return p;
}
// Navegador de teste não tem serviço de push: imita só a inscrição do aparelho.
function simularPush() {
  let ins = null, perm = 'default';
  const pushManager = { getSubscription: async () => ins, subscribe: async (o) => { if (!(o.applicationServerKey instanceof Uint8Array)) throw new Error('chave'); return (ins = { endpoint: 'https://push.exemplo/1', toJSON: () => ({ endpoint: 'https://push.exemplo/1', keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { ins = null; } }); } };
  const reg = { pushManager };
  Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => reg, ready: Promise.resolve(reg), getRegistration: async () => reg, addEventListener() {} } });
  Object.defineProperty(window, 'Notification', { value: { get permission() { return perm; }, requestPermission: async () => (perm = 'granted') } });
  navigator.setAppBadge = async (n) => { window.numeroIcone = n; }; navigator.clearAppBadge = async () => { window.numeroIcone = 0; };
}
const foto = (p, n) => p.screenshot({ path: `${fotos}/${n}.png` });
const bt = (p, n, ex = true) => p.getByRole('button', { name: n, exact: ex });
const folha = (p) => p.locator('#folha');
const salvar = async (p) => { await folha(p).locator('button[type=submit]').click(); await folha(p).waitFor({ state: 'hidden', timeout: 5000 }).catch(async () => { await foto(p, 'erro'); throw new Error('não salvou: ' + await folha(p).locator('.erro').innerText()); }); };
const aba = (p, n) => p.locator('nav.abas').getByRole('button', { name: new RegExp('^' + n) }).click();

// abertura: desenha o lobo e o nome, sai sozinha e um toque pula
{ const a = await abrirApp('dark', 'no-preference'); for (const t of [350, 400, 550]) { await a.waitForTimeout(t); await a.screenshot({ path: `${fotos}/40-abertura-${t}.png` }); } await a.locator('#abertura').waitFor({ state: 'detached', timeout: 3000 }); await a.getByRole('button', { name: 'Entrar' }).click({ trial: true });
  await a.reload(); await a.locator('#abertura').click(); await a.locator('#abertura').waitFor({ state: 'detached', timeout: 900 }); await a.context().close(); }
const p = await abrirApp();
const vazioOk = async () => { await aba(p, 'Painel'); for (const t of ['Cadastrar conta', 'Cadastrar conta fixa', 'Criar meta']) await bt(p, t).first().waitFor(); assert.ok(!/R\$/.test(await p.locator('main').innerText()), 'zero mostrado como resultado'); assert.ok(!/^0$/m.test(await p.locator('main').innerText()), 'zero solto'); await p.screenshot({ path: `${fotos}/30-painel-vazio.png`, fullPage: true }); await aba(p, 'Início'); };
await bt(p, 'Tenho um código').click(); await foto(p, '01-cadastro');
const cad = async (pg, cod, nome, email, senha) => { await pg.getByLabel('Código').fill(cod); await pg.getByLabel('Seu nome').fill(nome); await pg.getByLabel('E-mail').fill(email); await pg.getByLabel(/^Senha/).fill(senha); await bt(pg, 'Criar meu acesso').click(); };
await cad(p, 'errado', 'Jota', 'j@x.com', 'senha1234'); await p.getByText('Código inválido').waitFor();
await cad(p, 'abcd-1234-efgh', 'Ana', 'j@x.com', 'senha1234'); await p.getByText('Nada lançado ainda.').waitFor(); await vazioOk();

const conta = async (o) => { await folha(p).getByLabel('Apelido').fill(o.nome); if (o.tipo) await folha(p).getByLabel('Tipo').selectOption(o.tipo); if (o.caixa) await folha(p).getByLabel('De quem é o dinheiro').selectOption({ label: o.caixa }); if (o.saldo) await folha(p).getByLabel('Saldo hoje').fill(o.saldo); if (o.f) { await folha(p).getByLabel('Dia do fechamento').fill(o.f); await folha(p).getByLabel('Dia do vencimento').fill(o.v); } await salvar(p); };
await bt(p, 'Cadastrar primeira conta').click(); await conta({ nome: 'Itaú Ana', saldo: '2.000,00' });
await bt(p, 'Ajustes').click(); await bt(p, 'Adicionar empresa').click(); await folha(p).getByLabel('Nome').fill('Loja'); await salvar(p);
for (const c of [{ nome: 'Nubank', tipo: 'cartao', f: '3', v: '10' }, { nome: 'Nubank Bia', saldo: '500' }, { nome: 'C6 Loja', caixa: 'Loja', saldo: '10.000' }]) { await bt(p, 'Adicionar').first().click(); await conta(c); }
await foto(p, '02-ajustes');
await p.getByRole('button', { name: 'Voltar' }).click();

const lancar = async (t, antes) => { await p.getByLabel('O que você gastou?').fill(t); await p.locator('main form.lancar button').click(); if (antes) await antes(folha(p)); await salvar(p); };
await lancar('recebi 5000 salário itaú');
await lancar('mercado 180,50 pix itaú', () => foto(p, '03-confere'));
await lancar('geladeira 3000 10x crédito nubank', async (f) => { await f.locator('button[type=submit]').click(); await f.getByText('Escolha a categoria.').waitFor(); await f.getByLabel('Categoria').selectOption({ label: 'Compras' }); await f.getByText('Lembrar que "geladeira" é Compras').waitFor(); await foto(p, '04-parcelado'); });
await lancar('transferi 500 do itaú para nubank bia');
await lancar('pró-labore 3000 c6 para itaú', async (f) => assert.equal(await f.getByLabel('Entre caixas, isto é').inputValue(), 'pro_labore'));
assert.equal(sql("select count(*)||' '||sum(valor) from lancamentos where parcelas=10"), '10 300000');
assert.equal(sql("select palavras @> '{geladeira}' from categorias where nome='Compras'"), 't');
await aba(p, 'Metas'); await bt(p, 'Nova meta').click(); await folha(p).getByLabel('Nome').fill('Casamento'); await folha(p).getByLabel('Quanto precisam').fill('30.000'); await folha(p).getByLabel('Até quando').fill('2027-10-10'); await salvar(p);
await aba(p, 'Início'); await lancar('guardei 1000 casamento itaú');
await aba(p, 'Metas'); await foto(p, '05-metas');
await bt(p, 'Tirar').click(); await folha(p).getByLabel('Valor').fill('2000'); await folha(p).getByLabel('Entra em').selectOption({ label: 'Itaú Ana' }); await folha(p).locator('button[type=submit]').click(); await folha(p).getByText('A meta não tem esse valor guardado.').waitFor(); await bt(p, 'Fechar').click();
await aba(p, 'A vencer'); await bt(p, 'Nova conta fixa').click(); await folha(p).getByLabel('Nome').fill('Aluguel'); await folha(p).getByLabel('Valor', { exact: true }).fill('1500'); await folha(p).getByLabel('Dia do vencimento').fill('5'); await folha(p).getByLabel('Categoria').selectOption({ label: 'Moradia' }); await salvar(p); await foto(p, '06-vencer');
const pagarItem = (n) => p.locator('.item', { hasText: n }).getByRole('button', { name: 'Pagar', exact: true }).first().click();
await pagarItem('Aluguel'); await folha(p).getByLabel('Conta ou cartão').selectOption({ label: 'Itaú Ana' }); await salvar(p);
await pagarItem('Fatura Nubank'); assert.equal(await folha(p).getByLabel('Valor').inputValue(), '300,00'); await folha(p).getByLabel('Sai de').selectOption({ label: 'Itaú Ana' }); await salvar(p);
assert.equal(await p.locator('.item', { hasText: 'Fatura Nubank' }).count(), sql("select count(*) from lancamentos where parcela=2 and fatura <= (date_trunc('month', current_date) + interval '1 month')") === '1' ? 1 : 0);
await aba(p, 'Painel'); await bt(p, 'Ver o mês').click(); await foto(p, '07-mes');
const mesTxt = await p.locator('.conta-mes').first().innerText();
// Entradas 5000 + 3000 da empresa; gastos 180,50 + 300 + 1500; meta 1000. Transferência e fatura fora.
for (const v of ['5.000,00', '3.000,00', '1.980,50', '1.000,00', '5.019,50']) assert.ok(mesTxt.includes(v), v + ' em ' + mesTxt);
const saldoItau = await p.locator('.conta-mes .linha', { hasText: 'Itaú Ana' }).innerText(); assert.ok(saldoItau.includes('6.519,50'), saldoItau);
await bt(p, 'Loja').click(); assert.ok((await p.locator('.conta-mes').first().innerText()).includes('-R$ 3.000,00')); await bt(p, 'Casa').click();
// editar e apagar
await p.locator('.item', { hasText: 'Mercado' }).last().click(); await folha(p).getByLabel('Valor').fill('200'); await salvar(p); assert.equal(sql("select valor from lancamentos where descricao='Mercado'"), '20000');
await p.locator('.item', { hasText: 'Geladeira' }).last().click(); await foto(p, '08-editar'); await bt(p, 'Apagar a compra toda').click(); await bt(p, 'Toque de novo para confirmar').click(); await folha(p).waitFor({ state: 'hidden' }); assert.equal(sql('select count(*) from lancamentos where parcelas is not null'), '0');
// exportar
await aba(p, 'Início'); await bt(p, 'Ajustes').click(); const [dl] = await Promise.all([p.waitForEvent('download'), bt(p, 'Baixar planilha').click()]); assert.ok(fs.readFileSync(await dl.path(), 'utf8').includes('"Mercado"'));
// convidar a segunda pessoa
await bt(p, 'Convidar pessoa').click(); const cod = await folha(p).locator('.codigo').innerText(); await foto(p, '09-convite');
const c = await abrirApp('dark'); await bt(c, 'Tenho um código').click(); await cad(c, cod, 'Bia', 'c@x.com', 'senha5678'); await c.locator('.item', { hasText: 'Mercado' }).first().waitFor(); await foto(c, '10-escuro');
await c.getByLabel('O que você gastou?').fill('farmácia 45 pix nubank'); await c.locator('main form.lancar button').click(); await salvar(c); assert.equal(sql("select m.nome from lancamentos l join membros m on m.user_id=l.criado_por where descricao='Farmácia'"), 'Bia');
await bt(p, 'Fechar').click(); await p.reload(); await p.getByText('Farmácia').first().waitFor(); await p.getByLabel('O que você gastou?').fill('padaria 32,50 pix itaú'); await foto(p, '11-entrada'); await p.locator('main form.lancar button').click(); await foto(p, '12-entrada-confere'); await bt(p, 'Fechar').click();
// lançar com o campo vazio
const esteMes = await p.evaluate(() => new Date().toLocaleDateString('en-CA').slice(0, 7));
// conta com dia que já passou começa no mês seguinte
if (new Date().getDate() > 1) { await bt(p, 'Conta fixa').click(); await folha(p).getByLabel('Dia do vencimento').fill('1'); assert.notEqual(await folha(p).getByLabel('Primeiro mês').inputValue(), esteMes); await bt(p, 'Fechar').click(); }
await p.getByLabel('O que você gastou?').fill(''); await p.locator('main form.lancar button').click(); await folha(p).getByText('Novo lançamento').waitFor(); assert.equal(await folha(p).getByLabel('Valor').inputValue(), ''); assert.equal(await folha(p).getByLabel('Conta ou cartão').inputValue(), ''); await foto(p, '13-em-branco');
await folha(p).getByLabel('Valor').fill('70'); await folha(p).getByLabel('Descrição').fill('Feira'); await folha(p).getByLabel('Conta ou cartão').selectOption({ label: 'Itaú Ana' }); await folha(p).getByLabel('Categoria').selectOption({ label: 'Mercado' }); await salvar(p); assert.equal(sql("select valor from lancamentos where descricao='Feira'"), '7000');
// conta variável, só para a Bia: lembrete no dia 1 garante que já está valendo
await bt(p, 'Conta fixa').click(); await folha(p).getByLabel('Nome').fill('Luz'); await folha(p).getByLabel('O valor é').selectOption('varia'); await folha(p).getByLabel('Dia do vencimento').fill('28'); await folha(p).getByLabel('Primeiro mês').fill(esteMes); assert.equal(await folha(p).getByLabel('Dia do lembrete para colocar o valor').inputValue(), '30');
assert.match(await folha(p).innerText(), /Todo dia 30, o app pede o valor da conta que vence no dia 28 do mês seguinte/); await folha(p).getByLabel('Dia do lembrete para colocar o valor').fill('1'); await folha(p).getByLabel('Quem recebe os avisos').selectOption({ label: 'Bia' }); await folha(p).getByLabel('Categoria').selectOption({ label: 'Moradia' }); await foto(p, '14-variavel'); await salvar(p);
assert.equal(sql("select valor is null and valor_variavel and lembrete_dia=1 and avisar_user=(select user_id from membros where nome='Bia') from contas_fixas where nome='Luz'"), 't');
// parcelamento já na 3ª de 10
await bt(p, 'Parcelamento').click(); await folha(p).getByLabel('Nome').fill('Sofá'); await folha(p).getByLabel('Valor de cada parcela').fill('250'); await folha(p).getByLabel('Próxima parcela a pagar').fill('3'); await folha(p).getByLabel('Dia do vencimento').fill('15'); await folha(p).getByLabel('Mês dessa parcela').fill(esteMes); await folha(p).locator('button[type=submit]').click(); await folha(p).getByText('Confira as parcelas').waitFor(); await folha(p).getByLabel('Total de parcelas').fill('10'); await foto(p, '15-parcelamento'); await salvar(p);
assert.equal(sql("select fim = (inicio + interval '7 months')::date from contas_fixas where nome='Sofá'"), 't');
await aba(p, 'A vencer'); await p.getByText('Sofá 3/10').waitFor(); await p.getByText('Sofá 4/10').waitFor(); await foto(p, '16-vencer');
await p.locator('.item', { hasText: 'Luz' }).getByRole('button', { name: 'Colocar valor' }).first().click(); await folha(p).getByLabel('Valor do mês').fill('183,40'); await salvar(p); assert.equal(sql('select valor from valores_mes'), '18340');
await pagarItem('Luz'); assert.equal(await folha(p).getByLabel('Valor').inputValue(), '183,40'); await folha(p).getByLabel('Conta ou cartão').selectOption({ label: 'Itaú Ana' }); await salvar(p); assert.equal(sql("select valor from lancamentos where descricao='Luz'"), '18340');
// ligar avisos, número no ícone, desligar
await c.reload(); await bt(c, 'Ligar avisos neste aparelho').click(); await c.getByText('Enviei um aviso de teste.').waitFor(); assert.equal(sql("select m.nome from aparelhos a join membros m using (user_id)"), 'Bia');
const espera = Number(sql("select count(distinct (item_id, competencia)) from pendencias((now() at time zone 'America/Sao_Paulo')::date) where user_id=(select user_id from membros where nome='Bia')")); await c.reload(); await c.locator('nav.abas').waitFor(); assert.equal(await c.evaluate(() => window.numeroIcone), espera); await foto(c, '17-chamada');
await bt(c, 'Ajustes').click(); await bt(c, 'Ligar avisos neste aparelho').click(); await bt(c, 'Desligar').click(); await bt(c, 'Ligar avisos neste aparelho').waitFor(); assert.equal(sql('select count(*) from aparelhos'), '0');
// início novo: carrossel, extrato, ocultar valores e botão central
await aba(p, 'Início'); await foto(p, '18-inicio'); const cartao = p.getByRole('region', { name: 'Itaú Ana' }); await cartao.scrollIntoViewIfNeeded(); await cartao.getByRole('button', { name: 'Ver extrato' }).click(); await folha(p).getByText('Extrato Itaú Ana').waitFor(); assert.ok(await folha(p).locator('.item').count() > 3); await foto(p, '19-extrato'); await bt(p, 'Fechar').click();
await cartao.getByRole('button', { name: 'Novo gasto' }).click(); assert.equal(await folha(p).getByLabel('Conta ou cartão').locator('option:checked').innerText(), 'Itaú Ana'); await bt(p, 'Fechar').click();
await cartao.getByRole('button', { name: 'Ocultar valores' }).click(); assert.ok(!/R\$ \d/.test(await p.locator('main').innerText())); await p.waitForTimeout(100); assert.ok(await p.locator('.carrossel').evaluate((e) => e.scrollLeft > 100)); await foto(p, '20-oculto');
await aba(p, 'Painel'); assert.ok(!/R\$ \d/.test(await p.locator('main').innerText())); await p.reload(); await aba(p, 'Painel'); assert.ok(!/R\$ \d/.test(await p.locator('main').innerText())); await p.reload(); await p.getByRole('button', { name: 'Mostrar valores' }).first().click(); assert.ok(/R\$ \d/.test(await p.locator('main').innerText()));
await aba(p, 'Lançar'); await folha(p).getByLabel('O que você gastou?').fill('padaria 12 pix itaú'); await foto(p, '21-central'); await folha(p).getByRole('button', { name: 'Lançar', exact: true }).click(); await salvar(p); assert.equal(sql("select valor from lancamentos where descricao='Padaria'"), '1200');
// conta sem vencimento: guarda, não vence, e completa depois
await bt(p, 'Conta fixa').click(); await folha(p).getByLabel('Nome').fill('Streaming'); await folha(p).getByLabel('Valor', { exact: true }).fill('40,90'); await folha(p).getByText('não gera aviso').waitFor(); await salvar(p); assert.equal(sql("select dia is null and valor=4090 from contas_fixas where nome='Streaming'"), 't');
await aba(p, 'A vencer'); await p.getByText('Falta o vencimento: R$ 40,90').waitFor(); await foto(p, '22-sem-dia'); await p.locator('.item', { hasText: 'Streaming' }).click(); await folha(p).getByLabel('Dia do vencimento').fill('9'); await salvar(p); assert.equal(await p.getByText('Falta o vencimento').count(), 0);
// no cartão: à vista ou parcelado, com a 1ª parcela na fatura vigente; compra à vista vira parcelada na edição
await aba(p, 'Início'); await p.locator('main form.lancar button').click(); await folha(p).getByLabel('Valor').fill('900'); await folha(p).getByLabel('Descrição').fill('Bicicleta'); assert.equal(await folha(p).getByRole('button', { name: 'Parcelado' }).count(), 0); await folha(p).getByLabel('Conta ou cartão').selectOption({ label: 'Nubank' }); await folha(p).getByLabel('Categoria').selectOption({ label: 'Lazer' });
await bt(p, 'Parcelado').click(); await folha(p).locator('button[type=submit]').click(); await folha(p).getByText('Escolha em quantas vezes.').waitFor(); await folha(p).getByLabel('Em quantas vezes').selectOption('3'); await folha(p).getByText(/A 1ª parcela entra na fatura que vence em/).waitFor(); assert.equal(await folha(p).getByLabel('Em quantas vezes').locator('option:checked').innerText(), '3x de R$ 300,00'); await foto(p, '60-parcelado'); await salvar(p);
assert.equal(sql("select count(*)||' '||sum(valor)||' '||count(distinct fatura) from lancamentos where descricao='Bicicleta'"), '3 90000 3');
await p.locator('main form.lancar button').click(); await folha(p).getByLabel('Valor').fill('100'); await folha(p).getByLabel('Descrição').fill('Tênis'); await folha(p).getByLabel('Conta ou cartão').selectOption({ label: 'Nubank' }); await folha(p).getByLabel('Categoria').selectOption({ label: 'Compras' }); await salvar(p); assert.equal(sql("select count(*) from lancamentos where descricao='Tênis' and parcelas is null and fatura is not null"), '1');
await p.locator('.item', { hasText: 'Tênis' }).first().click(); await bt(p, 'Parcelado').click(); await folha(p).getByLabel('Em quantas vezes').selectOption('2'); await salvar(p); assert.equal(sql("select count(*)||' '||sum(valor)||' '||count(distinct grupo)||' '||min(parcela)||' '||count(criado_por) from lancamentos where descricao='Tênis'"), '2 10000 1 1 2');
// consultar
await p.locator('.consultar').click(); await p.getByText(/por mês, em \d+ contas? fixas?/).waitFor(); await p.locator('.item', { hasText: 'Aluguel' }).getByText(/Paga|Começa/).first().waitFor(); await foto(p, '61-consulta-fixas');
await bt(p, 'Parcelas').click(); await p.locator('.item', { hasText: 'Bicicleta' }).getByText('0 de 3 pagas · Nubank').waitFor(); await p.locator('.item', { hasText: 'Sofá' }).getByText('2 de 10 pagas').waitFor(); await foto(p, '62-consulta-parcelas'); await p.locator('.item', { hasText: 'Bicicleta' }).click(); assert.equal(await folha(p).locator('.item').count(), 3); await bt(p, 'Fechar').click();
await bt(p, 'Lançamentos').click(); await p.getByLabel('Buscar').fill('feira'); assert.equal(await p.locator('main .item').count(), 1); await p.getByLabel('Buscar').fill(''); await p.getByLabel('Conta ou cartão').selectOption({ label: 'Nubank' }); await p.getByLabel('Fatura').selectOption(''); await p.locator('main .item', { hasText: 'Bicicleta 3/3' }).waitFor(); assert.equal(await p.locator('main .item', { hasText: 'Feira' }).count(), 0); await foto(p, '63-consulta-lancs');
sql("delete from lancamentos where descricao in ('Bicicleta','Tênis')"); await p.reload(); await aba(p, 'Início');
// foto de perfil
await aba(p, 'Início'); await bt(p, 'Sua foto').click(); await folha(p).getByLabel('Arquivo da foto').setInputFiles({ name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nada') }); await folha(p).getByText('Não consegui abrir essa imagem').waitFor();
await folha(p).getByLabel('Arquivo da foto').setInputFiles(new URL('../docs/icones/lobo-512.png', import.meta.url).pathname); await p.locator('header.perfil img').waitFor(); await p.waitForFunction(() => document.querySelector('header.perfil img').naturalWidth === 320); await foto(p, '26-foto');
assert.equal(sql("select count(*)||' '||(max(length(imagem)) < 200000) from fotos"), '1 true');
{ const b = (u, c) => sql(`begin; select set_config('request.jwt.claims', json_build_object('sub', (select user_id from public.membros where nome='${u}'), 'role','authenticated')::text, true); set local role authenticated; ${c}; rollback`); assert.match(b('Bia', "select 'viu '||count(*) from fotos"), /viu 1/); assert.doesNotMatch(b('Bia', "with x as (delete from fotos returning 1) select 'apagou '||count(*) from x"), /apagou 1/); }
// débito automático e direto no cartão
await aba(p, 'Início'); await bt(p, 'Conta fixa').click(); await folha(p).getByLabel('Nome').fill('Seguro'); await folha(p).getByLabel('Como é paga').selectOption('debito'); await folha(p).getByLabel('Valor', { exact: true }).fill('149,73'); await folha(p).getByLabel('Dia do débito').fill(String(new Date().getDate())); await folha(p).locator('button[type=submit]').click(); await folha(p).getByText('Escolha a conta do débito.').waitFor();
await folha(p).getByLabel('Sai de qual conta').selectOption({ label: 'Itaú Ana' }); await folha(p).getByLabel('Categoria').selectOption({ label: 'Transporte' }); await foto(p, '23-debito'); await salvar(p);
await bt(p, 'Conta fixa').click(); await folha(p).getByLabel('Nome').fill('Musica'); await folha(p).getByLabel('Como é paga').selectOption('cartao'); assert.equal(await folha(p).getByLabel('Em qual cartão').locator('option:checked').innerText(), 'Nubank'); assert.equal(await folha(p).getByLabel('Quem recebe os avisos').isVisible(), false);
await folha(p).getByLabel('Valor', { exact: true }).fill('40,90'); await folha(p).getByLabel('Dia da cobrança').fill('28'); await folha(p).getByLabel('Categoria').selectOption({ label: 'Lazer' }); await foto(p, '24-cartao'); await salvar(p);
await aba(p, 'A vencer'); await p.locator('.item', { hasText: 'Débito automático em Itaú Ana' }).first().getByText('Automático', { exact: true }).waitFor(); await p.locator('.item', { hasText: 'Entra na fatura Nubank' }).first().waitFor(); await foto(p, '25-vencer');
sql("select privado.lancar_sozinhas((now() at time zone 'America/Sao_Paulo')::date)"); if (sql("select (now() at time zone 'America/Sao_Paulo')::date = current_date") === 't') { await p.reload(); await p.locator('.item', { hasText: 'Seguro' }).getByText('Automático').first().waitFor(); }
await p.locator('#abertura').waitFor({ state: 'detached' }); assert.ok(await p.getByRole('img', { name: 'Charlie Contas' }).isVisible()); await aba(p, 'Início'); await foto(p, '41-marca'); await p.evaluate(() => scrollTo(0, 400)); await foto(p, '42-marca-rolada');
// painel com dados: meta, comparação com o mês anterior, conta sem dia, celular e computador
sql("insert into lancamentos(tipo,valor,descricao,data,conta_id,categoria_id,criado_por) select 'gasto', 25000, 'Mercado antigo', (date_trunc('month', current_date) - interval '1 month')::date, c.id, k.id, (select user_id from membros where nome='Ana') from contas c, categorias k where c.nome='Itaú Ana' and k.nome='Mercado'");
await p.reload(); await aba(p, 'Painel'); await p.getByText(/que em (janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)/).first().waitFor();
await p.screenshot({ path: `${fotos}/31-painel.png`, fullPage: true }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390);
await bt(p, 'Cadastrar entrada').click(); await folha(p).getByLabel('Nome').fill('Salário Ana'); await folha(p).getByLabel('Valor').fill('5000'); await folha(p).getByLabel('Primeiro mês').fill(esteMes); await folha(p).getByLabel('Categoria').selectOption({ label: 'Salário e pró-labore' }); await salvar(p);
const eqTxt = async () => (await p.getByRole('region', { name: 'Equilíbrio do mês' }).locator('.conta-mes .total').innerText()).replace(/\s+/g, ' '), eqAntes = await eqTxt();
await p.screenshot({ path: `${fotos}/35-equilibrio-previsto.png`, fullPage: true });
// lançar a entrada por escrito reconhece a prevista: o equilíbrio não muda
await aba(p, 'Lançar'); await folha(p).getByLabel('O que você gastou?').fill('recebi 5000 salário itaú'); await folha(p).getByRole('button', { name: 'Lançar', exact: true }).click(); assert.match(await folha(p).getByLabel('É uma entrada prevista?').locator('option:checked').innerText(), /^Salário Ana/); await foto(p, '36-recebe'); await salvar(p); assert.equal(await eqTxt(), eqAntes); await p.getByText('Recebida', { exact: true }).waitFor();
// pró-labore previsto: entra na Casa e sai da Loja
await p.getByRole('region', { name: 'Entradas previstas' }).getByRole('button', { name: 'Adicionar' }).click(); await folha(p).getByLabel('Nome').fill('Pró-labore'); await folha(p).getByLabel('Valor').fill('800'); await folha(p).getByLabel('De onde vem').selectOption({ label: 'Do caixa Loja' }); await foto(p, '37-entrada'); await salvar(p); const comPro = await eqTxt(); assert.notEqual(comPro, eqAntes);
await bt(p, 'Recebi').click(); assert.equal(await folha(p).getByLabel('Sai de').locator('option:checked').innerText(), 'C6 Loja (Loja)'); await folha(p).getByLabel('Vai para').selectOption({ label: 'Itaú Ana' }); await salvar(p); assert.equal(await eqTxt(), comPro); assert.equal(sql("select count(*) from lancamentos where entrada_id is not null and natureza='pro_labore'"), '1');
await p.getByRole('region', { name: 'Equilíbrio dos próximos meses' }).locator('.item').first().click(); await folha(p).getByText('Entradas previstas').waitFor(); await foto(p, '32-comprometido'); await bt(p, 'Fechar').click(); await p.screenshot({ path: `${fotos}/31-painel.png`, fullPage: true }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 390);
for (const larg of [768, 1024, 1280, 1728]) { await p.setViewportSize({ width: larg, height: 900 }); for (const t of ['Início', 'Painel', 'Metas', 'A vencer', 'Mês', 'Ajustes', 'Consultar']) { if (t === 'Mês') { await aba(p, 'Painel'); await bt(p, 'Ver o mês').click(); } else if (t === 'Ajustes') { await aba(p, 'Início'); await bt(p, 'Ajustes').click(); } else if (t === 'Consultar') { await aba(p, 'Início'); await p.locator('.consultar').click(); } else await aba(p, t); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${t} em ${larg}`); if (larg !== 1024) await p.screenshot({ path: `${fotos}/pc-${larg}-${t}.png` }); } } await aba(p, 'Painel');
await p.setViewportSize({ width: 1280, height: 900 }); await p.screenshot({ path: `${fotos}/33-painel-mac.png`, fullPage: true }); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 1280);
await p.locator('main .fichas').getByRole('button', { name: 'Loja' }).click(); assert.ok(await p.getByText('C6 Loja').count()); assert.equal(await p.locator('main').getByText('Itaú Ana').count(), 0); await p.screenshot({ path: `${fotos}/34-painel-loja.png`, fullPage: true });
await p.locator('main .fichas').getByRole('button', { name: 'Casa' }).click(); await p.setViewportSize({ width: 390, height: 844 });
// iPhone: nada passa da largura, campos não se sobrepõem e nenhum tem letra menor que 16 px (o Safari daria zoom).
// O campo de data do iPhone nasce mais largo que o pedido; o :where imita isso com a menor prioridade.
await p.addStyleTag({ content: ':where(input[type=date], input[type=month]) { min-width: 230px; }' });
const medir = (raiz) => p.evaluate((raiz) => {
  const el = document.querySelector(raiz), larg = document.documentElement.clientWidth, ruins = [], vis = (e) => e.checkVisibility() && e.getBoundingClientRect().width > 0;
  if ((raiz === '#folha' && el.scrollWidth > el.clientWidth + 1) || document.documentElement.scrollWidth > larg) ruins.push(`rola ${el.scrollWidth}/${el.clientWidth} pág ${document.documentElement.scrollWidth}/${larg}`);
  const campos = [...el.querySelectorAll('input:not([type=checkbox]):not([type=file]), select')].filter(vis), cx = campos.map((c) => c.getBoundingClientRect()), nome = (c) => (c.closest('label')?.innerText || c.placeholder || c.type).split('\n')[0];
  campos.forEach((c, i) => { if (parseFloat(getComputedStyle(c).fontSize) < 16) ruins.push('letra ' + nome(c)); if (cx[i].left < 0 || cx[i].right > larg) ruins.push('fora ' + nome(c));
    for (let j = i + 1; j < campos.length; j++) if (cx[i].left < cx[j].right - 1 && cx[j].left < cx[i].right - 1 && cx[i].top < cx[j].bottom - 1 && cx[j].top < cx[i].bottom - 1) ruins.push(`${nome(c)} sobre ${nome(campos[j])}`); });
  return ruins;
}, raiz);
const achados = [];
for (const larg of [320, 375, 390, 430]) {
  await p.setViewportSize({ width: larg, height: 800 }); const ver = async (n, raiz = 'main') => { for (const x of await medir(raiz)) achados.push(`${larg} ${n}: ${x}`); };
  const folhas = { 'Início': [['Conta fixa', ['O valor é', 'varia'], ['Tipo', 'ate'], ['Tipo', 'parcelas']], ['Entrada fixa', ['Repete', 'ate']], ['Entrada'], ['Transferir'], ['Pagar fatura'], ['Nova meta'], ['Nova conta', ['Tipo', 'cartao']]] };
  for (const t of ['Início', 'Painel', 'Metas', 'A vencer', 'Mês', 'Ajustes', 'Consultar']) {
    if (t === 'Mês') { await aba(p, 'Painel'); await bt(p, 'Ver o mês').click(); } else if (t === 'Ajustes') { await aba(p, 'Início'); await bt(p, 'Ajustes').click(); } else if (t === 'Consultar') { await aba(p, 'Início'); await p.locator('.consultar').click(); } else await aba(p, t);
    await ver(t);
    if (t === 'Início') { await p.locator('.consultar').click(); for (const g of ['Parcelas', 'Lançamentos', 'Contas fixas']) { await bt(p, g).click(); await ver('consultar ' + g); } await aba(p, 'Início'); }
    for (const [b, ...trocas] of folhas[t] || []) { await p.locator('.atalhos').getByRole('button', { name: b, exact: true }).click(); await ver(b, '#folha'); for (const [c, v] of trocas) { await folha(p).getByLabel(c).first().selectOption(v); await ver(`${b}, ${v}`, '#folha'); } if (b === 'Conta fixa') await foto(p, `50-fixa-${larg}`); if (b === 'Nova meta') await foto(p, `51-meta-${larg}`); await bt(p, 'Fechar').click(); }
    if (t === 'Ajustes') for (const n of ['Itaú Ana', 'Nubank', 'Mercado', 'Loja']) { await p.locator('.item', { hasText: n }).first().click(); await ver('editar ' + n, '#folha'); await bt(p, 'Fechar').click(); }
  }
}
assert.deepEqual(achados, []); await p.setViewportSize({ width: 390, height: 844 });
// teclado aberto (imitado): a folha cabe na parte visível e o campo ativo aparece
await aba(p, 'Início'); await p.locator('.atalhos').getByRole('button', { name: 'Conta fixa', exact: true }).click(); await folha(p).getByLabel('Primeiro mês').focus();
const teclado = (alt) => p.evaluate((alt) => { Object.defineProperty(visualViewport, 'height', { value: alt, configurable: true }); visualViewport.dispatchEvent(new Event('resize')); }, alt);
await teclado(480); const [fo, ca] = await Promise.all([folha(p).boundingBox(), folha(p).getByLabel('Primeiro mês').boundingBox()]); assert.ok(fo.y >= 0 && fo.y + fo.height <= 481 && ca.y > 0 && ca.y + ca.height <= 480, JSON.stringify([fo, ca])); await foto(p, '52-teclado');
await teclado(844); assert.equal(await p.evaluate(() => document.documentElement.classList.contains('teclado')), false); await bt(p, 'Fechar').click();
// estranho logado e anônimo não veem nem gravam nada
const api = (cam, tok, op = {}) => fetch('http://127.0.0.1:3055/' + cam, { ...op, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) } });
const est = jwt(sql("select id from auth.users where email='estranho@x.com'")), eu = jwt(sql("select user_id from membros where nome='Ana'"));
for (const t of ['lancamentos', 'contas', 'caixas', 'categorias', 'metas', 'contas_fixas', 'membros', 'valores_mes', 'lancadas_sozinhas', 'fotos', 'entradas_previstas']) { assert.deepEqual(await (await api(t, est)).json(), [], t); assert.ok((await api(t)).status >= 400, t); }
for (const t of ['aparelhos', 'avisos_enviados', 'config_push?select=privada', 'config_push?select=segredo']) assert.ok((await api(t, eu)).status >= 400, t);
assert.deepEqual(await (await api('rpc/pendencias', est, { method: 'POST', body: '{"hoje":"2027-01-01"}' })).json(), []); assert.ok((await api('rpc/registrar_aparelho', est, { method: 'POST', body: '{"p_endpoint":"https://x","p_p256dh":"a","p_auth":"b"}' })).status >= 400);
assert.ok((await api('convites', est)).status >= 400); assert.ok((await api('convites', eu)).status >= 400);
assert.ok((await api('caixas', est, { method: 'POST', body: '{"nome":"x","tipo":"empresa"}' })).status >= 400);
assert.ok((await api('membros', eu, { method: 'POST', body: '{"nome":"x"}' })).status >= 400);
assert.ok((await api('rpc/criar_convite', est, { method: 'POST', body: '{}' })).status >= 400); assert.ok((await api('rpc/criar_convite', null, { method: 'POST', body: '{}' })).status >= 400);
const e = await abrirApp(); await e.getByLabel('E-mail').fill('estranho@x.com'); await e.getByLabel('Senha').fill('12345678'); await bt(e, 'Entrar').click(); await e.getByText('não tem acesso').waitFor();
for (const pg of [p, c]) { const larg = await pg.evaluate(() => document.documentElement.scrollWidth); assert.ok(larg <= 390, 'rolagem lateral ' + larg); }
await nav.close(); srv.close(); assert.deepEqual(falhas, []); console.log('TUDO CERTO');
