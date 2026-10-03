// GET /api/integrations/benfeitor/comunhao?year=2026
// O Benfeitor informa QUEM fez a comunhão de bens e em que meses (sem valores) e as datas de entrada/saída.
// O Wop faz a conta, mês a mês: por tipo (Obra, CAL, CV), entre quem ERA membro naquele mês.
// Mês passado usa as datas da época (data_entrada / data_saida), não a situação de hoje.
// A regra de contagem é a mesma do Resumo da Planilha da Providência (confere mês a mês).
import { benfeitorConfigured, saoPauloYearMonth, type BenfeitorEnv } from "../_benfeitor";
import { parseYear } from "../_po";
import { syncMissionKey } from "./sync";

const ALLOWED_ROLES = ["admin", "regional_coordinator", "coordinator"];

const wopUrl = (env: BenfeitorEnv) => (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const wopAnon = (env: BenfeitorEnv) => env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "";

async function timedFetch(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

type Group = "obra" | "CAL" | "CV" | "outro";

// Tipos do banco do Wop: 'obra', 'postulante' (= CAL), 'membro da comunidade' (= CV).
// Tipos do Benfeitor (tipo_membro): 'Obra', 'Aliança'. Sem tipo = Obra.
export function groupOf(t: unknown): Group {
  const v = String(t ?? "obra").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (v === "" || v === "obra") return "obra";
  if (v === "postulante" || v === "cal" || v === "alianca" || v === "comunidade de alianca") return "CAL";
  if (v === "membro da comunidade" || v === "cv" || v === "comunidade de vida") return "CV";
  return "outro";
}

const pad = (n: number) => String(n).padStart(2, "0");

// Era membro neste mês? Mesma regra da Planilha da Providência (Resumo): entrou até o último dia do mês
// E NÃO saiu até o último dia do mês (quem sai em março já não conta em março).
// Sem data de entrada = desde sempre. Inativo sem data de saída = não conta (data desconhecida).
export function activeInMonth(
  entrada: string | null,
  saida: string | null,
  activeNow: boolean,
  year: number,
  monthIdx: number
): boolean {
  const lastDate = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const last = `${year}-${pad(monthIdx + 1)}-${pad(lastDate)}`;
  if (entrada && entrada > last) return false;
  if (saida) return saida > last;
  return activeNow;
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

    // Missões do Wop que o usuário enxerga (RLS) e participantes do Wop (tipo atual, com edições manuais)
    const mr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/missions?select=id,name`, { headers: wopHeaders });
    const wopMissions: { id: string; name: string }[] = mr.ok ? await mr.json() : [];
    const allowedKeys = new Set(wopMissions.map((m) => syncMissionKey(m.name)));

    const wr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/members?select=type,ext_id&ext_source=eq.benfeitor&limit=5000`, { headers: wopHeaders });
    if (!wr.ok) return { status: 502, body: { error: "Não foi possível ler os participantes do Wop." } };
    const wopType = new Map<string, string | null>();
    for (const m of (await wr.json()) as { type: string | null; ext_id: string | null }[]) {
      if (m.ext_id) wopType.set(String(m.ext_id), m.type);
    }

    const base = (env.BENFEITOR_SUPABASE_URL as string).replace(/\/+$/, "");
    const bfHeaders = {
      "Content-Type": "application/json",
      apikey: env.BENFEITOR_SUPABASE_ANON_KEY as string,
      Authorization: `Bearer ${env.BENFEITOR_SUPABASE_ANON_KEY}`
    };
    const denied = (s: number) => s === 400 || s === 401 || s === 403;

    // Benfeitor 1: cadastro com datas (ativos e inativos)
    const rr = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_roster`, {
      method: "POST", headers: bfHeaders, body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY })
    });
    if (!rr.ok) return { status: 502, body: { error: denied(rr.status) ? "O Benfeitor da Paz recusou a chave de integração." : "O Benfeitor da Paz não respondeu como esperado." } };
    const roster = await rr.json();

    // Benfeitor 2: quem fez a comunhão e em quais meses
    const today = saoPauloYearMonth(now);
    const year = parseYear(yearParam, today.year);
    const r = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_comunhao`, {
      method: "POST", headers: bfHeaders, body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY, p_year: year })
    });
    if (!r.ok) return { status: 502, body: { error: denied(r.status) ? "O Benfeitor da Paz recusou a chave de integração." : "O Benfeitor da Paz não respondeu como esperado." } };
    const data = await r.json();
    const months = new Map<string, Set<number>>();
    for (const m of Array.isArray(data?.missions) ? data.missions : []) {
      for (const x of Array.isArray(m?.members) ? m.members : []) {
        const set = months.get(String(x.ext_id)) ?? new Set<number>();
        for (const n of Array.isArray(x.months) ? x.months : []) if (Number(n) >= 1 && Number(n) <= 12) set.add(Number(n));
        months.set(String(x.ext_id), set);
      }
    }

    type Cell = { total: number[]; fez: number[] };
    const blank = (): Cell => ({ total: Array(12).fill(0), fez: Array(12).fill(0) });
    const byType = new Map<string, { ativos: Cell; inativos_total: number }>();
    const geral = blank();
    let inativosHoje = 0;

    for (const ms of Array.isArray(roster?.missions) ? roster.missions : []) {
      if (!allowedKeys.has(syncMissionKey(ms?.mission_name))) continue;
      for (const x of Array.isArray(ms?.members) ? ms.members : []) {
        const id = String(x.ext_id);
        const entrada: string | null = x.data_entrada ? String(x.data_entrada).slice(0, 10) : null;
        const saida: string | null = x.data_saida ? String(x.data_saida).slice(0, 10) : null;
        const activeNow = x.active === true;
        const t = groupOf(wopType.has(id) ? wopType.get(id) : x.tipo);
        const bucket = byType.get(t) ?? { ativos: blank(), inativos_total: 0 };
        byType.set(t, bucket);
        if (!activeNow) { bucket.inativos_total++; inativosHoje++; }
        const did = months.get(id);
        for (let mi = 0; mi < 12; mi++) {
          if (!activeInMonth(entrada, saida, activeNow, year, mi)) continue;
          const fez = did?.has(mi + 1) ? 1 : 0;
          for (const cell of [bucket.ativos, geral]) { cell.total[mi]++; cell.fez[mi] += fez; }
        }
      }
    }

    const ORDER = ["obra", "CAL", "CV", "outro"];
    const types = [...byType.entries()]
      .map(([type, v]) => ({ type, ativos: v.ativos, inativos_total: v.inativos_total }))
      .sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));

    return {
      status: 200,
      body: { year, current_month: year === today.year ? today.month : 12, geral, inativos_total: inativosHoje, types, generated_at: now.toISOString() }
    };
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
