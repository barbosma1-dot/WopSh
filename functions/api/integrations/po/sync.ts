import { authenticateCaller, poSync, wopServiceDb, type PoSyncEnv } from "../_posync";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

// POST /api/integrations/po/sync[?force=1|?full=1]
// Qualquer usuário logado do Wop pode disparar a sincronização normal (o banco limita a 1 por minuto e uma por vez).
// force/full só para admin do Wop. Mesma origem do app: sem CORS. Exige Bearer do Supabase do Wop.
export const onRequestPost = async (context: { request: Request; env: PoSyncEnv }) => {
  const { request, env } = context;
  const auth = await authenticateCaller(request.headers.get("Authorization"), env);
  if ("error" in auth) return json({ error: auth.error }, auth.status);
  const db = wopServiceDb(env);
  if (!db) return json({ error: "Sincronização indisponível." }, 500);
  const q = new URL(request.url).searchParams;
  const out = await poSync({ userId: auth.userId, db }, env, { force: q.get("force") === "1", full: q.get("full") === "1" });
  return json(out.body, out.status);
};
