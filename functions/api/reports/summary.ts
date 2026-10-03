// GET /api/reports/summary — relatório consolidado de membros por missão (Tarefa 11).
//
// Acesso servidor-a-servidor (ex.: Portal Shalom). Autenticação:
//   Authorization: Bearer <chave de relatório>
// A chave NÃO é a service role. Ela é conferida pelo próprio banco (RPC wop_report_summary,
// que compara o hash SHA-256 com a tabela wop_report_keys). Esta Function usa só a anon key.
// Sem CORS: o endpoint não é feito para navegador.

export interface SummaryEnv {
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
}

type MType = "obra" | "CAL" | "CV";
type MStatus = "frequente" | "flutuante" | "evadido" | "desligado";

export interface MissionRow { id: string; name: string }
export interface CountRow { mission_id: string | null; type: string | null; status: string | null; n: number }

const emptyStatus = () => ({ frequente: 0, flutuante: 0, evadido: 0, desligado: 0 });

const createEmptyStats = (id: string | null, name: string) => ({
  missionId: id,
  missionName: name,
  totalMembers: 0,
  byType: { obra: 0, CAL: 0, CV: 0 },
  byStatus: emptyStatus(),
  details: { obra: emptyStatus(), CAL: emptyStatus(), CV: emptyStatus() }
});

// Normalização do banco para os nomes do relatório:
// 'membro da comunidade' -> CV, 'postulante' -> CAL; 'oscilante' -> flutuante, 'ausente' -> evadido.
export function normalizeType(raw: unknown): MType {
  const t = String(raw ?? "");
  if (t === "membro da comunidade" || t === "CV") return "CV";
  if (t === "postulante" || t === "CAL") return "CAL";
  return "obra";
}

export function normalizeStatus(raw: unknown): MStatus {
  const s = String(raw ?? "");
  if (s === "oscilante" || s === "flutuante") return "flutuante";
  if (s === "ausente" || s === "evadido") return "evadido";
  if (s === "desligado") return "desligado";
  return "frequente";
}

export function buildSummary(missions: MissionRow[], counts: CountRow[]) {
  const summaries: Record<string, ReturnType<typeof createEmptyStats>> = {};
  for (const m of missions) summaries[m.id] = createEmptyStats(m.id, m.name);

  for (const row of counts) {
    const n = Number(row.n) || 0;
    if (n <= 0) continue;
    const key = row.mission_id && summaries[row.mission_id] ? row.mission_id : "sem_missao";
    if (!summaries[key]) summaries[key] = createEmptyStats(null, "Sem Missão");
    const s = summaries[key];
    const t = normalizeType(row.type);
    const st = normalizeStatus(row.status);
    s.totalMembers += n;
    s.byType[t] += n;
    s.byStatus[st] += n;
    s.details[t][st] += n;
  }

  return Object.values(summaries).sort((a, b) => {
    if (a.missionId === null) return 1; // "Sem Missão" por último
    if (b.missionId === null) return -1;
    return a.missionName.localeCompare(b.missionName);
  });
}

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra }
  });

export async function summaryHandler(
  request: Request,
  env: SummaryEnv,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  if (request.method !== "GET") return json({ error: "Método não permitido." }, 405, { Allow: "GET" });

  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || token.length > 200) {
    return json({ error: "Cabeçalho Authorization ausente ou inválido. Esperado: Bearer <chave de relatório>." }, 401);
  }

  const base = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const anon = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "";
  if (!base.startsWith("https://") || !anon) {
    return json({ error: "Servidor sem configuração do Supabase." }, 503);
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetchImpl(`${base}/rest/v1/rpc/wop_report_summary`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: anon, Authorization: `Bearer ${anon}` },
      body: JSON.stringify({ p_key: token }),
      signal: ctrl.signal
    });
    if (res.status === 401 || res.status === 403) return json({ error: "Chave de relatório inválida." }, 401);
    if (res.status === 404) return json({ error: "Relatório ainda não configurado no banco do Wop." }, 503);
    if (!res.ok) return json({ error: "O banco do Wop não respondeu como esperado." }, 502);

    const payload: any = await res.json();
    const missions: MissionRow[] = Array.isArray(payload?.missions) ? payload.missions : [];
    const counts: CountRow[] = Array.isArray(payload?.counts) ? payload.counts : [];
    return json({ success: true, timestamp: new Date().toISOString(), data: buildSummary(missions, counts) });
  } catch {
    return json({ error: "Não foi possível consultar o banco do Wop." }, 502);
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequest(context: { request: Request; env: SummaryEnv }) {
  return summaryHandler(context.request, context.env);
}
