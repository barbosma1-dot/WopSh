// Integração Wop <- PO, Tarefa 11c: consome o feed contínuo do PO (identidade, nível, área, escopo, catálogo).
// Só servidor: a chave do PO (PO_SYNC_KEY) nunca vai ao navegador. Sem dependências: fetch direto na API REST do Supabase.
// A aplicação no banco é feita por RPCs service_role (wop_po_*); a service role é do PRÓPRIO Wop (nunca de outro app).
export interface PoSyncEnv {
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  PO_SUPABASE_URL?: string;
  PO_SUPABASE_ANON_KEY?: string;
  PO_SYNC_KEY?: string;
}
export interface Scope { role: string | null; regional: string | null; mission_id: string | null }
export interface PoSyncDb {
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: any; error: { message: string } | null }>;
  scope(userId: string): Promise<Scope | null>;
}
export interface PoSyncContext { userId: string; db: PoSyncDb }
export interface PoSyncOptions {
  force?: boolean; // ignora o limite de 60 s (só admin do Wop)
  full?: boolean;  // ressincronização total pelo snapshot (só admin do Wop)
}

const PAGE_LIMIT = 200;
const MAX_PAGES = 10;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function poSyncConfigured(env: PoSyncEnv): boolean {
  return !!(env.PO_SUPABASE_URL?.startsWith("https://") && env.PO_SUPABASE_ANON_KEY && env.PO_SYNC_KEY);
}

const wopUrl = (env: PoSyncEnv) => (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
const wopAnon = (env: PoSyncEnv) => env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "";

async function timedFetch(fetchImpl: typeof fetch, url: string, init: RequestInit, ms = 15000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetchImpl(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function poRpc(env: PoSyncEnv, fn: string, args: Record<string, unknown>, fetchImpl: typeof fetch): Promise<any> {
  const base = (env.PO_SUPABASE_URL as string).replace(/\/+$/, "");
  const res = await timedFetch(fetchImpl, `${base}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: env.PO_SUPABASE_ANON_KEY as string,
      Authorization: `Bearer ${env.PO_SUPABASE_ANON_KEY}`
    },
    body: JSON.stringify({ p_key: env.PO_SYNC_KEY, ...args })
  });
  if (!res.ok) throw new Error(`po_${res.status}`); // nunca repassar o corpo do PO ao navegador
  return await res.json();
}

// Banco do Wop com a service role (só no servidor).
export function wopServiceDb(env: PoSyncEnv, fetchImpl: typeof fetch = fetch): PoSyncDb | null {
  const url = wopUrl(env);
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  return {
    async rpc(fn, args) {
      try {
        const res = await timedFetch(fetchImpl, `${url}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(args) });
        const body: any = await res.json().catch(() => null);
        if (!res.ok) return { data: null, error: { message: String(body?.message || `http_${res.status}`) } };
        return { data: body, error: null };
      } catch {
        return { data: null, error: { message: "rede" } };
      }
    },
    async scope(userId) {
      if (!UUID_RE.test(userId)) return null;
      try {
        const res = await timedFetch(fetchImpl, `${url}/rest/v1/profiles?select=role,regional,mission_id&id=eq.${userId}&limit=1`, { headers });
        const rows: any = res.ok ? await res.json() : [];
        return Array.isArray(rows) && rows[0] ? rows[0] : null;
      } catch {
        return null;
      }
    }
  };
}

// Valida o JWT do chamador no próprio Supabase do Wop e devolve o id do usuário.
export async function authenticateCaller(
  authHeader: string | null,
  env: PoSyncEnv,
  fetchImpl: typeof fetch = fetch
): Promise<{ userId: string } | { status: number; error: string }> {
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return { status: 401, error: "Não autenticado." };
  if (!wopUrl(env) || !wopAnon(env)) return { status: 500, error: "Configuração do Supabase do Wop ausente no servidor." };
  try {
    const res = await timedFetch(fetchImpl, `${wopUrl(env)}/auth/v1/user`, { headers: { apikey: wopAnon(env), Authorization: `Bearer ${token}` } }, 10000);
    if (!res.ok) return { status: 401, error: "Sessão inválida." };
    const id = (await res.json())?.id;
    return id && UUID_RE.test(id) ? { userId: id } : { status: 401, error: "Sessão inválida." };
  } catch {
    return { status: 401, error: "Sessão inválida." };
  }
}

const sameScope = (a: Scope | null, b: Scope | null) =>
  !!a && !!b && a.role === b.role && a.regional === b.regional && a.mission_id === b.mission_id;

export async function poSync(
  ctx: PoSyncContext,
  env: PoSyncEnv,
  opts: PoSyncOptions = {},
  fetchImpl: typeof fetch = fetch
): Promise<{ status: number; body: any }> {
  if (!poSyncConfigured(env)) {
    return { status: 503, body: { error: "Sincronização com o PO não configurada.", configured: false } };
  }
  const before = await ctx.db.scope(ctx.userId);
  if (!before) return { status: 403, body: { error: "Perfil não encontrado." } };
  if ((opts.force || opts.full) && before.role !== "admin") {
    return { status: 403, body: { error: "Apenas o administrador pode forçar a sincronização." } };
  }

  const claim = await ctx.db.rpc("wop_po_sync_claim", { p_force: !!(opts.force || opts.full) });
  if (claim.error || !claim.data) return { status: 500, body: { error: "Sincronização indisponível." } };
  if (!claim.data.run) return { status: 200, body: { ok: true, skipped: claim.data.reason } };

  let mode = "changes";
  let cursor = Number(claim.data.cursor) || 0;
  const totals = { pages: 0, events: 0, catalog_changed: 0, users_changed: 0, errors: 0 };
  let failure: string | null = null;

  const runSnapshot = async () => {
    mode = "snapshot";
    const snap = await poRpc(env, "po_wop_snapshot_full", {}, fetchImpl);
    const applied = await ctx.db.rpc("wop_po_apply_snapshot", { p_snap: snap });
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
        const d = await poRpc(env, "po_wop_changes", { p_since: cursor, p_limit: PAGE_LIMIT }, fetchImpl);
        if (d?.full_resync_required) { await runSnapshot(); break; }
        if (!Array.isArray(d?.events)) throw new Error("resposta_invalida");
        totals.pages++;
        totals.events += d.events.length;
        const applied = await ctx.db.rpc("wop_po_apply_events", { p_events: d.events, p_next_cursor: Number(d.next_cursor) });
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
  await ctx.db.rpc("wop_po_sync_finish", { p_status: status, p_error: failure, p_mode: mode });
  if (failure) return { status: 502, body: { error: "Não foi possível sincronizar com o PO.", mode } };

  const after = await ctx.db.scope(ctx.userId);
  return {
    status: 200,
    body: { ok: status === "ok", status, mode, cursor, ...totals, me_changed: before && after ? !sameScope(before, after) : false }
  };
}
