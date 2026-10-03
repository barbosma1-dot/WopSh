// Integração Wop <- Benfeitor da Paz (Tarefa 10). Só leitura. A chave do Benfeitor nunca vai ao navegador.
// Sem dependências: usa fetch direto na API REST do Supabase (testável com fetch simulado).
import { normalizeName, type PaEnv } from "./_pa";
import { parseYear } from "./_po";

export type BenfeitorEnv = PaEnv & {
  BENFEITOR_SUPABASE_URL?: string;
  BENFEITOR_SUPABASE_ANON_KEY?: string;
  BENFEITOR_INTEGRATION_KEY?: string;
};

// Papéis do Wop que podem ver a Providência (mesmos das integrações com PA e PO).
const ALLOWED_ROLES = ["admin", "regional_coordinator", "coordinator"];

export function benfeitorConfigured(env: BenfeitorEnv): boolean {
  return !!(
    env.BENFEITOR_SUPABASE_URL?.startsWith("https://") &&
    env.BENFEITOR_SUPABASE_ANON_KEY &&
    env.BENFEITOR_INTEGRATION_KEY
  );
}

// O Benfeitor chama a missão de "Guarulhos"; o Wop pode chamar de "Missão Guarulhos".
export function missionKey(name: unknown): string {
  return normalizeName(name).replace(/^missao\s+/, "");
}

// Ano e mês de hoje no fuso de São Paulo (o Cloudflare roda em UTC).
export function saoPauloYearMonth(now: Date = new Date()): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "numeric" }).formatToParts(now);
  return {
    year: Number(parts.find((p) => p.type === "year")?.value),
    month: Number(parts.find((p) => p.type === "month")?.value)
  };
}

const wopUrl = (env: BenfeitorEnv) => (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const wopAnon = (env: BenfeitorEnv) => env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "";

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

export async function benfeitorProvidencia(
  authHeader: string | null,
  env: BenfeitorEnv,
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
      return { status: 403, body: { error: "Sem permissão para ver dados do Benfeitor da Paz." } };
    }
    if (!benfeitorConfigured(env)) {
      return { status: 503, body: { error: "Integração com o Benfeitor da Paz não configurada.", configured: false } };
    }

    // 3) Escopo: missões que o RLS do Wop deixa este usuário ver (vínculo pelo NOME normalizado)
    const mr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/missions?select=id,name`, { headers: wopHeaders });
    const wopMissions: { id: string; name: string }[] = mr.ok ? await mr.json() : [];
    const wopByName = new Map<string, string>();
    for (const m of wopMissions) wopByName.set(missionKey(m.name), m.id);
    const isAdmin = prof.role === "admin";

    // 4) Benfeitor: RPC protegida por chave própria (só totais por missão e ano)
    const today = saoPauloYearMonth(now);
    const year = parseYear(yearParam, today.year);
    // Ano corrente: meta e realizado até o mês de hoje; outros anos: ano inteiro.
    const untilMonth = year === today.year ? today.month : 12;
    const base = (env.BENFEITOR_SUPABASE_URL as string).replace(/\/+$/, "");
    const r = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_providencia`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.BENFEITOR_SUPABASE_ANON_KEY as string,
        Authorization: `Bearer ${env.BENFEITOR_SUPABASE_ANON_KEY}`
      },
      body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY, p_year: year, p_until_month: untilMonth })
    });
    if (!r.ok) {
      const denied = r.status === 400 || r.status === 401 || r.status === 403;
      return { status: 502, body: { error: denied ? "O Benfeitor da Paz recusou a chave de integração." : "O Benfeitor da Paz não respondeu como esperado." } };
    }
    const data = await r.json();
    const rows: any[] = Array.isArray(data) ? data : [];
    const missions = rows
      .filter((m) => m && (isAdmin || wopByName.has(missionKey(m.mission_name))))
      .map((m) => ({
        mission_name: String(m.mission_name ?? "").trim(),
        regional_name: m.regional_name ?? null,
        wop_mission_id: wopByName.get(missionKey(m.mission_name)) ?? null,
        cal_obra_meta: num(m.cal_obra_meta),
        cal_obra_realizado: num(m.cal_obra_realizado),
        benfeitor_meta: num(m.benfeitor_meta),
        benfeitor_realizado: num(m.benfeitor_realizado),
        benfeitores_ativos: num(m.benfeitores_ativos),
        lancamentos: num(m.lancamentos)
      }));
    return { status: 200, body: { year, until_month: untilMonth, missions, generated_at: now.toISOString() } };
  } catch {
    return { status: 502, body: { error: "Não foi possível consultar o servidor." } };
  }
}
