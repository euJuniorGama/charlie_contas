// Testa a função "avisos" de verdade (Deno) contra o banco local e um serviço de push falso, que decifra o que recebe.
// Dependências fora do repositório: DEPS aponta para uma pasta com node_modules contendo deno e web-push.
import { createRequire } from 'node:module'; import https from 'node:https'; import http from 'node:http'; import fs from 'node:fs'; import crypto from 'node:crypto'; import { execFileSync, spawn } from 'node:child_process'; import assert from 'node:assert/strict';
const DEPS = process.env.DEPS, req = createRequire(DEPS + '/node_modules/'), ece = req('http_ece'), SEG = 'segredo-de-teste-com-mais-de-32-caracteres';
const sql = (s) => execFileSync('psql', ['-h', '/tmp/pg', '-p', '5544', '-U', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', s], { stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (o) => { const c = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ exp: Math.floor(Date.now() / 1000) + 3600, ...o }); return c + '.' + crypto.createHmac('sha256', SEG).update(c).digest('base64url'); };

// ---- regra das pendências, com datas fixas
const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b';
sql(`set client_min_messages=error; truncate auth.users cascade; delete from avisos_enviados; delete from lancamentos; delete from contas_fixas; update config_push set publica=null, privada=null;
insert into auth.users(id,email) values('${A}','a@x.com'),('${B}','b@x.com'); insert into membros values('${A}','Ana'),('${B}','Bia');`);
const fixa = (nome, o) => { const c = { caixa_id: "(select id from caixas where tipo='casa')", nome: `'${nome}'`, ...o }; sql(`insert into contas_fixas(${Object.keys(c)}) values(${Object.values(c)})`); };
fixa('Luz', { valor_variavel: true, lembrete_dia: 30, dia: 10, inicio: "'2027-01-01'" });
fixa('Agua', { valor_variavel: true, lembrete_dia: 5, dia: 20, inicio: "'2027-01-01'", avisar_user: `'${A}'` });
fixa('Aluguel', { valor: 150000, dia: 31, inicio: "'2027-02-01'", avisar_user: `'${B}'` });
fixa('Sofa', { valor: 25000, dia: 1, inicio: "'2027-01-01'", fim: "'2027-03-01'", parcela_inicial: 8, avisar_user: `'${B}'` });
fixa('SemDia', { valor: 100, inicio: "'2026-11-01'" });
const pend = (d) => sql(`select nome||' '||tipo||' '||vencimento||' '||m.nome from (select p.*, p.user_id u from pendencias('${d}') p) p join (select user_id u, nome from membros) m using(u) where vencimento >= '${d}' order by 1`.replace("select nome||", "select p.nome||")).split('\n').filter(Boolean);
assert.deepEqual(pend('2026-12-29'), []);                                             // antes do lembrete; conta sem dia nunca avisa
assert.equal(sql("select count(*) from pendencias('2027-01-31') where nome='SemDia'"), '0');
assert.deepEqual(pend('2026-12-30'), ['Luz valor 2027-01-10 Ana', 'Luz valor 2027-01-10 Bia', 'Sofa 8/10 vence 2027-01-01 Bia']); // dia 30 pede a luz do mês seguinte
assert.ok(pend('2027-01-05').includes('Agua valor 2027-01-20 Ana') && !pend('2027-01-05').some((x) => /Agua.*Bia/.test(x)));
assert.ok(!pend('2027-01-07').some((x) => /Luz vence/.test(x)) && pend('2027-01-08').some((x) => /Luz vence/.test(x)));            // 2 dias antes
assert.ok(!pend('2027-02-25').some((x) => /Aluguel/.test(x)) && pend('2027-02-26').includes('Aluguel vence 2027-02-28 Bia'));       // dia 31 em fevereiro
assert.ok(pend('2027-02-28').includes('Luz valor 2027-03-10 Ana'));                   // dia 30 em fevereiro cai no 28
assert.ok(pend('2027-02-27').includes('Sofa 10/10 vence 2027-03-01 Bia') && !pend('2027-03-31').some((x) => /Sofa/.test(x)));      // acaba na última parcela
sql("insert into valores_mes select id,'2027-01-01',9900 from contas_fixas where nome='Luz'"); assert.ok(!pend('2026-12-30').some((x) => /Luz/.test(x)));

// ---- débito automático e cartão
sql(`delete from contas_fixas; delete from contas; insert into contas(id,caixa_id,nome,tipo,dia_fechamento,dia_vencimento) select ('00000000-0000-0000-0000-0000000000'||x.s)::uuid, k.id, x.n, x.t, x.f, x.v from caixas k, (values ('c1','Banco','conta',null,null),('c2','Cartao','cartao',3,10)) x(s,n,t,f,v) where k.tipo='casa'`);
const CT = "'00000000-0000-0000-0000-0000000000c1'", CC = "'00000000-0000-0000-0000-0000000000c2'", cat = "(select id from categorias where nome='Moradia')", lancar = (d) => sql(`select privado.lancar_sozinhas('${d}')`);
fixa('Deb', { valor: 5000, dia: 15, inicio: "'2027-01-01'", pagamento: "'debito'", conta_id: CT, categoria_id: cat });
fixa('Car', { valor: 4090, dia: 5, inicio: "'2027-01-01'", pagamento: "'cartao'", conta_id: CC, categoria_id: cat });
fixa('DebVar', { valor_variavel: true, lembrete_dia: 1, dia: 20, inicio: "'2027-01-01'", pagamento: "'debito'", conta_id: CT, categoria_id: cat, avisar_user: `'${A}'` });
sql("update contas_fixas set automatico_desde='2027-01-02'"); assert.notEqual(sql("select min(automatico_desde) from contas_fixas"), '2027-01-02'); // o app não deixa mudar essa data
sql("alter table contas_fixas disable trigger validar_conta_fixa; update contas_fixas set automatico_desde='2027-01-02'; alter table contas_fixas enable trigger validar_conta_fixa");
assert.throws(() => fixa('Ruim', { valor: 1, dia: 1, inicio: "'2027-01-01'", pagamento: "'cartao'", conta_id: CT, categoria_id: cat }));
assert.equal(lancar('2027-01-04'), '0'); assert.equal(lancar('2027-01-05'), '1'); assert.equal(lancar('2027-01-05'), '0');
assert.equal(sql("select descricao||' '||forma||' '||data||' '||fatura||' '||(criado_por is null) from lancamentos"), 'Car credito 2027-01-05 2027-02-01 true');
assert.deepEqual(pend('2027-01-12').filter((x) => !/DebVar/.test(x)), []); assert.deepEqual(pend('2027-01-13').filter((x) => /Deb d/.test(x)), ['Deb debito 2027-01-15 Ana', 'Deb debito 2027-01-15 Bia']);
assert.equal(lancar('2027-01-20'), '1'); assert.ok(pend('2027-01-20').includes('DebVar valor 2027-01-20 Ana')); // variável espera o valor
sql("insert into valores_mes select id,'2027-01-01',7700 from contas_fixas where nome='DebVar'"); assert.equal(lancar('2027-01-21'), '1'); assert.equal(sql("select valor||' '||data from lancamentos where descricao='DebVar'"), '7700 2027-01-20');
sql("delete from lancamentos where descricao='Deb'"); assert.equal(lancar('2027-01-22'), '0');                 // apagado não volta
assert.ok(!pend('2027-02-07').some((x) => /Fatura/.test(x))); assert.ok(pend('2027-02-08').includes('Fatura Cartao fatura 2027-02-10 Ana')); // só a fatura avisa
sql(`insert into lancamentos(tipo,valor,data,conta_id,conta_destino_id,fatura) values('pagamento_fatura',4090,'2027-02-08',${CT},${CC},'2027-02-01')`); assert.ok(!pend('2027-02-08').some((x) => /Fatura/.test(x)));
for (const [d, fe, ve] of [['2026-12-02', 3, 10], ['2026-12-03', 3, 10], ['2026-12-27', 28, 5], ['2026-12-28', 28, 5], ['2027-02-28', 31, 7], ['2027-01-30', 31, 31]]) assert.equal(sql(`select privado.fatura_de('${d}',${fe},${ve})`), (await import('../docs/financas.js')).faturaDe(d, { dia_fechamento: fe, dia_vencimento: ve }), d);
sql('delete from lancamentos');

// ---- envio
sql('delete from contas_fixas');
const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }), em2 = new Date(Date.parse(hoje) + 2 * 864e5).toISOString().slice(0, 10);
fixa('Internet', { valor: 12990, dia: +em2.slice(8), inicio: `'${em2.slice(0, 7)}-01'` }); fixa('Deb', { valor: 5000, dia: +em2.slice(8), inicio: `'${em2.slice(0, 7)}-01'`, avisar_user: `'${A}'`, pagamento: "'debito'", conta_id: CT, categoria_id: cat }); fixa('Gas', { valor: 100, dia: +em2.slice(8), inicio: `'${em2.slice(0, 7)}-01'`, avisar_user: `'${B}'` });
const ap = {}; for (const n of ['ana', 'bia', 'morto']) { const e = crypto.createECDH('prime256v1'); e.generateKeys(); ap[n] = { e, auth: crypto.randomBytes(16) }; }
const reg = (n, u) => sql(`insert into aparelhos(endpoint,user_id,p256dh,auth) values('https://localhost:8443/${n}','${u}','${ap[n].e.getPublicKey('base64url')}','${ap[n].auth.toString('base64url')}')`);
reg('ana', A); reg('bia', B); reg('morto', A);
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', '/tmp/k.pem', '-out', '/tmp/c.pem', '-days', '2', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost'], { stdio: 'ignore' });
const recebidos = []; let fora = true;
const push = https.createServer({ key: fs.readFileSync('/tmp/k.pem'), cert: fs.readFileSync('/tmp/c.pem') }, (q, r) => { const p = []; q.on('data', (d) => p.push(d)).on('end', () => {
  const n = q.url.slice(1); if (n === 'morto') return r.writeHead(410).end(); if (fora) return r.writeHead(503).end();
  assert.match(q.headers.authorization, /^vapid t=ey.*k=/); recebidos.push([n, JSON.parse(ece.decrypt(Buffer.concat(p), { version: 'aes128gcm', privateKey: ap[n].e, authSecret: ap[n].auth }))]); r.writeHead(201).end(); }); }).listen(8443);
const api = http.createServer(async (q, r) => { const p = []; for await (const d of q) p.push(d);
  if (q.url.startsWith('/auth/v1/user')) { try { const c = JSON.parse(Buffer.from(q.headers.authorization.split('.')[1], 'base64url')); if (!c.sub) throw 0; return r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: c.sub, aud: 'authenticated' })); } catch { return r.writeHead(401, { 'content-type': 'application/json' }).end('{"msg":"x"}'); } }
  const h = { ...q.headers }; delete h.host; delete h['content-length']; delete h.connection; const x = await fetch('http://127.0.0.1:3055' + q.url.slice(8), { method: q.method, headers: h, body: p.length ? Buffer.concat(p) : undefined }); r.writeHead(x.status, { 'content-type': x.headers.get('content-type') || 'application/json' }).end(await x.text()); }).listen(3056);
const d = spawn(DEPS + '/node_modules/.bin/deno', ['run', '-A', '--no-config', '--unsafely-ignore-certificate-errors=localhost', new URL('../supabase/functions/avisos/index.ts', import.meta.url).pathname], { env: { ...process.env, NO_PROXY: 'localhost,127.0.0.1', SUPABASE_URL: 'http://localhost:3056', SUPABASE_SERVICE_ROLE_KEY: jwt({ role: 'service_role' }) }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let log = ''; d.stdout.on('data', (x) => { log += x; }); d.stderr.on('data', (x) => { log += x; });
try {
  for (let i = 0; i < 80 && !/Listening/.test(log); i++) await new Promise((r) => setTimeout(r, 500));
  const segredo = sql('select segredo from config_push'), chamar = async (headers, body = {}) => { const r = await fetch('http://localhost:8000/', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  assert.equal((await chamar({}))[0], 401); assert.equal((await chamar({ 'x-segredo': 'errado' }))[0], 401); assert.equal((await chamar({ authorization: 'Bearer ' + jwt({ role: 'anon' }) }))[0], 401);
  assert.deepEqual(await chamar({ 'x-segredo': segredo }), [200, { enviados: 0 }]); assert.equal(sql('select count(*) from avisos_enviados'), '0'); // serviço fora do ar: nada fica marcado como enviado
  assert.equal(sql("select count(*) from aparelhos where endpoint like '%morto'"), '0'); fora = false;
  assert.deepEqual(await chamar({ 'x-segredo': segredo }), [200, { enviados: 4 }]); assert.deepEqual(await chamar({ 'x-segredo': segredo }), [200, { enviados: 0 }]);
  assert.deepEqual(recebidos.map(([n, m]) => `${n} ${m.titulo} ${m.numero}`).sort(), ['ana Deb debita em 2 dias 1', 'ana Internet vence em 2 dias 1', 'bia Gas vence em 2 dias 2', 'bia Internet vence em 2 dias 2']); assert.match(recebidos.find(([, m]) => /Internet/.test(m.titulo))[1].corpo, /^R\$ 129,90, vencimento/);
  assert.match(recebidos.find(([, m]) => /Deb/.test(m.titulo))[1].corpo, /^Deixe R\$ 50,00 em Banco\. Débito automático dia/);
  recebidos.length = 0; assert.deepEqual(await chamar({ authorization: 'Bearer ' + jwt({ sub: A, role: 'authenticated' }) }, { acao: 'teste' }), [200, { aparelhos: 1 }]); assert.equal(recebidos[0][0], 'ana');
  console.log('AVISOS CERTOS');
} catch (e) { console.log(e, log); process.exitCode = 1; } finally { process.kill(-d.pid); push.close(); api.close(); setTimeout(() => process.exit(), 300); }
