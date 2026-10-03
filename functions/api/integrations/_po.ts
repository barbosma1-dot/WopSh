// Integração Wop <- PO (Tarefa 09). Só leitura. A chave do PO nunca vai ao navegador.
// Sem dependências: usa fetch direto na API REST do Supabase (testável com fetch simulado).
import { normalizeName, type PaEnv } from "./_pa";

export type PoEnv = PaEnv & {
  PO_SUPABASE_URL?: string;
  PO_SUPABASE_ANON_KEY?: string;
  PO_INTEGRATION_KEY?: string;
};

// Papéis do Wop que podem ver o orçamento do PO (mesmos da integração com o PA).
const ALLOWED_ROLES = ["admin", "regional_coordinator", "coordinator"];

export function poConfigured(env: PoEnv): boolean {
  return !!(env.PO_SUPABASE_URL?.startsWith("https://") && env.PO_SUPABASE_ANON_KEY && env.PO_INTEGRATION_KEY);
}

// Ano de hoje no fuso de São Paulo (o Cloudflare roda em UTC).
export function currentYearSP(now: Date = new Date()): number {
  const y = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric" }).format(now);
  return Number(y);
}

export function parseYear(raw: unknown, fallback: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : fallback;
}

const wopUrl = (env: PoEnv) => (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const wopAnon = (env: PoEnv) => env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "";

async function timedFetch(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export async function poBudget(
  authHeader: string | null,
  env: PoEnv,
  yearParam: unknown,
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
    // 1) Quem é o chamador (o próprio Supabase do Wop valida o JWT)
    const u = await timedFetch(fetchImpl, `${wopUrl(env)}/auth/v1/user`, { headers: wopHeaders });
    if (!u.ok) return { status: 401, body: { error: "Sessão inválida." } };
    const uid = (await u.json())?.id;
    if (!uid) return { status: 401, body: { error: "Sessão inválida." } };

    // 2) Papel (RLS do Wop: cada um lê o próprio perfil)
    const p = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(uid)}`, { headers: wopHeaders });
    const prof = p.ok ? (await p.json())?.[0] : null;
    if (!prof || !ALLOWED_ROLES.includes(prof.role)) {
      return { status: 403, body: { error: "Sem permissão para ver o orçamento do PO." } };
    }
    if (!poConfigured(env)) {
      return { status: 503, body: { error: "Integração com o PO não configurada.", configured: false } };
    }

    // 3) Escopo: missões que o RLS do Wop deixa este usuário ver (vínculo pelo NOME normalizado)
    const mr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/missions?select=id,name`, { headers: wopHeaders });
    const wopMissions: { id: string; name: string }[] = mr.ok ? await mr.json() : [];
    const wopByName = new Map<string, string>();
    for (const m of wopMissions) wopByName.set(normalizeName(m.name), m.id);
    const isAdmin = prof.role === "admin";

    // 4) PO: RPC protegida por chave própria (só totais por missão e ano)
    const year = parseYear(yearParam, currentYearSP(now));
    const base = (env.PO_SUPABASE_URL as string).replace(/\/+$/, "");
    const r = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/po_integration_budget`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.PO_SUPABASE_ANON_KEY as string,
        Authorization: `Bearer ${env.PO_SUPABASE_ANON_KEY}`
      },
      body: JSON.stringify({ p_key: env.PO_INTEGRATION_KEY, p_year: year })
    });
    if (!r.ok) {
      const denied = r.status === 400 || r.status === 401 || r.status === 403;
      return { status: 502, body: { error: denied ? "O PO recusou a chave de integração." : "O PO não respondeu como esperado." } };
    }
    const data = await r.json();
    const rows: any[] = Array.isArray(data) ? data : [];
    const missions = rows
      .filter((m) => m && (isAdmin || wopByName.has(normalizeName(m.mission_name))))
      .map((m) => ({
        mission_name: String(m.mission_name ?? "").trim(),
        regional_name: m.regional_name ?? null,
        wop_mission_id: wopByName.get(normalizeName(m.mission_name)) ?? null,
        revenue_planned: num(m.revenue_planned),
        revenue_actual: num(m.revenue_actual),
        expense_planned: num(m.expense_planned),
        expense_actual: num(m.expense_actual),
        events: num(m.events)
      }));
    return { status: 200, body: { year, missions, generated_at: now.toISOString() } };
  } catch {
    return { status: 502, body: { error: "Não foi possível consultar o servidor." } };
  }
}
