// Cria o acesso (ou troca a senha) de quem tem um código de uso único.
// Roda sem JWT porque a pessoa ainda não tem login: o código é a autenticação.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function hash(texto: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return responder({ erro: "Método inválido" }, 405);

  let corpo: Record<string, unknown>;
  try { corpo = await req.json(); } catch { return responder({ erro: "Pedido inválido" }, 400); }
  const codigo = String(corpo?.codigo ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const nome = String(corpo?.nome ?? "").trim().slice(0, 40);
  const email = String(corpo?.email ?? "").trim().toLowerCase();
  const senha = String(corpo?.senha ?? "");
  if (senha.length < 8) return responder({ erro: "A senha precisa ter pelo menos 8 caracteres." }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const codigo_hash = await hash(codigo);

  // O update marca o código como usado de forma atômica: duas tentativas simultâneas não passam.
  const { data: convite, error } = await db.from("convites")
    .update({ usado_em: new Date().toISOString() })
    .eq("codigo_hash", codigo_hash).is("usado_em", null).gt("expira_em", new Date().toISOString())
    .select("user_id").maybeSingle();
  if (error) return responder({ erro: "Não consegui validar o código. Tente de novo." }, 500);
  if (!convite) return responder({ erro: "Código inválido, vencido ou já usado." }, 403);

  const falhar = async (erro: string, status = 400) => {
    await db.from("convites").update({ usado_em: null }).eq("codigo_hash", codigo_hash);
    return responder({ erro }, status);
  };

  if (convite.user_id) {
    const { data, error } = await db.auth.admin.updateUserById(convite.user_id, { password: senha });
    if (error) return falhar("Não consegui trocar a senha. Tente outra senha.");
    return responder({ email: data.user.email });
  }

  if (!nome) return falhar("Informe seu nome.");
  if (!/^\S+@\S+\.\S+$/.test(email)) return falhar("Informe um e-mail válido.");
  const { data, error: e1 } = await db.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (e1) {
    return falhar(e1.code === "email_exists" ? "Este e-mail já tem cadastro." : "Não consegui criar o acesso. Confira o e-mail e a senha.");
  }
  const { error: e2 } = await db.from("membros").insert({ user_id: data.user.id, nome });
  if (e2) {
    await db.auth.admin.deleteUser(data.user.id);
    return falhar("Não consegui criar o acesso. Tente de novo.", 500);
  }
  return responder({ email });
});
