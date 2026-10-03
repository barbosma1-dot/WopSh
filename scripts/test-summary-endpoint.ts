// Rodar: npx tsx scripts/test-summary-endpoint.ts
// Testa o endpoint /api/reports/summary de verdade (com o banco simulado por fetch).
import assert from "node:assert/strict";
import { summaryHandler, buildSummary, onRequest } from "../functions/api/reports/summary";

const BASE = "https://wop-test.supabase.co";
const ENV = { VITE_SUPABASE_URL: BASE, VITE_SUPABASE_ANON_KEY: "anon-key" };
const GOOD_KEY = "a".repeat(64);

const rpcPayload = {
  missions: [
    { id: "m-sp", name: "São Paulo" },
    { id: "m-fz", name: "Fortaleza" },
    { id: "m-rj", name: "Rio de Janeiro" }
  ],
  counts: [
    { mission_id: "m-fz", type: "obra", status: "frequente", n: 2 },
    { mission_id: "m-fz", type: "obra", status: "oscilante", n: 1 },
    { mission_id: "m-fz", type: "membro da comunidade", status: "frequente", n: 1 },
    { mission_id: "m-fz", type: "membro da comunidade", status: "ausente", n: 1 },
    { mission_id: "m-fz", type: "postulante", status: "frequente", n: 1 },
    { mission_id: "m-sp", type: "obra", status: "frequente", n: 1 },
    { mission_id: "m-sp", type: "postulante", status: "oscilante", n: 1 },
    { mission_id: "m-sp", type: "postulante", status: "desligado", n: 1 },
    { mission_id: "m-sp", type: "CV", status: "frequente", n: 1 },
    { mission_id: null, type: "obra", status: "frequente", n: 1 },
    { mission_id: "id-que-nao-existe", type: "obra", status: "ausente", n: 1 }
  ]
};

type Call = { url: string; init: any };
function fakeFetch(handler: (c: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const f = (async (url: any, init: any) => { const c = { url: String(url), init }; calls.push(c); return handler(c); }) as typeof fetch;
  return { f, calls };
}
const okRpc = (c: Call) => {
  const body = JSON.parse(c.init.body);
  if (body.p_key !== GOOD_KEY) return new Response("{}", { status: 403 });
  return new Response(JSON.stringify(rpcPayload), { status: 200 });
};
const get = (token?: string, method = "GET") =>
  new Request("https://wop.example/api/reports/summary", { method, headers: token ? { Authorization: `Bearer ${token}` } : {} });

let n = 0;
const t = async (name: string, fn: () => Promise<void> | void) => { await fn(); n++; console.log("ok -", name); };

(async () => {
  await t("chave certa: 200 com o relatório agregado (formato antigo preservado)", async () => {
    const { f, calls } = fakeFetch(okRpc);
    const res = await summaryHandler(get(GOOD_KEY), ENV, f);
    assert.equal(res.status, 200);
    const j: any = await res.json();
    assert.equal(j.success, true); assert.ok(j.timestamp);
    assert.deepEqual(j.data.map((m: any) => m.missionName), ["Fortaleza", "Rio de Janeiro", "São Paulo", "Sem Missão"]);
    const fz = j.data[0];
    assert.equal(fz.totalMembers, 6);
    assert.deepEqual(fz.byType, { obra: 3, CAL: 1, CV: 2 });
    assert.deepEqual(fz.byStatus, { frequente: 4, flutuante: 1, evadido: 1, desligado: 0 });
    assert.deepEqual(fz.details.CV, { frequente: 1, flutuante: 0, evadido: 1, desligado: 0 });
    assert.equal(j.data[1].totalMembers, 0);                       // missão vazia aparece
    assert.equal(j.data[3].totalMembers, 2);                        // sem missão + id desconhecido
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${BASE}/rest/v1/rpc/wop_report_summary`);
  });
  await t("só a anon key vai nos cabeçalhos do banco; a chave de relatório vai só no corpo", async () => {
    const { f, calls } = fakeFetch(okRpc);
    await summaryHandler(get(GOOD_KEY), ENV, f);
    const h = calls[0].init.headers;
    assert.equal(h.apikey, "anon-key"); assert.equal(h.Authorization, "Bearer anon-key");
    assert.ok(!JSON.stringify(h).includes(GOOD_KEY));
    assert.deepEqual(JSON.parse(calls[0].init.body), { p_key: GOOD_KEY });
  });
  await t("sem Authorization: 401 e o banco nem é consultado", async () => {
    const { f, calls } = fakeFetch(okRpc);
    assert.equal((await summaryHandler(get(), ENV, f)).status, 401);
    assert.equal(calls.length, 0);
  });
  await t("chave errada: 401 sem vazar nada", async () => {
    const { f } = fakeFetch(okRpc);
    const res = await summaryHandler(get("b".repeat(64)), ENV, f);
    assert.equal(res.status, 401);
    const txt = await res.text(); assert.ok(!txt.includes("São Paulo") && !txt.includes("b".repeat(64)));
  });
  await t("a service role como Bearer NÃO dá acesso (é só mais uma chave desconhecida)", async () => {
    const { f } = fakeFetch(okRpc);
    assert.equal((await summaryHandler(get("eyJ" + "x".repeat(150)), { ...ENV, SUPABASE_SERVICE_ROLE_KEY: "eyJ" + "x".repeat(150) } as any, f)).status, 401);
  });
  await t("token gigante é recusado sem consultar o banco", async () => {
    const { f, calls } = fakeFetch(okRpc);
    assert.equal((await summaryHandler(get("z".repeat(500)), ENV, f)).status, 401);
    assert.equal(calls.length, 0);
  });
  await t("sem CORS aberto e com no-store; OPTIONS/POST dão 405", async () => {
    const { f } = fakeFetch(okRpc);
    const res = await summaryHandler(get(GOOD_KEY), ENV, f);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal((await summaryHandler(get(GOOD_KEY, "OPTIONS"), ENV, f)).status, 405);
    assert.equal((await summaryHandler(get(GOOD_KEY, "POST"), ENV, f)).status, 405);
  });
  await t("sem configuração do Supabase: 503", async () => {
    const { f } = fakeFetch(okRpc);
    assert.equal((await summaryHandler(get(GOOD_KEY), {}, f)).status, 503);
    assert.equal((await summaryHandler(get(GOOD_KEY), { VITE_SUPABASE_URL: "http://inseguro", VITE_SUPABASE_ANON_KEY: "a" }, f)).status, 503);
  });
  await t("RPC ainda não criada (404): 503; erro do banco (500) e rede fora: 502", async () => {
    assert.equal((await summaryHandler(get(GOOD_KEY), ENV, fakeFetch(() => new Response("{}", { status: 404 })).f)).status, 503);
    assert.equal((await summaryHandler(get(GOOD_KEY), ENV, fakeFetch(() => new Response("{}", { status: 500 })).f)).status, 502);
    assert.equal((await summaryHandler(get(GOOD_KEY), ENV, fakeFetch(() => { throw new TypeError("rede"); }).f)).status, 502);
  });
  await t("resposta malformada do banco não derruba: relatório vazio", async () => {
    const res = await summaryHandler(get(GOOD_KEY), ENV, fakeFetch(() => new Response(JSON.stringify({ x: 1 }), { status: 200 })).f);
    assert.equal(res.status, 200); assert.deepEqual(((await res.json()) as any).data, []);
  });
  await t("onRequest (Cloudflare) usa o mesmo núcleo", async () => {
    const res = await onRequest({ request: get(), env: ENV });
    assert.equal(res.status, 401);
  });
  await t("buildSummary: contagens com n=0 ou inválidas são ignoradas", () => {
    const out = buildSummary([{ id: "a", name: "A" }], [{ mission_id: "a", type: "obra", status: "frequente", n: 0 }, { mission_id: "a", type: "obra", status: "frequente", n: NaN as any }]);
    assert.equal(out[0].totalMembers, 0);
  });
  console.log(`\n${n} cenários OK`);
})().catch((e) => { console.error("FALHOU:", e); process.exit(1); });
