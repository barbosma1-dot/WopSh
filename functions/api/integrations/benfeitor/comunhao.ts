// GET /api/integrations/benfeitor/comunhao?year=2026            (resumo geral)
// GET /api/integrations/benfeitor/comunhao?group_id=<uuid>      (um grupo/célula, mês a mês)
// GET /api/integrations/benfeitor/comunhao?member_id=<uuid>     (um membro, mês a mês)
// GET /api/integrations/benfeitor/comunhao?overview=1&month=YYYY-MM  (todas as células/grupos de oração + quem partilhou no mês)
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

const LEADER_ROLES = ["pastor", "formador", "nucleo", "ministry_coordinator"];
const FIRST_YEAR = 2024; // início dos registros do Benfeitor da Paz

// Comunhão de bens de UM grupo/célula, mês a mês, desde `fromYear` (padrão: só o ano atual).
// Quem conta em cada mês: participantes do grupo no Benfeitor que eram membros naquele mês (mesma regra do Resumo da planilha).
export async function benfeitorComunhaoGrupo(
  authHeader: string | null,
  env: BenfeitorEnv,
  groupId: string,
  fromYearParam: unknown,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date()
): Promise<{ status: number; body: any }> {
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return { status: 401, body: { error: "Não autenticado." } };
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) return { status: 400, body: { error: "Grupo inválido." } };
  if (!wopUrl(env) || !wopAnon(env)) {
    return { status: 500, body: { error: "Configuração do Supabase do Wop ausente no servidor." } };
  }
  const wopHeaders = { apikey: wopAnon(env), Authorization: `Bearer ${token}` };

  try {
    const u = await timedFetch(fetchImpl, `${wopUrl(env)}/auth/v1/user`, { headers: wopHeaders });
    if (!u.ok) return { status: 401, body: { error: "Sessão inválida." } };
    const uid = (await u.json())?.id;
    if (!uid) return { status: 401, body: { error: "Sessão inválida." } };

    const p = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/profiles?select=role,group_id&id=eq.${encodeURIComponent(uid)}`, { headers: wopHeaders });
    const prof = p.ok ? (await p.json())?.[0] : null;
    const isManager = !!prof && ALLOWED_ROLES.includes(prof.role);
    const isOwnLeader = !!prof && LEADER_ROLES.includes(prof.role) && prof.group_id === groupId;
    if (!isManager && !isOwnLeader) return { status: 403, body: { error: "Sem permissão para ver a comunhão deste grupo." } };
    if (!benfeitorConfigured(env)) {
      return { status: 503, body: { error: "Integração com o Benfeitor da Paz não configurada.", configured: false } };
    }

    const gr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/groups?select=id,name,ext_id,mission_id&id=eq.${groupId}`, { headers: wopHeaders });
    const grp = gr.ok ? (await gr.json())?.[0] : null;
    if (!grp) return { status: 404, body: { error: "Grupo não encontrado." } };
    if (!grp.ext_id) return { status: 200, body: { group: { id: grp.id, name: grp.name, series: [] }, no_source: true } };

    const today = saoPauloYearMonth(now);
    const fromYear = Math.min(today.year, Math.max(FIRST_YEAR, parseYear(fromYearParam, today.year)));

    const base = (env.BENFEITOR_SUPABASE_URL as string).replace(/\/+$/, "");
    const bfHeaders = {
      "Content-Type": "application/json",
      apikey: env.BENFEITOR_SUPABASE_ANON_KEY as string,
      Authorization: `Bearer ${env.BENFEITOR_SUPABASE_ANON_KEY}`
    };
    const denied = (s: number) => s === 400 || s === 401 || s === 403;
    const bad = (s: number) => ({ status: 502, body: { error: denied(s) ? "O Benfeitor da Paz recusou a chave de integração." : "O Benfeitor da Paz não respondeu como esperado." } });

    const rr = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_roster`, {
      method: "POST", headers: bfHeaders, body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY })
    });
    if (!rr.ok) return bad(rr.status);
    const roster = await rr.json();
    const people: { id: string; entrada: string | null; saida: string | null; activeNow: boolean }[] = [];
    for (const ms of Array.isArray(roster?.missions) ? roster.missions : []) {
      for (const x of Array.isArray(ms?.members) ? ms.members : []) {
        if (String(x.group_ext_id ?? "") !== String(grp.ext_id)) continue;
        people.push({
          id: String(x.ext_id),
          entrada: x.data_entrada ? String(x.data_entrada).slice(0, 10) : null,
          saida: x.data_saida ? String(x.data_saida).slice(0, 10) : null,
          activeNow: x.active === true
        });
      }
    }

    const years: number[] = [];
    for (let y = fromYear; y <= today.year; y++) years.push(y);
    const perYear = new Map<number, Map<string, Set<number>>>();
    for (const y of years) {
      const r = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_comunhao`, {
        method: "POST", headers: bfHeaders, body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY, p_year: y })
      });
      if (!r.ok) return bad(r.status);
      const data = await r.json();
      const months = new Map<string, Set<number>>();
      for (const m of Array.isArray(data?.missions) ? data.missions : []) {
        for (const x of Array.isArray(m?.members) ? m.members : []) {
          const set = months.get(String(x.ext_id)) ?? new Set<number>();
          for (const n of Array.isArray(x.months) ? x.months : []) if (Number(n) >= 1 && Number(n) <= 12) set.add(Number(n));
          months.set(String(x.ext_id), set);
        }
      }
      perYear.set(y, months);
    }

    const series: { year: number; month: number; total: number; fez: number }[] = [];
    for (const y of years) {
      const lastMonth = y === today.year ? today.month : 12;
      for (let mi = 0; mi < lastMonth; mi++) {
        let total = 0, fez = 0;
        for (const pe of people) {
          if (!activeInMonth(pe.entrada, pe.saida, pe.activeNow, y, mi)) continue;
          total++;
          if (perYear.get(y)?.get(pe.id)?.has(mi + 1)) fez++;
        }
        series.push({ year: y, month: mi + 1, total, fez });
      }
    }
    const first = series.findIndex((x) => x.total > 0);
    const trimmed = first < 0 ? [] : series.slice(first);

    return {
      status: 200,
      body: { current: { year: today.year, month: today.month }, group: { id: grp.id, name: grp.name, series: trimmed }, generated_at: now.toISOString() }
    };
  } catch {
    return { status: 502, body: { error: "Não foi possível consultar o servidor." } };
  }
}

// Comunhão de bens de UM membro, mês a mês, desde `fromYear` (padrão: só o ano atual).
// Para cada mês: `member` = era membro naquele mês (mesma regra do Resumo da planilha) e `fez` = partilhou naquele mês.
// Quem pode ver: coordenadores/admin, o líder do grupo do membro, ou o próprio membro.
export async function benfeitorComunhaoMembro(
  authHeader: string | null,
  env: BenfeitorEnv,
  memberId: string,
  fromYearParam: unknown,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date()
): Promise<{ status: number; body: any }> {
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return { status: 401, body: { error: "Não autenticado." } };
  if (!/^[0-9a-f-]{36}$/i.test(memberId)) return { status: 400, body: { error: "Membro inválido." } };
  if (!wopUrl(env) || !wopAnon(env)) {
    return { status: 500, body: { error: "Configuração do Supabase do Wop ausente no servidor." } };
  }
  const wopHeaders = { apikey: wopAnon(env), Authorization: `Bearer ${token}` };

  try {
    const u = await timedFetch(fetchImpl, `${wopUrl(env)}/auth/v1/user`, { headers: wopHeaders });
    if (!u.ok) return { status: 401, body: { error: "Sessão inválida." } };
    const uid = (await u.json())?.id;
    if (!uid) return { status: 401, body: { error: "Sessão inválida." } };

    const p = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/profiles?select=role,group_id&id=eq.${encodeURIComponent(uid)}`, { headers: wopHeaders });
    const prof = p.ok ? (await p.json())?.[0] : null;
    if (!prof) return { status: 403, body: { error: "Sem permissão para ver a comunhão deste membro." } };

    // O RLS do Wop só devolve participantes que este usuário pode enxergar.
    const mr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/members?select=id,name,ext_id,group_id&id=eq.${memberId}`, { headers: wopHeaders });
    const mem = mr.ok ? (await mr.json())?.[0] : null;
    if (!mem) return { status: 404, body: { error: "Membro não encontrado." } };

    const isManager = ALLOWED_ROLES.includes(prof.role);
    const isLeader = LEADER_ROLES.includes(prof.role) && !!prof.group_id && prof.group_id === mem.group_id;
    const isSelf = uid === mem.id;
    if (!isManager && !isLeader && !isSelf) return { status: 403, body: { error: "Sem permissão para ver a comunhão deste membro." } };

    if (!mem.ext_id) return { status: 200, body: { member: { id: mem.id, name: mem.name, series: [] }, no_source: true } };
    if (!benfeitorConfigured(env)) {
      return { status: 503, body: { error: "Integração com o Benfeitor da Paz não configurada.", configured: false } };
    }

    const today = saoPauloYearMonth(now);
    const fromYear = Math.min(today.year, Math.max(FIRST_YEAR, parseYear(fromYearParam, today.year)));

    const base = (env.BENFEITOR_SUPABASE_URL as string).replace(/\/+$/, "");
    const bfHeaders = {
      "Content-Type": "application/json",
      apikey: env.BENFEITOR_SUPABASE_ANON_KEY as string,
      Authorization: `Bearer ${env.BENFEITOR_SUPABASE_ANON_KEY}`
    };
    const denied = (s: number) => s === 400 || s === 401 || s === 403;
    const bad = (s: number) => ({ status: 502, body: { error: denied(s) ? "O Benfeitor da Paz recusou a chave de integração." : "O Benfeitor da Paz não respondeu como esperado." } });

    const rr = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_roster`, {
      method: "POST", headers: bfHeaders, body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY })
    });
    if (!rr.ok) return bad(rr.status);
    const roster = await rr.json();
    let entrada: string | null = null;
    let saida: string | null = null;
    let activeNow = false;
    let found = false;
    for (const ms of Array.isArray(roster?.missions) ? roster.missions : []) {
      for (const x of Array.isArray(ms?.members) ? ms.members : []) {
        if (String(x.ext_id) !== String(mem.ext_id)) continue;
        found = true;
        entrada = x.data_entrada ? String(x.data_entrada).slice(0, 10) : null;
        saida = x.data_saida ? String(x.data_saida).slice(0, 10) : null;
        activeNow = x.active === true;
      }
    }

    const years: number[] = [];
    for (let y = fromYear; y <= today.year; y++) years.push(y);
    const results = await Promise.all(years.map((y) =>
      timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_comunhao`, {
        method: "POST", headers: bfHeaders, body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY, p_year: y })
      })
    ));
    const perYear = new Map<number, Set<number>>();
    for (let i = 0; i < years.length; i++) {
      const r = results[i];
      if (!r.ok) return bad(r.status);
      const data = await r.json();
      const set = new Set<number>();
      for (const m of Array.isArray(data?.missions) ? data.missions : []) {
        for (const x of Array.isArray(m?.members) ? m.members : []) {
          if (String(x.ext_id) !== String(mem.ext_id)) continue;
          for (const n of Array.isArray(x.months) ? x.months : []) if (Number(n) >= 1 && Number(n) <= 12) set.add(Number(n));
        }
      }
      perYear.set(years[i], set);
    }

    const series: { year: number; month: number; member: boolean; fez: boolean }[] = [];
    for (const y of years) {
      const lastMonth = y === today.year ? today.month : 12;
      for (let mi = 0; mi < lastMonth; mi++) {
        const fez = perYear.get(y)?.has(mi + 1) === true;
        const member = found && activeInMonth(entrada, saida, activeNow, y, mi);
        series.push({ year: y, month: mi + 1, member, fez });
      }
    }
    const first = series.findIndex((x) => x.member || x.fez);
    const trimmed = first < 0 ? [] : series.slice(first);

    return {
      status: 200,
      body: {
        current: { year: today.year, month: today.month },
        member: { id: mem.id, name: mem.name, entrada, saida, active: activeNow, series: trimmed },
        generated_at: now.toISOString()
      }
    };
  } catch {
    return { status: 502, body: { error: "Não foi possível consultar o servidor." } };
  }
}

// Visão geral de UM mês: todas as células e grupos de oração do Benfeitor (lidos ao vivo, sem depender do último sync),
// com a lista de membros de cada um e quem partilhou naquele mês. Só gestores (admin/regional/coordenador).
// Faz a ponte com o Wop pelo ext_id: group_id / member_id vêm nulos quando o item ainda não foi sincronizado.
export async function benfeitorComunhaoVisao(
  authHeader: string | null,
  env: BenfeitorEnv,
  monthParam: unknown,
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

    // Mês pedido (yyyy-MM), limitado entre o início dos registros e o mês atual.
    const today = saoPauloYearMonth(now);
    let year = today.year;
    let monthIdx = today.month - 1;
    const mm = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(monthParam ?? ""));
    if (mm) { year = Number(mm[1]); monthIdx = Number(mm[2]) - 1; }
    if (year < FIRST_YEAR) { year = FIRST_YEAR; monthIdx = 0; }
    if (year > today.year || (year === today.year && monthIdx + 1 > today.month)) { year = today.year; monthIdx = today.month - 1; }
    const month = `${year}-${pad(monthIdx + 1)}`;

    // Wop (respeita o RLS do usuário): missões, grupos e participantes já sincronizados
    const mr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/missions?select=id,name`, { headers: wopHeaders });
    const wopMissions: { id: string; name: string }[] = mr.ok ? await mr.json() : [];
    const missionByKey = new Map<string, { id: string; name: string }>();
    for (const m of wopMissions) missionByKey.set(syncMissionKey(m.name), m);

    const gr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/groups?select=id,ext_id,is_active&ext_source=eq.benfeitor&ext_id=not.is.null&limit=5000`, { headers: wopHeaders });
    if (!gr.ok) return { status: 502, body: { error: "Não foi possível ler os grupos do Wop." } };
    const wopGroupByExt = new Map<string, { id: string; is_active: boolean | null }>();
    for (const g of (await gr.json()) as { id: string; ext_id: string; is_active: boolean | null }[]) wopGroupByExt.set(String(g.ext_id), g);

    const wr = await timedFetch(fetchImpl, `${wopUrl(env)}/rest/v1/members?select=id,ext_id&ext_source=eq.benfeitor&ext_id=not.is.null&limit=5000`, { headers: wopHeaders });
    if (!wr.ok) return { status: 502, body: { error: "Não foi possível ler os participantes do Wop." } };
    const wopMemberByExt = new Map<string, string>();
    for (const m of (await wr.json()) as { id: string; ext_id: string }[]) wopMemberByExt.set(String(m.ext_id), m.id);

    // Benfeitor: cadastro (grupos + membros com datas) e quem partilhou nos meses do ano
    const base = (env.BENFEITOR_SUPABASE_URL as string).replace(/\/+$/, "");
    const bfHeaders = {
      "Content-Type": "application/json",
      apikey: env.BENFEITOR_SUPABASE_ANON_KEY as string,
      Authorization: `Bearer ${env.BENFEITOR_SUPABASE_ANON_KEY}`
    };
    const denied = (s: number) => s === 400 || s === 401 || s === 403;
    const bad = (s: number) => ({ status: 502, body: { error: denied(s) ? "O Benfeitor da Paz recusou a chave de integração." : "O Benfeitor da Paz não respondeu como esperado." } });

    const [rr, cr] = await Promise.all([
      timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_roster`, {
        method: "POST", headers: bfHeaders, body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY })
      }),
      timedFetch(fetchImpl, `${base}/rest/v1/rpc/benfeitor_integration_comunhao`, {
        method: "POST", headers: bfHeaders, body: JSON.stringify({ p_key: env.BENFEITOR_INTEGRATION_KEY, p_year: year })
      })
    ]);
    if (!rr.ok) return bad(rr.status);
    if (!cr.ok) return bad(cr.status);
    const roster = await rr.json();
    const comunhao = await cr.json();

    const did = new Map<string, Set<number>>();
    for (const m of Array.isArray(comunhao?.missions) ? comunhao.missions : []) {
      for (const x of Array.isArray(m?.members) ? m.members : []) {
        const set = did.get(String(x.ext_id)) ?? new Set<number>();
        for (const n of Array.isArray(x.months) ? x.months : []) if (Number(n) >= 1 && Number(n) <= 12) set.add(Number(n));
        did.set(String(x.ext_id), set);
      }
    }

    type VMember = { member_id: string | null; name: string; active: boolean; member: boolean; fez: boolean };
    type VGroup = { id: string | null; ext_id: string; name: string; tipo: string | null; active: boolean; total: number; fez: number; members: VMember[] };
    const groupsOut: VGroup[] = [];
    const missionsOut = new Map<string, { id: string; name: string; total: number; fez: number }>();

    for (const ms of Array.isArray(roster?.missions) ? roster.missions : []) {
      const key = syncMissionKey(ms?.mission_name);
      const wm = missionByKey.get(key);
      if (!wm) continue; // só missões que este usuário enxerga no Wop
      const bucket = missionsOut.get(wm.id) ?? { id: wm.id, name: wm.name, total: 0, fez: 0 };
      missionsOut.set(wm.id, bucket);

      const gmap = new Map<string, VGroup>();
      for (const g of Array.isArray(ms?.groups) ? ms.groups : []) {
        const ext = String(g.ext_id);
        const wg = wopGroupByExt.get(ext);
        // situação ao vivo do Benfeitor; sem a informação (cadastro antigo), vale a do Wop
        const active = typeof g.active === "boolean" ? g.active : wg ? wg.is_active !== false : true;
        gmap.set(ext, { id: wg?.id ?? null, ext_id: ext, name: String(g.name ?? ""), tipo: g.tipo ? String(g.tipo) : null, active, total: 0, fez: 0, members: [] });
      }
      for (const x of Array.isArray(ms?.members) ? ms.members : []) {
        if (x.group_ext_id == null || x.group_ext_id === "") continue;
        const gb = gmap.get(String(x.group_ext_id));
        if (!gb) continue;
        const id = String(x.ext_id);
        const entrada: string | null = x.data_entrada ? String(x.data_entrada).slice(0, 10) : null;
        const saida: string | null = x.data_saida ? String(x.data_saida).slice(0, 10) : null;
        const activeNow = x.active === true;
        const isMember = activeInMonth(entrada, saida, activeNow, year, monthIdx);
        const fez = did.get(id)?.has(monthIdx + 1) === true;
        if (!isMember && !fez) continue;
        gb.members.push({ member_id: wopMemberByExt.get(id) ?? null, name: String(x.name ?? ""), active: activeNow, member: isMember, fez });
        if (isMember) {
          gb.total++;
          if (fez) gb.fez++;
          bucket.total++;
          if (fez) bucket.fez++;
        }
      }
      for (const gb of gmap.values()) {
        gb.members.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
        groupsOut.push(gb);
      }
    }
    groupsOut.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

    return {
      status: 200,
      body: {
        month,
        groups: groupsOut,
        missions: [...missionsOut.values()],
        not_in_wop: groupsOut.filter((g) => g.id === null && g.active).length,
        generated_at: now.toISOString()
      }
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
  const q = new URL(context.request.url).searchParams;
  const auth = context.request.headers.get("Authorization");
  const groupId = q.get("group_id");
  const memberId = q.get("member_id");
  const out = q.get("overview") === "1"
    ? await benfeitorComunhaoVisao(auth, context.env, q.get("month"))
    : memberId
    ? await benfeitorComunhaoMembro(auth, context.env, memberId, q.get("from"))
    : groupId
      ? await benfeitorComunhaoGrupo(auth, context.env, groupId, q.get("from"))
      : await benfeitorComunhao(auth, context.env, q.get("year"));
  return json(out.body, out.status);
};
