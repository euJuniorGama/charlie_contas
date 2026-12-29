// Envia os avisos no celular. Dois jeitos de chamar:
// - o agendador do banco, com o segredo guardado em config_push: envia o que está pendente hoje;
// - alguém logado, com {"acao":"teste"}: envia um aviso de teste só para os aparelhos dessa pessoa.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function igual(a: string, b: string) {
  const h = async (t: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
  const [x, y] = await Promise.all([h(a), h(b)]);
  return x.reduce((s, v, i) => s | (v ^ y[i]), 0) === 0;
}
async function ler<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as T;
}
async function config() {
  const c = await ler(db.from("config_push").select("publica, privada, segredo").eq("id", 1).single());
  if (c.publica) return c;
  const k = webpush.generateVAPIDKeys();
  await ler(db.from("config_push").update({ publica: k.publicKey, privada: k.privateKey }).eq("id", 1).is("publica", null).select("id"));
  return await ler(db.from("config_push").select("publica, privada, segredo").eq("id", 1).single());
}

type Aparelho = { endpoint: string; user_id: string; p256dh: string; auth: string };
type Pendencia = { user_id: string; item_id: string; competencia: string; tipo: string; nome: string; valor: number | null; vencimento: string; conta: string | null };

async function enviar(a: Aparelho, chaves: { publica: string; privada: string }, aviso: unknown) {
  try {
    const r = webpush.generateRequestDetails({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, JSON.stringify(aviso), {
      vapidDetails: { subject: "https://charlie-contas.gamajunior.com", publicKey: chaves.publica, privateKey: chaves.privada },
      TTL: 43200, urgency: "high",
    });
    const resp = await fetch(r.endpoint, { method: "POST", headers: r.headers as Record<string, string>, body: new Uint8Array(r.body), signal: AbortSignal.timeout(10000) });
    await resp.body?.cancel();
    // Aparelho que desinstalou o app ou bloqueou avisos.
    if (resp.status === 404 || resp.status === 410) await db.from("aparelhos").delete().eq("endpoint", a.endpoint);
    if (!resp.ok) console.error("push recusado", new URL(a.endpoint).host, resp.status);
    return resp.ok;
  } catch (e) {
    console.error("push falhou", String(e));
    return false;
  }
}

const reais = (c: number) => "R$ " + (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 });
const dia = (d: string) => d.slice(8) + "/" + d.slice(5, 7);
// Débito automático só avisa: não conta como pendência no ícone.
const contar = (l: Pendencia[]) => new Set(l.filter((p) => p.tipo !== "debito").map((p) => p.item_id + p.competencia)).size;
function texto(p: Pendencia, hoje: string) {
  if (p.tipo === "valor") return { titulo: `Qual o valor de ${p.nome}?`, corpo: `Vence dia ${dia(p.vencimento)}. Toque para informar o valor do mês.` };
  const faltam = Math.round((Date.parse(p.vencimento) - Date.parse(hoje)) / 86400000);
  const quando = faltam === 0 ? "hoje" : faltam === 1 ? "amanhã" : `em ${faltam} dias`;
  if (p.tipo === "debito") return { titulo: `${p.nome} debita ${quando}`, corpo: (p.valor ? `Deixe ${reais(p.valor)}` : "Informe o valor e deixe saldo") + ` em ${p.conta}. Débito automático dia ${dia(p.vencimento)}.` };
  return {
    titulo: `${p.nome} vence ${quando}`,
    corpo: (p.valor ? reais(p.valor) : "Valor ainda não informado") + `, vencimento ${dia(p.vencimento)}.`,
  };
}

async function enviarPendentes(chaves: { publica: string; privada: string }) {
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const [todas, aparelhos] = await Promise.all([
    ler<Pendencia[]>(db.rpc("pendencias", { hoje })), ler<Aparelho[]>(db.from("aparelhos").select("endpoint, user_id, p256dh, auth")),
  ]);
  let enviados = 0;
  for (const p of todas) {
    const meus = aparelhos.filter((a) => a.user_id === p.user_id);
    if (!meus.length || p.vencimento < hoje) continue;
    const chave = { item_id: p.item_id, competencia: p.competencia, tipo: p.tipo, user_id: p.user_id };
    // Reserva antes de enviar, para duas execuções nunca mandarem o mesmo aviso.
    const novo = await ler<unknown[]>(db.from("avisos_enviados").upsert(chave, { onConflict: "item_id,competencia,tipo,user_id", ignoreDuplicates: true }).select("tipo"));
    if (!novo.length) continue;
    const aviso = { ...texto(p, hoje), numero: contar(todas.filter((x) => x.user_id === p.user_id)), marca: p.item_id + p.competencia + p.tipo };
    const ok = await Promise.all(meus.map((a) => enviar(a, chaves, aviso)));
    if (ok.some(Boolean)) enviados++;
    else await db.from("avisos_enviados").delete().match(chave); // tenta de novo na próxima hora
  }
  return enviados;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return responder({ erro: "Método inválido" }, 405);
  try {
    const c = await config();
    const segredo = req.headers.get("x-segredo");
    if (segredo) {
      if (!(await igual(segredo, c.segredo))) return responder({ erro: "Sem acesso" }, 401);
      return responder({ enviados: await enviarPendentes(c) });
    }
    const { data } = await db.auth.getUser((req.headers.get("authorization") ?? "").replace(/^Bearer /i, ""));
    if (!data?.user) return responder({ erro: "Sem acesso" }, 401);
    const meus = await ler<Aparelho[]>(db.from("aparelhos").select("endpoint, user_id, p256dh, auth").eq("user_id", data.user.id));
    const ok = await Promise.all(meus.map((a) => enviar(a, c, { titulo: "Avisos ligados", corpo: "É assim que as contas vão te chamar.", marca: "teste" })));
    return responder({ aparelhos: ok.filter(Boolean).length });
  } catch (e) {
    console.error(e);
    return responder({ erro: "Não consegui enviar os avisos agora." }, 500);
  }
});
