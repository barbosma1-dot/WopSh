// Rodar: npx tsx posync.test.ts  (sem rede, sem banco: PO e Supabase simulados)
import assert from "node:assert/strict";
import { poSync, poSyncConfigured } from "./functions/api/integrations/_posync";
import { shouldReloadAfterSync } from "./src/lib/poSyncReload";

let n = 0;
const t = async (name: string, fn: () => Promise<void> | void) => { await fn(); n++; console.log("ok -", name); };

const ENV = { PO_SUPABASE_URL: "https://po.example.co", PO_SUPABASE_ANON_KEY: "anon", PO_SYNC_KEY: "posk_x" };
const UID = "11111111-1111-4111-8111-111111111111";

function fakeAdmin(opts: { role?: string; claim?: any; apply?: any; applyError?: boolean } = {}) {
  const calls: Array<{ fn: string; args: any }> = [];
  let userReads = 0;
  const admin: any = {
    from: () => ({ select: () => ({ or: () => ({ limit: async () => {
      userReads++;
      return { data: [{ role: opts.role ?? "user", regional_id: null, mission_id: userReads > 1 && opts.role === "changing" ? "m2" : "m1", sector_id: null }] };
    } }) }) }),
    rpc: async (fn: string, args: any) => {
      calls.push({ fn, args });
      if (fn === "pa_po_sync_claim" || fn === "pa_wop_sync_claim") return { data: opts.claim ?? { run: true, cursor: 5, has_snapshot: true }, error: null };
      if (["pa_po_apply_events","pa_po_apply_snapshot","pa_wop_apply_events","pa_wop_apply_snapshot"].includes(fn)) {
        if (opts.applyError) return { data: null, error: { message: "boom" } };
        return { data: opts.apply ?? { catalog_changed: 1, users_changed: 2, errors: 0 }, error: null };
      }
      return { data: null, error: null };
    }
  };
  return { admin, calls };
}

const po = (pages: any[], log: string[] = []) => async (url: any, init: any) => {
  const fn = String(url).split("/rpc/")[1];
  log.push(fn);
  const body = JSON.parse(init.body);
  assert.equal(body.p_key, "posk_x");
  assert.equal(init.headers.apikey, "anon");
  if (fn === "po_pa_snapshot_full") return new Response(JSON.stringify({ cursor: 42, users: [], catalog: { regionals: [] } }), { status: 200 });
  const p = pages.shift();
  if (p === "401") return new Response("{}", { status: 401 });
  return new Response(JSON.stringify(p), { status: 200 });
};

await t("sem configuração: 503 e nenhuma chamada", async () => {
  assert.equal(poSyncConfigured({}), false);
  const { admin, calls } = fakeAdmin();
  const r = await poSync({ userId: UID, admin }, {}, {}, po([]));
  assert.equal(r.status, 503); assert.equal(calls.length, 0);
});

await t("force/full exigem admin do PA", async () => {
  const { admin, calls } = fakeAdmin({ role: "user" });
  const r = await poSync({ userId: UID, admin }, ENV, { force: true }, po([]));
  assert.equal(r.status, 403); assert.equal(calls.length, 0);
});

await t("claim recusado (recente): não chama o PO", async () => {
  const { admin } = fakeAdmin({ claim: { run: false, reason: "recent" } });
  const log: string[] = [];
  const r = await poSync({ userId: UID, admin }, ENV, {}, po([], log));
  assert.equal(r.status, 200); assert.equal(r.body.skipped, "recent"); assert.equal(log.length, 0);
});

await t("changes: pagina até has_more=false e aplica com o cursor", async () => {
  const { admin, calls } = fakeAdmin();
  const log: string[] = [];
  const pages = [
    { full_resync_required: false, events: [{ cursor: 6 }], next_cursor: 6, has_more: true },
    { full_resync_required: false, events: [{ cursor: 7 }], next_cursor: 7, has_more: false }
  ];
  const r = await poSync({ userId: UID, admin }, ENV, {}, po(pages, log));
  assert.equal(r.status, 200); assert.equal(r.body.ok, true); assert.equal(r.body.pages, 2); assert.equal(r.body.cursor, 7);
  assert.deepEqual(log, ["po_pa_changes", "po_pa_changes"]);
  const applies = calls.filter(c => c.fn === "pa_po_apply_events");
  assert.deepEqual(applies.map(a => a.args.p_next_cursor), [6, 7]);
  assert.equal(calls.at(-1)!.fn, "pa_po_sync_finish"); assert.equal(calls.at(-1)!.args.p_status, "ok");
});

await t("primeira carga (sem snapshot) usa snapshot_full", async () => {
  const { admin, calls } = fakeAdmin({ claim: { run: true, cursor: 0, has_snapshot: false } });
  const log: string[] = [];
  const r = await poSync({ userId: UID, admin }, ENV, {}, po([], log));
  assert.equal(r.body.mode, "snapshot"); assert.deepEqual(log, ["po_pa_snapshot_full"]);
  assert.ok(calls.some(c => c.fn === "pa_po_apply_snapshot"));
});

await t("full_resync_required cai para snapshot", async () => {
  const { admin } = fakeAdmin();
  const log: string[] = [];
  const r = await poSync({ userId: UID, admin }, ENV, {}, po([{ full_resync_required: true, events: [], next_cursor: 9, has_more: false }], log));
  assert.equal(r.body.mode, "snapshot"); assert.deepEqual(log, ["po_pa_changes", "po_pa_snapshot_full"]);
});

await t("PO recusa a chave: 502 genérico, finish registra erro, sem vazar corpo", async () => {
  const { admin, calls } = fakeAdmin();
  const r = await poSync({ userId: UID, admin }, ENV, {}, po(["401"]));
  assert.equal(r.status, 502); assert.ok(!JSON.stringify(r.body).includes("401"));
  const fin = calls.at(-1)!; assert.equal(fin.fn, "pa_po_sync_finish"); assert.equal(fin.args.p_status, "erro");
});

await t("erro ao aplicar: 502 e finish erro (o cursor não avança no banco)", async () => {
  const { admin, calls } = fakeAdmin({ applyError: true });
  const r = await poSync({ userId: UID, admin }, ENV, {}, po([{ full_resync_required: false, events: [], next_cursor: 6, has_more: false }]));
  assert.equal(r.status, 502); assert.equal(calls.at(-1)!.args.p_status, "erro");
});

await t("erros por evento: status parcial e para de paginar", async () => {
  const { admin } = fakeAdmin({ apply: { catalog_changed: 0, users_changed: 0, errors: 1 } });
  const log: string[] = [];
  const pages = [{ full_resync_required: false, events: [{ cursor: 6 }], next_cursor: 6, has_more: true }];
  const r = await poSync({ userId: UID, admin }, ENV, {}, po(pages, log));
  assert.equal(r.body.status, "parcial"); assert.equal(log.length, 1);
});

await t("me_changed quando o próprio escopo muda", async () => {
  const { admin } = fakeAdmin({ role: "changing" });
  const r = await poSync({ userId: UID, admin }, ENV, {}, po([{ full_resync_required: false, events: [], next_cursor: 6, has_more: false }]));
  assert.equal(r.body.me_changed, true);
});

await t("recarregar uma vez só (anti-laço)", () => {
  const store: Record<string, string> = {};
  const st = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } };
  assert.equal(shouldReloadAfterSync({ me_changed: false }, st, 500000), false);
  assert.equal(shouldReloadAfterSync({ me_changed: true }, st, 500000), true);
  assert.equal(shouldReloadAfterSync({ me_changed: true }, st, 500001), false);
  assert.equal(shouldReloadAfterSync({ me_changed: true }, st, 700000), true);
});


// ---------- T5a: fonte Wop ----------
const ENVW = { PA_SYNC_SOURCE: "wop", WOP_SUPABASE_URL: "https://wop.example.co", WOP_SUPABASE_ANON_KEY: "anonw", WOP_SYNC_KEY: "wopk_x" };
const wop = (pages: any[], log: string[] = [], urls: string[] = []) => async (url: any, init: any) => {
  const fn = String(url).split("/rpc/")[1];
  log.push(fn); urls.push(String(url));
  const body = JSON.parse(init.body);
  assert.equal(body.p_key, "wopk_x");
  assert.equal(init.headers.apikey, "anonw");
  if (fn === "wop_pa_snapshot_full") return new Response(JSON.stringify({ cursor: 50, users: [], catalog: { regionals: [], missions: [], sectors: [] } }), { status: 200 });
  const p = pages.shift();
  if (p === "401") return new Response("{}", { status: 401 });
  return new Response(JSON.stringify(p), { status: 200 });
};

await t("wop: sem variáveis do Wop = não configurado (mesmo com as do PO)", async () => {
  assert.equal(poSyncConfigured({ ...ENV, PA_SYNC_SOURCE: "wop" }), false);
  assert.equal(poSyncConfigured(ENVW), true);
  const { admin, calls } = fakeAdmin();
  const r = await poSync({ userId: UID, admin }, { ...ENV, PA_SYNC_SOURCE: "wop" }, {}, wop([]));
  assert.equal(r.status, 503); assert.equal(calls.length, 0);
});

await t("sem PA_SYNC_SOURCE continua no PO (nada muda)", async () => {
  assert.equal(poSyncConfigured(ENV), true);
  const { admin, calls } = fakeAdmin();
  const log: string[] = [];
  await poSync({ userId: UID, admin }, ENV, {}, po([{ full_resync_required: false, events: [], next_cursor: 6, has_more: false }], log));
  assert.deepEqual(log, ["po_pa_changes"]);
  assert.ok(calls.some(c => c.fn === "pa_po_sync_claim") && !calls.some(c => c.fn.startsWith("pa_wop_")));
});

await t("wop: changes usa wop_pa_changes, pa_wop_* e a URL/chave do Wop", async () => {
  const { admin, calls } = fakeAdmin();
  const log: string[] = []; const urls: string[] = [];
  const pages = [
    { full_resync_required: false, events: [{ type: "user", seq: 6 }], next_cursor: 6, has_more: true },
    { full_resync_required: false, events: [{ type: "catalog", seq: 7 }], next_cursor: 7, has_more: false }
  ];
  const r = await poSync({ userId: UID, admin }, ENVW, {}, wop(pages, log, urls));
  assert.equal(r.status, 200); assert.equal(r.body.ok, true); assert.equal(r.body.source, "wop"); assert.equal(r.body.cursor, 7);
  assert.deepEqual(log, ["wop_pa_changes", "wop_pa_changes"]);
  assert.ok(urls.every(u => u.startsWith("https://wop.example.co/rest/v1/rpc/")));
  assert.equal(calls[0].fn, "pa_wop_sync_claim");
  assert.deepEqual(calls.filter(c => c.fn === "pa_wop_apply_events").map(a => a.args.p_next_cursor), [6, 7]);
  assert.ok(!calls.some(c => c.fn === "pa_po_apply_events" || c.fn === "pa_po_sync_claim"));
  assert.equal(calls.at(-1)!.fn, "pa_po_sync_finish"); assert.equal(calls.at(-1)!.args.p_status, "ok");
});

await t("wop: primeira carga e full_resync_required usam wop_pa_snapshot_full", async () => {
  let { admin, calls } = fakeAdmin({ claim: { run: true, cursor: 0, has_snapshot: false } });
  let log: string[] = [];
  let r = await poSync({ userId: UID, admin }, ENVW, {}, wop([], log));
  assert.equal(r.body.mode, "snapshot"); assert.deepEqual(log, ["wop_pa_snapshot_full"]);
  assert.ok(calls.some(c => c.fn === "pa_wop_apply_snapshot"));
  ({ admin, calls } = fakeAdmin()); log = [];
  r = await poSync({ userId: UID, admin }, ENVW, {}, wop([{ full_resync_required: true, events: [], next_cursor: 9, has_more: false }], log));
  assert.equal(r.body.mode, "snapshot"); assert.deepEqual(log, ["wop_pa_changes", "wop_pa_snapshot_full"]);
});

await t("wop: chave recusada = 502 genérico e finish com erro; erro por evento = parcial", async () => {
  let { admin, calls } = fakeAdmin();
  let r = await poSync({ userId: UID, admin }, ENVW, {}, wop(["401"]));
  assert.equal(r.status, 502); assert.ok(!JSON.stringify(r.body).includes("401"));
  assert.equal(calls.at(-1)!.args.p_status, "erro");
  ({ admin } = fakeAdmin({ apply: { catalog_changed: 0, users_changed: 0, errors: 1 } }));
  const log: string[] = [];
  r = await poSync({ userId: UID, admin }, ENVW, {}, wop([{ full_resync_required: false, events: [{ seq: 6 }], next_cursor: 6, has_more: true }], log));
  assert.equal(r.body.status, "parcial"); assert.equal(log.length, 1);
});

await t("wop: simulação só para admin, exige variáveis do Wop, funciona com PA_SYNC_SOURCE=po, sem claim e sem avançar cursor", async () => {
  let { admin, calls } = fakeAdmin({ role: "user" });
  let r = await poSync({ userId: UID, admin }, ENVW, { dry: true }, wop([]));
  assert.equal(r.status, 403); assert.equal(calls.length, 0);
  ({ admin, calls } = fakeAdmin({ role: "admin" }));
  r = await poSync({ userId: UID, admin }, ENV, { dry: true }, po([]));
  assert.equal(r.status, 503); assert.equal(calls.length, 0);   // simulação exige as variáveis do Wop
  const log: string[] = [];
  ({ admin, calls } = fakeAdmin({ role: "admin" }));
  (admin as any).rpc = async (fn: string, args: any) => { calls.push({ fn, args }); return { data: { dry_run: true, users: { changed: 2, demoted: 1 } }, error: null }; };
  r = await poSync({ userId: UID, admin }, { ...ENVW, PA_SYNC_SOURCE: "po" }, { dry: true }, wop([], log));
  assert.equal(r.status, 200); assert.equal(r.body.dry_run, true); assert.equal(r.body.source, "wop");
  assert.deepEqual(log, ["wop_pa_snapshot_full"]);
  assert.deepEqual(calls.map(c => c.fn), ["pa_wop_dry_run"]);
});

console.log(`TESTES_OK ${n} testes`);
