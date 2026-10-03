// Integração Wop <- PA (Tarefa 08). Só leitura. A chave do PA nunca vai ao navegador.
// Sem dependências: usa fetch direto na API REST do Supabase (testável com fetch simulado).

export interface PaEnv {
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  PA_SUPABASE_URL?: string;
  PA_SUPABASE_ANON_KEY?: string;
  PA_INTEGRATION_KEY?: string;
}

// Papéis do Wop que podem ver o planejamento do PA.
const ALLOWED_ROLES = ["admin", "regional_coordinator", "coordinator"];

export function normalizeName(s: unknown): string {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function paConfigured(env: PaEnv): boolean {
  return !!(env.PA_SUPABASE_URL?.startsWith("https://") && env.PA_SUPABASE_ANON_KEY && env.PA_INTEGRATION_KEY);
}

const wopUrl = (env: PaEnv) => (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const wopAnon = (env: PaEnv) => env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "";

async function timedFetch(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function paIndicators(
  authHeader: string | null,
  env: PaEnv,
  fetchImpl: typeof fetch = fetch
): Promise<{ status: number; body: any }> {
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return { status: 401, body: { error: "Não autenticado." } };
  if (!wopUrl(env) || !wopAnon(env)) {
    return { status: 500, body: { error: "Configuração do Supabase do Wop ausente no servidor." } };
  }

  const wopHeaders = { apikey: wopAnon(env), Authorization: `Bearer ${token}` };
  try {
    // 1) Quem é o chamador (o próprio Supabase do Wop valida o JWT)
    const u = await timedFetch(fetchImpl, `${wopUrl(env)}/auth/v1/user`, { headers: wopHeaders });
    if (!u.ok) return { status: 401, body: { error: "Sessão inválida." } };
    const uid = (await u.json())?.id;
    if (!uid) return { status: 401, body: { error: "Sessão inválida." } };

    // 2) Papel (RLS do Wop: cada um lê o próprio perfil)
    const p = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(uid)}`, { headers: wopHeaders });
    const prof = p.ok ? (await p.json())?.[0] : null;
    if (!prof || !ALLOWED_ROLES.includes(prof.role)) {
      return { status: 403, body: { error: "Sem permissão para ver o planejamento do PA." } };
    }
    if (!paConfigured(env)) {
      return { status: 503, body: { error: "Integração com o PA não configurada.", configured: false } };
    }

    // 3) Escopo: missões que o RLS do Wop deixa este usuário ver
    const mr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/missions?select=id,name`, { headers: wopHeaders });
    const wopMissions: { id: string; name: string }[] = mr.ok ? await mr.json() : [];
    const wopByName = new Map<string, string>();
    for (const m of wopMissions) wopByName.set(normalizeName(m.name), m.id);
    const isAdmin = prof.role === "admin";

    // 4) PA: RPC protegida por chave própria
    const base = (env.PA_SUPABASE_URL as string).replace(/\/+$/, "");
    const r = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/pa_integration_indicators`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.PA_SUPABASE_ANON_KEY as string,
        Authorization: `Bearer ${env.PA_SUPABASE_ANON_KEY}`
      },
      body: JSON.stringify({ p_key: env.PA_INTEGRATION_KEY })
    });
    if (!r.ok) {
      const denied = r.status === 400 || r.status === 401 || r.status === 403;
      return { status: 502, body: { error: denied ? "O PA recusou a chave de integração." : "O PA não respondeu como esperado." } };
    }
    const data = await r.json();
    const rows: any[] = Array.isArray(data?.missions) ? data.missions : [];
    const missions = rows
      .filter((m) => m && (isAdmin || wopByName.has(normalizeName(m.mission_name))))
      .map((m) => {
        const tasksTotal = Number(m.tasks_total) || 0;
        const tasksDone = Number(m.tasks_done) || 0;
        return {
          mission_name: String(m.mission_name ?? "").trim(),
          wop_mission_id: wopByName.get(normalizeName(m.mission_name)) ?? null,
          goals: Number(m.goals) || 0,
          actions_total: Number(m.actions_total) || 0,
          actions_by_status: m.actions_by_status || {},
          tasks_total: tasksTotal,
          tasks_done: tasksDone,
          tasks_blocked: Number(m.tasks_blocked) || 0,
          tasks_overdue: Number(m.tasks_overdue) || 0,
          pct_done: tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : null
        };
      });
    return { status: 200, body: { year: Number(data?.year) || null, missions, generated_at: new Date().toISOString() } };
  } catch {
    return { status: 502, body: { error: "Não foi possível consultar o servidor." } };
  }
}
