// Botão "Atualizar agora" do app: dispara a coleta no GitHub Actions. Não usa IA.
// Segredos (Supabase > Edge Functions > Secrets): GITHUB_TOKEN, GITHUB_REPO (ex.: "usuaria/situa-fn-sus")
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const resp = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  // Só quem tem perfil no SITUA pode pedir
  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: perfil } = await supa.rpc("papel_atual");
  if (!perfil) return resp(403, { erro: "Sem acesso ao SITUA." });

  // Limite: no máximo um pedido a cada 10 minutos
  const { data: ultimos } = await supa.from("pedidos_coleta").select("solicitado_em")
    .gte("solicitado_em", new Date(Date.now() - 10 * 60 * 1000).toISOString()).limit(1);
  if (ultimos && ultimos.length) return resp(429, { erro: "Já existe uma atualização recente. Tente em alguns minutos." });

  const r = await fetch(
    `https://api.github.com/repos/${Deno.env.get("GITHUB_REPO")}/actions/workflows/coleta-horaria.yml/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${Deno.env.get("GITHUB_TOKEN")}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "situa-fn-sus",
      },
      body: JSON.stringify({ ref: "main", inputs: { origem: "manual" } }),
    },
  );
  if (!r.ok) return resp(502, { erro: `GitHub respondeu ${r.status}` });
  await supa.from("pedidos_coleta").insert({});
  return resp(200, { ok: true, mensagem: "Coleta iniciada. Os dados aparecem em 1 a 3 minutos." });
});
