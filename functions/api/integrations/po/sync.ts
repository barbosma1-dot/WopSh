import { checkManager, jsonResponse, type Env } from "../../admin/_shared";
import { poSync, type PoSyncEnv } from "../_posync";

// POST /api/integrations/po/sync[?force=1|?full=1|?dry=1]  (fonte po|wop vem de PA_SYNC_SOURCE; dry=1 só admin e sempre simula o Wop)
// Qualquer usuário logado pode disparar a sincronização normal (limitada a 1 por minuto no banco).
// force/full só para admin do PA. Não há CORS aberto além do padrão do PA; exige Bearer do Supabase.
export const onRequestPost = async (context: { request: Request; env: Env & PoSyncEnv }) => {
  const { request, env } = context;
  const auth = await checkManager(request, env);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);
  const q = new URL(request.url).searchParams;
  const out = await poSync(
    { userId: auth.user.id, admin: auth.adminSupabase },
    env,
    { force: q.get("force") === "1", full: q.get("full") === "1", dry: q.get("dry") === "1" }
  );
  return jsonResponse(out.body, out.status);
};
