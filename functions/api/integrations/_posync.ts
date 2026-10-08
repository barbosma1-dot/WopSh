// Integração PA <- PO (Tarefa 11b) e PA <- Wop (Tarefa 15 / T5a): consome o feed contínuo de identidade, nível, área, escopo e catálogo.
// A fonte é escolhida por PA_SYNC_SOURCE (po | wop; ausente = po). Só servidor: as chaves (PO_SYNC_KEY, WOP_SYNC_KEY) nunca vão ao navegador. Núcleo único usado pela Function
// (Cloudflare) e pelo Express (dev). A aplicação no banco é feita por RPCs service_role (pa_po_*).
import type { SupabaseClient } from "@supabase/supabase-js";

export interface PoSyncEnv {
  PO_SUPABASE_URL?: string;
  PO_SUPABASE_ANON_KEY?: string;
  PO_SYNC_KEY?: string;
  PA_SYNC_SOURCE?: string;      // "po" (padrão) ou "wop"
  WOP_SUPABASE_URL?: string;
  WOP_SUPABASE_ANON_KEY?: string;
  WOP_SYNC_KEY?: string;
}
export type SyncSource = "po" | "wop";
export interface PoSyncContext {
  userId: string;
  admin: SupabaseClient;
}
export interface PoSyncOptions {
  force?: boolean; // ignora o limite de 60 s (só admin do PA)
  full?: boolean;  // ressincronização total pelo snapshot (só admin do PA)
  dry?: boolean;   // simulação (só fonte wop e admin do PA): aplica o snapshot numa subtransação e desfaz
}

const PAGE_LIMIT = 200;
const MAX_PAGES = 10;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function syncSource(env: PoSyncEnv): SyncSource {
  return String(env.PA_SYNC_SOURCE || "").trim().toLowerCase() === "wop" ? "wop" : "po";
}

function configuredFor(env: PoSyncEnv, source: SyncSource): boolean {
  if (source === "wop") {
    return !!(env.WOP_SUPABASE_URL?.startsWith("https://") && env.WOP_SUPABASE_ANON_KEY && env.WOP_SYNC_KEY);
  }
  return !!(env.PO_SUPABASE_URL?.startsWith("https://") && env.PO_SUPABASE_ANON_KEY && env.PO_SYNC_KEY);
}

export function poSyncConfigured(env: PoSyncEnv): boolean {
  return configuredFor(env, syncSource(env));
}

// Nomes das RPCs por fonte. O feed do Wop usa os wrappers wop_pa_* (chave de app "pa"); o do PO, po_pa_*.
const FEED = {
  po:  { changes: "po_pa_changes",  snapshot: "po_pa_snapshot_full",  claim: "pa_po_sync_claim",  events: "pa_po_apply_events",  apply: "pa_po_apply_snapshot" },
  wop: { changes: "wop_pa_changes", snapshot: "wop_pa_snapshot_full", claim: "pa_wop_sync_claim", events: "pa_wop_apply_events", apply: "pa_wop_apply_snapshot" }
} as const;

async function poRpc(
  env: PoSyncEnv,
  source: SyncSource,
  fn: string,
  args: Record<string, unknown>,
  fetchImpl: typeof fetch
): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const url = (source === "wop" ? env.WOP_SUPABASE_URL : env.PO_SUPABASE_URL) as string;
    const anon = (source === "wop" ? env.WOP_SUPABASE_ANON_KEY : env.PO_SUPABASE_ANON_KEY) as string;
    const key = source === "wop" ? env.WOP_SYNC_KEY : env.PO_SYNC_KEY;
    const base = url.replace(/\/+$/, "");
    const res = await fetchImpl(`${base}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: anon,
        Authorization: `Bearer ${anon}`
      },
      body: JSON.stringify({ p_key: key, ...args }),
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`${source}_${res.status}`); // nunca repassar o corpo da fonte ao navegador
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function callerScope(admin: SupabaseClient, userId: string) {
  if (!UUID_RE.test(userId)) return null;
  const { data } = await admin
    .from("users")
    .select("role, regional_id, mission_id, sector_id")
    .or(`id.eq.${userId},auth_id.eq.${userId}`)
    .limit(1);
  return data && data[0] ? data[0] : null;
}

const sameScope = (a: any, b: any) =>
  !!a && !!b && a.role === b.role && a.regional_id === b.regional_id && a.mission_id === b.mission_id && a.sector_id === b.sector_id;

export async function poSync(
  ctx: PoSyncContext,
  env: PoSyncEnv,
  opts: PoSyncOptions = {},
  fetchImpl: typeof fetch = fetch
): Promise<{ status: number; body: any }> {
  // a simulação sempre olha o Wop, mesmo com PA_SYNC_SOURCE=po (assim dá para simular ANTES de trocar a fonte)
  const source: SyncSource = opts.dry ? "wop" : syncSource(env);
  const F = FEED[source];
  if (!configuredFor(env, source)) {
    return { status: 503, body: { error: `Sincronização com o ${source === "wop" ? "Wop" : "PO"} não configurada.`, configured: false, source } };
  }
  const before = await callerScope(ctx.admin, ctx.userId);
  if ((opts.force || opts.full || opts.dry) && before?.role !== "admin") {
    return { status: 403, body: { error: "Apenas o administrador pode forçar a sincronização." } };
  }

  if (opts.dry) {
    try {
      const snap = await poRpc(env, source, F.snapshot, {}, fetchImpl);
      const sim = await ctx.admin.rpc("pa_wop_dry_run", { p_snap: snap });
      if (sim.error) throw new Error(`dry_run:${sim.error.message}`.slice(0, 120));
      return { status: 200, body: { ok: true, source, ...sim.data } };
    } catch {
      return { status: 502, body: { error: "Não foi possível simular a sincronização com o Wop.", source } };
    }
  }

  const claim = await ctx.admin.rpc(F.claim, { p_force: !!(opts.force || opts.full) });
  if (claim.error || !claim.data) return { status: 500, body: { error: "Sincronização indisponível." } };
  if (!claim.data.run) return { status: 200, body: { ok: true, skipped: claim.data.reason } };

  let mode = "changes";
  let cursor = Number(claim.data.cursor) || 0;
  const totals = { pages: 0, events: 0, catalog_changed: 0, users_changed: 0, errors: 0 };
  let failure: string | null = null;

  const runSnapshot = async () => {
    mode = "snapshot";
    const snap = await poRpc(env, source, F.snapshot, {}, fetchImpl);
    const applied = await ctx.admin.rpc(F.apply, { p_snap: snap });
    if (applied.error) throw new Error(`apply_snapshot:${applied.error.message}`.slice(0, 120));
    totals.catalog_changed += applied.data?.catalog_changed ?? 0;
    totals.users_changed += applied.data?.users_changed ?? 0;
    totals.errors += applied.data?.errors ?? 0;
    cursor = Number(snap?.cursor) || cursor;
  };

  try {
    if (opts.full || !claim.data.has_snapshot) {
      await runSnapshot();
    } else {
      for (let page = 0; page < MAX_PAGES; page++) {
        const d = await poRpc(env, source, F.changes, { p_since: cursor, p_limit: PAGE_LIMIT }, fetchImpl);
        if (d?.full_resync_required) { await runSnapshot(); break; }
        if (!Array.isArray(d?.events)) throw new Error("resposta_invalida");
        totals.pages++;
        totals.events += d.events.length;
        const applied = await ctx.admin.rpc(F.events, { p_events: d.events, p_next_cursor: Number(d.next_cursor) });
        if (applied.error) throw new Error(`apply_events:${applied.error.message}`.slice(0, 120));
        totals.catalog_changed += applied.data?.catalog_changed ?? 0;
        totals.users_changed += applied.data?.users_changed ?? 0;
        if ((applied.data?.errors ?? 0) > 0) { totals.errors += applied.data.errors; break; } // cursor não avançou
        cursor = Number(d.next_cursor) || cursor;
        if (!d.has_more) break;
      }
    }
  } catch (e: any) {
    failure = String(e?.message || "erro").slice(0, 120);
  }

  const status = failure ? "erro" : totals.errors > 0 ? "parcial" : "ok";
  await ctx.admin.rpc("pa_po_sync_finish", { p_status: status, p_error: failure, p_mode: mode });
  if (failure) return { status: 502, body: { error: `Não foi possível sincronizar com o ${source === "wop" ? "Wop" : "PO"}.`, mode, source } };

  const after = await callerScope(ctx.admin, ctx.userId);
  return {
    status: 200,
    body: { ok: status === "ok", status, mode, source, cursor, ...totals, me_changed: before && after ? !sameScope(before, after) : false }
  };
}
