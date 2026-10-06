// Rodar: npx tsx scripts/posync.test.ts  (sem rede, sem banco: PO e Supabase simulados)
import assert from "node:assert/strict";
import { poSync, poSyncConfigured, authenticateCaller, type PoSyncDb } from "../functions/api/integrations/_posync";
import { shouldReloadAfterSync } from "../src/lib/poSyncReload";

let n = 0;
const t = async (name: string, fn: () => Promise<void> | void) => { await fn(); n++; console.log("ok -", name); };

const ENV = { PO_SUPABASE_URL: "https://po.example.co", PO_SUPABASE_ANON_KEY: "anon", PO_SYNC_KEY: "posk_x" };
const UID = "11111111-1111-4111-8111-111111111111";

function fakeDb(opts: { role?: string | null; claim?: any; apply?: any; applyError?: boolean } = {}) {
  const calls: Array<{ fn: string; args: any }> = [];
  let reads = 0;
  const db: PoSyncDb = {
    scope: async () => {
      reads++;
      if (opts.role === null) return null;
      return { role: opts.role === "changing" && reads > 1 ? "coordinator" : (opts.role === "changing" ? "member" : opts.role ?? "member"), regional: null, mission_id: null };
    },
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      if (fn === "wop_po_sync_claim") return { data: opts.claim ?? { run: true, cursor: 5, has_snapshot: true }, error: null };
      if (fn === "wop_po_apply_events" || fn === "wop_po_apply_snapshot") {
        if (opts.applyError) return { data: null, error: { message: "boom" } };
        return { data: opts.apply ?? { catalog_changed: 1, users_changed: 2, errors: 0 }, error: null };
      }
      return { data: null, error: null };
    }
  };
  return { db, calls };
}

const po = (pages: any[], log: string[] = []) => (async (url: any, init: any) => {
  const fn = String(url).split("/rpc/")[1];
  log.push(fn);
  const body = JSON.parse(init.body);
  assert.equal(body.p_key, "posk_x");
  assert.equal(init.headers.apikey, "anon");
  if (fn === "po_wop_snapshot_full") return new Response(JSON.stringify({ cursor: 42, users: [], catalog: { regionals: [] } }), { status: 200 });
  const p = pages.shift();
  if (p === "401") return new Response("{}", { status: 401 });
  return new Response(JSON.stringify(p), { status: 200 });
}) as unknown as typeof fetch;

await t("sem configuração: 503 e nenhuma chamada", async () => {
  assert.equal(poSyncConfigured({}), false);
  const { db, calls } = fakeDb();
  const r = await poSync({ userId: UID, db }, {}, {}, po([]));
  assert.equal(r.status, 503); assert.equal(calls.length, 0);
});

await t("perfil inexistente: 403 e nenhuma chamada", async () => {
  const { db, calls } = fakeDb({ role: null });
  const r = await poSync({ userId: UID, db }, ENV, {}, po([]));
  assert.equal(r.status, 403); assert.equal(calls.length, 0);
});

await t("force/full exigem admin do Wop", async () => {
  const { db, calls } = fakeDb({ role: "coordinator" });
  const r = await poSync({ userId: UID, db }, ENV, { force: true }, po([]));
  assert.equal(r.status, 403); assert.equal(calls.length, 0);
  const r2 = await poSync({ userId: UID, db }, ENV, { full: true }, po([]));
  assert.equal(r2.status, 403);
});

await t("claim recusado (recente): não chama o PO", async () => {
  const { db } = fakeDb({ claim: { run: false, reason: "recent" } });
  const log: string[] = [];
  const r = await poSync({ userId: UID, db }, ENV, {}, po([], log));
  assert.equal(r.status, 200); assert.equal(r.body.skipped, "recent"); assert.equal(log.length, 0);
});

await t("changes: pagina até has_more=false e aplica com o cursor", async () => {
  const { db, calls } = fakeDb();
  const log: string[] = [];
  const pages = [
    { full_resync_required: false, events: [{ cursor: 6 }], next_cursor: 6, has_more: true },
    { full_resync_required: false, events: [{ cursor: 7 }], next_cursor: 7, has_more: false }
  ];
  const r = await poSync({ userId: UID, db }, ENV, {}, po(pages, log));
  assert.equal(r.status, 200); assert.equal(r.body.ok, true); assert.equal(r.body.pages, 2); assert.equal(r.body.cursor, 7);
  assert.deepEqual(log, ["po_wop_changes", "po_wop_changes"]);
  assert.deepEqual(calls.filter(c => c.fn === "wop_po_apply_events").map(a => a.args.p_next_cursor), [6, 7]);
  assert.equal(calls.at(-1)!.fn, "wop_po_sync_finish"); assert.equal(calls.at(-1)!.args.p_status, "ok");
});

await t("primeira carga (sem snapshot) usa snapshot_full", async () => {
  const { db, calls } = fakeDb({ claim: { run: true, cursor: 0, has_snapshot: false } });
  const log: string[] = [];
  const r = await poSync({ userId: UID, db }, ENV, {}, po([], log));
  assert.equal(r.body.mode, "snapshot"); assert.deepEqual(log, ["po_wop_snapshot_full"]);
  assert.ok(calls.some(c => c.fn === "wop_po_apply_snapshot"));
});

await t("full_resync_required cai para snapshot", async () => {
  const { db } = fakeDb();
  const log: string[] = [];
  const r = await poSync({ userId: UID, db }, ENV, {}, po([{ full_resync_required: true, events: [], next_cursor: 9, has_more: false }], log));
  assert.equal(r.body.mode, "snapshot"); assert.deepEqual(log, ["po_wop_changes", "po_wop_snapshot_full"]);
});

await t("admin pode forçar e ressincronizar tudo", async () => {
  const { db, calls } = fakeDb({ role: "admin" });
  const log: string[] = [];
  const r = await poSync({ userId: UID, db }, ENV, { full: true }, po([], log));
  assert.equal(r.status, 200); assert.equal(r.body.mode, "snapshot");
  assert.equal(calls.find(c => c.fn === "wop_po_sync_claim")!.args.p_force, true);
});

await t("PO recusa a chave: 502 genérico, finish registra erro, sem vazar corpo", async () => {
  const { db, calls } = fakeDb();
  const r = await poSync({ userId: UID, db }, ENV, {}, po(["401"]));
  assert.equal(r.status, 502); assert.ok(!JSON.stringify(r.body).includes("401"));
  const fin = calls.at(-1)!; assert.equal(fin.fn, "wop_po_sync_finish"); assert.equal(fin.args.p_status, "erro");
});

await t("erro ao aplicar: 502 e finish erro (o cursor não avança no banco)", async () => {
  const { db, calls } = fakeDb({ applyError: true });
  const r = await poSync({ userId: UID, db }, ENV, {}, po([{ full_resync_required: false, events: [], next_cursor: 6, has_more: false }]));
  assert.equal(r.status, 502); assert.equal(calls.at(-1)!.args.p_status, "erro");
});

await t("erros por evento: status parcial e para de paginar", async () => {
  const { db } = fakeDb({ apply: { catalog_changed: 0, users_changed: 0, errors: 1 } });
  const log: string[] = [];
  const pages = [{ full_resync_required: false, events: [{ cursor: 6 }], next_cursor: 6, has_more: true }];
  const r = await poSync({ userId: UID, db }, ENV, {}, po(pages, log));
  assert.equal(r.body.status, "parcial"); assert.equal(log.length, 1);
});

await t("me_changed quando o próprio escopo muda", async () => {
  const { db } = fakeDb({ role: "changing" });
  const r = await poSync({ userId: UID, db }, ENV, {}, po([{ full_resync_required: false, events: [], next_cursor: 6, has_more: false }]));
  assert.equal(r.body.me_changed, true);
});

await t("autenticação do chamador: sem token, token inválido e válido", async () => {
  const E = { SUPABASE_URL: "https://wop.example.co", SUPABASE_ANON_KEY: "wanon" };
  assert.deepEqual(await authenticateCaller(null, E), { status: 401, error: "Não autenticado." });
  const bad = (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
  assert.equal((await authenticateCaller("Bearer x", E, bad) as any).status, 401);
  const ok = (async (u: any, init: any) => {
    assert.equal(String(u), "https://wop.example.co/auth/v1/user");
    assert.equal(init.headers.Authorization, "Bearer tok");
    return new Response(JSON.stringify({ id: UID }), { status: 200 });
  }) as unknown as typeof fetch;
  assert.deepEqual(await authenticateCaller("Bearer tok", E, ok), { userId: UID });
  const noId = (async () => new Response(JSON.stringify({ id: "nao-uuid" }), { status: 200 })) as unknown as typeof fetch;
  assert.equal((await authenticateCaller("Bearer tok", E, noId) as any).status, 401);
});

await t("recarregar uma vez só (anti-laço)", () => {
  const store: Record<string, string> = {};
  const st = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } };
  assert.equal(shouldReloadAfterSync({ me_changed: false }, st, 500000), false);
  assert.equal(shouldReloadAfterSync({ me_changed: true }, st, 500000), true);
  assert.equal(shouldReloadAfterSync({ me_changed: true }, st, 500001), false);
  assert.equal(shouldReloadAfterSync({ me_changed: true }, st, 700000), true);
});

console.log(`TESTES_OK ${n} testes`);
