// Sincronização Benfeitor -> Wop (cópia). O Wop busca grupos e participantes no Benfeitor
// e grava em `groups` e `members`. Edições locais do Wop são preservadas e aparecem como diferença.
// A chave do Benfeitor nunca vai ao navegador. Sem dependências: fetch direto na API REST do Supabase.
import { normalizeName } from "../_pa";
import { benfeitorConfigured, type BenfeitorEnv } from "../_benfeitor";

const ALLOWED_ROLES = ["admin", "regional_coordinator", "coordinator"];
const UFS = new Set("ac al ap am ba ce df es go ma mt ms mg pa pb pr pe pi rj rn rs ro rr sc sp se to".split(" "));

// "Guarulhos-SP", "Missão Guarulhos" e "Guarulhos" -> "guarulhos"
export function syncMissionKey(name: unknown): string {
  const parts = normalizeName(name).replace(/^missao\s+/, "").split(" ");
  if (parts.length > 1 && UFS.has(parts[parts.length - 1])) parts.pop();
  return parts.join(" ");
}

const wopUrl = (env: BenfeitorEnv) => (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const wopAnon = (env: BenfeitorEnv) => env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "";

async function timedFetch(fetchImpl: typeof fetch, url: string, init: RequestInit, ms = 25000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function syncBenfeitor(
  authHeader: string | null,
  env: BenfeitorEnv,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date()
): Promise<{ status: number; body: any }> {
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return { status: 401, body: { error: "Não autenticado." } };
  if (!wopUrl(env) || !wopAnon(env)) {
    return { status: 500, body: { error: "Configuração do Supabase do Wop ausente no servidor." } };
  }

  const wopHeaders = { apikey: wopAnon(env), Authorization: `Bearer ${token}` };
  try {
    // 1) Quem chama (o Supabase do Wop valida o JWT)
    const u = await timedFetch(fetchImpl, `${wopUrl(env)}/auth/v1/user`, { headers: wopHeaders }, 10000);
    if (!u.ok) return { status: 401, body: { error: "Sessão inválida." } };
    const uid = (await u.json())?.id;
    if (!uid) return { status: 401, body: { error: "Sessão inválida." } };

    // 2) Papel
    const p = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(uid)}`, { headers: wopHeaders }, 10000);
    const prof = p.ok ? (await p.json())?.[0] : null;
    if (!prof || !ALLOWED_ROLES.includes(prof.role)) {
      return { status: 403, body: { error: "Sem permissão para sincronizar com o Benfeitor da Paz." } };
    }
    if (!benfeitorConfigured(env)) {
      return { status: 503, body: { error: "Integração com o Benfeitor da Paz não configurada.", configured: false } };
    }

    // 3) Missões do Wop que este usuário enxerga (RLS)
    const mr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/missions?select=id,name`, { headers: wopHeaders }, 10000);
    const wopMissions: { id: string; name: string }[] = mr.ok ? await mr.json() : [];
    const wopByKey = new Map<string, string>();
    for (const m of wopMissions) if (!wopByKey.has(syncMissionKey(m.name))) wopByKey.set(syncMissionKey(m.name), m.id);

    // 4) Benfeitor: RPC protegida por chave própria
    const base = (env.BENFEITOR_SUPABASE_URL as string).replace(/\/+$/, "");
    const r = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_roster`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.BENFEITOR_SUPABASE_ANON_KEY as string,
        Authorization: `Bearer ${env.BENFEITOR_SUPABASE_ANON_KEY}`
      },
      body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY })
    });
    if (!r.ok) {
      const denied = r.status === 400 || r.status === 401 || r.status === 403;
      return { status: 502, body: { error: denied ? "O Benfeitor da Paz recusou a chave de integração." : "O Benfeitor da Paz não respondeu como esperado." } };
    }
    const data = await r.json();
    const bfMissions: any[] = Array.isArray(data?.missions) ? data.missions : Array.isArray(data) ? data : [];

    // 5) Só as missões que existem no Wop e que o usuário enxerga
    const missions: any[] = [];
    const unmatched: string[] = [];
    for (const m of bfMissions) {
      const wopId = wopByKey.get(syncMissionKey(m?.mission_name));
      if (!wopId) {
        unmatched.push(String(m?.mission_name ?? ""));
        continue;
      }
      missions.push({
        wop_mission_id: wopId,
        groups: Array.isArray(m.groups) ? m.groups : [],
        members: Array.isArray(m.members) ? m.members : []
      });
    }
    if (missions.length === 0) {
      return { status: 200, body: { synced: false, message: "Nenhuma missão do Benfeitor corresponde às suas missões no Wop (o vínculo é pelo nome).", unmatched, generated_at: now.toISOString() } };
    }

    // 6) Grava no Wop com o JWT do usuário: o próprio banco confere papel e escopo
    const s = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/rpc/wop_sync_benfeitor`, {
      method: "POST",
      headers: { ...wopHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ p_payload: { missions } })
    });
    if (s.status === 401 || s.status === 403) return { status: 403, body: { error: "Sem permissão para sincronizar esta missão." } };
    if (!s.ok) return { status: 502, body: { error: "O Wop não conseguiu gravar a sincronização." } };
    const summary = await s.json();
    return { status: 200, body: { synced: true, ...summary, missions_synced: missions.length, unmatched, generated_at: now.toISOString() } };
  } catch {
    return { status: 502, body: { error: "Não foi possível concluir a sincronização." } };
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

// Mesma origem do app: sem CORS aberto.
export const onRequestPost = async (context: { request: Request; env: BenfeitorEnv }) => {
  const out = await syncBenfeitor(context.request.headers.get("Authorization"), context.env);
  return json(out.body, out.status);
};

