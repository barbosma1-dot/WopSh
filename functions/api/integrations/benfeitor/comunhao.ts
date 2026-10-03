// GET /api/integrations/benfeitor/comunhao?year=2026
// O Benfeitor informa só QUEM fez a comunhão de bens e em que meses (sem valores).
// O Wop faz a conta: por tipo de participante (obra, CAL, CV), quantos ATIVOS fizeram ou não em cada mês.
// Inativos (desligado/evadido) ficam fora da porcentagem.
// Só lê participantes que vieram do Benfeitor (ext_source = 'benfeitor') e que o RLS do Wop deixa o usuário ver.
import { benfeitorConfigured, saoPauloYearMonth, type BenfeitorEnv } from "../_benfeitor";
import { parseYear } from "../_po";

const ALLOWED_ROLES = ["admin", "regional_coordinator", "coordinator"];
const ACTIVE = new Set(["frequente", "flutuante"]);

const wopUrl = (env: BenfeitorEnv) => (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const wopAnon = (env: BenfeitorEnv) => env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "";

async function timedFetch(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function benfeitorComunhao(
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
    const u = await timedFetch(fetchImpl, `${wopUrl(env)}/auth/v1/user`, { headers: wopHeaders });
    if (!u.ok) return { status: 401, body: { error: "Sessão inválida." } };
    const uid = (await u.json())?.id;
    if (!uid) return { status: 401, body: { error: "Sessão inválida." } };

    const p = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(uid)}`, { headers: wopHeaders });
    const prof = p.ok ? (await p.json())?.[0] : null;
    if (!prof || !ALLOWED_ROLES.includes(prof.role)) {
      return { status: 403, body: { error: "Sem permissão para ver a comunhão de bens." } };
    }
    if (!benfeitorConfigured(env)) {
      return { status: 503, body: { error: "Integração com o Benfeitor da Paz não configurada.", configured: false } };
    }

    // Participantes do Wop que vieram do Benfeitor, no escopo do usuário (RLS)
    const mr = await timedFetch(
      fetchImpl,
      `${wopUrl(env)}/rest/v1/members?select=type,status,ext_id&ext_source=eq.benfeitor&limit=5000`,
      { headers: wopHeaders }
    );
    if (!mr.ok) return { status: 502, body: { error: "Não foi possível ler os participantes do Wop." } };
    const members: { type: string | null; status: string | null; ext_id: string | null }[] = await mr.json();

    // Benfeitor: só quem fez e em quais meses
    const today = saoPauloYearMonth(now);
    const year = parseYear(yearParam, today.year);
    const base = (env.BENFEITOR_SUPABASE_URL as string).replace(/\/+$/, "");
    const r = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_comunhao`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.BENFEITOR_SUPABASE_ANON_KEY as string,
        Authorization: `Bearer ${env.BENFEITOR_SUPABASE_ANON_KEY}`
      },
      body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY, p_year: year })
    });
    if (!r.ok) {
      const denied = r.status === 400 || r.status === 401 || r.status === 403;
      return { status: 502, body: { error: denied ? "O Benfeitor da Paz recusou a chave de integração." : "O Benfeitor da Paz não respondeu como esperado." } };
    }
    const data = await r.json();
    const months = new Map<string, Set<number>>();
    for (const m of Array.isArray(data?.missions) ? data.missions : []) {
      for (const x of Array.isArray(m?.members) ? m.members : []) {
        const set = months.get(String(x.ext_id)) ?? new Set<number>();
        for (const n of Array.isArray(x.months) ? x.months : []) if (Number(n) >= 1 && Number(n) <= 12) set.add(Number(n));
        months.set(String(x.ext_id), set);
      }
    }

    // Conta: só ATIVOS entram na porcentagem (frequente ou flutuante). Inativos são apenas contados à parte.
    // Tipos do banco do Wop: 'obra', 'postulante' (= CAL) e 'membro da comunidade' (= CV).
    type Cell = { total: number; fez: number[] };
    const blank = (): Cell => ({ total: 0, fez: Array(12).fill(0) });
    const groupOf = (t: unknown): "obra" | "CAL" | "CV" | "outro" => {
      const v = String(t ?? "").trim().toLowerCase();
      if (v === "obra") return "obra";
      if (v === "postulante" || v === "cal") return "CAL";
      if (v === "membro da comunidade" || v === "cv") return "CV";
      return "outro";
    };
    const byType = new Map<string, { ativos: Cell; inativos_total: number }>();
    const geral = blank();
    for (const m of members) {
      if (!m.ext_id) continue;
      const t = groupOf(m.type);
      const bucket = byType.get(t) ?? { ativos: blank(), inativos_total: 0 };
      byType.set(t, bucket);
      if (!ACTIVE.has(String(m.status))) {
        bucket.inativos_total++;
        continue;
      }
      const did = months.get(String(m.ext_id));
      for (const cell of [bucket.ativos, geral]) {
        cell.total++;
        if (did) for (const n of did) cell.fez[n - 1]++;
      }
    }
    const ORDER = ["obra", "CAL", "CV", "outro"];
    const types = [...byType.entries()]
      .map(([type, v]) => ({ type, ativos: v.ativos, inativos_total: v.inativos_total }))
      .sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
    const inativosTotal = types.reduce((n, t) => n + t.inativos_total, 0);

    return { status: 200, body: { year, current_month: year === today.year ? today.month : 12, geral, inativos_total: inativosTotal, types, generated_at: now.toISOString() } };
  } catch {
    return { status: 502, body: { error: "Não foi possível consultar o servidor." } };
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

// Mesma origem do app: sem CORS aberto.
export const onRequestGet = async (context: { request: Request; env: BenfeitorEnv }) => {
  const year = new URL(context.request.url).searchParams.get("year");
  const out = await benfeitorComunhao(context.request.headers.get("Authorization"), context.env, year);
  return json(out.body, out.status);
};
