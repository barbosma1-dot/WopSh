// Rodar: npx tsx scripts/pwa.test.ts
// Regressão principal: todo arquivo citado pelo manifest, pelo index.html e pelo sw.js
// precisa existir em public/ (o que não está em public/ NÃO vai para o deploy, e o
// _redirects devolve index.html no lugar — foi isso que impedia a instalação do app).
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

let n = 0;
const out: Promise<void>[] = [];
const t = (name: string, fn: () => void | Promise<void>) => { out.push((async () => { await fn(); n++; console.log("ok -", name); })()); };
const pngSize = (f: string) => { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const inPublic = (p: string) => fs.existsSync("public" + p.split("?")[0]);

const man = JSON.parse(fs.readFileSync("public/manifest.webmanifest", "utf8"));
const html = fs.readFileSync("index.html", "utf8");
const swSrc = fs.readFileSync("public/sw.js", "utf8");

t("manifest e sw.js estão em public/ (e não ficaram soltos na raiz)", () => {
  assert.ok(fs.existsSync("public/manifest.webmanifest") && fs.existsSync("public/sw.js"));
  assert.ok(!fs.existsSync("manifest.webmanifest") && !fs.existsSync("sw.js"));
});
t("todo ícone do manifest existe em public/ com o tamanho declarado", () => {
  for (const i of man.icons) {
    assert.ok(inPublic(i.src), `ausente: ${i.src}`);
    const [w, h] = pngSize("public" + i.src);
    assert.equal(`${w}x${h}`, i.sizes, i.src);
  }
});
t("manifest: 192/512 'any' + 192/512 'maskable' separados, id/scope/start_url, sem URL externa", () => {
  const has = (s: string, p: string) => man.icons.some((i: any) => i.sizes === s && i.purpose === p);
  assert.ok(has("192x192", "any") && has("512x512", "any") && has("192x192", "maskable") && has("512x512", "maskable"));
  assert.equal(man.start_url, "/"); assert.equal(man.scope, "/"); assert.equal(man.id, "/");
  assert.equal(man.display, "standalone"); assert.equal(man.theme_color, "#581c91");
  assert.ok(man.name && man.short_name && !/https?:\/\//.test(JSON.stringify(man)));
});
t("index.html: todo href/src local existe em public/ (exceto o módulo /src/main.tsx)", () => {
  const refs = [...html.matchAll(/(?:href|src)="(\/[^"]*)"/g)].map((m) => m[1]).filter((p) => p !== "/src/main.tsx");
  assert.ok(refs.includes("/manifest.webmanifest"));
  for (const r of refs) assert.ok(inPublic(r), `ausente: ${r}`);
});
t("sw.js: tudo que ele pré-guarda existe em public/", () => {
  const list = [...swSrc.matchAll(/'(\/[^']+\.(?:png|webp|webmanifest))'/g)].map((m) => m[1]);
  assert.ok(list.length >= 3);
  for (const r of list) assert.ok(inPublic(r), `ausente: ${r}`);
});
t("index.html não registra SW inline", () => { assert.ok(!/serviceWorker/.test(html)); });

// ---------- sw.js em ambiente simulado ----------
const ORIGIN = "https://wop.example.org";
function makeSw(opts: { online?: boolean } = {}) {
  const store = new Map<string, Map<string, any>>();
  const listeners: Record<string, Function> = {};
  const state = { online: opts.online ?? true };
  const mkRes = (body: string, ct = "text/plain", status = 200) => {
    const r: any = new Response(body, { status, headers: { "content-type": ct } });
    Object.defineProperty(r, "type", { value: "basic" });
    return r;
  };
  const cacheApi = {
    keys: async () => [...store.keys()],
    delete: async (k: string) => store.delete(k),
    open: async (name: string) => {
      if (!store.has(name)) store.set(name, new Map());
      const m = store.get(name)!;
      const key = (x: any) => (typeof x === "string" ? new URL(x, ORIGIN).href : x.url);
      return {
        match: async (x: any) => { const h = m.get(key(x)); return h ? h.clone() : undefined; },
        put: async (x: any, r: any) => { m.set(key(x), r); },
        add: async (x: any) => { m.set(key(x), mkRes("x", "image/png")); },
      };
    },
  };
  const self: any = { location: { origin: ORIGIN }, addEventListener: (ev: string, fn: Function) => { listeners[ev] = fn; }, skipWaiting: () => Promise.resolve(), clients: { claim: async () => {} } };
  const ctx = vm.createContext({
    self, caches: cacheApi, URL, Response, Promise, console,
    fetch: async (req: any) => {
      const u = typeof req === "string" ? req : req.url;
      if (!state.online) throw new TypeError("offline");
      const p = new URL(u).pathname;
      if (p.startsWith("/assets/missing")) return mkRes("<html>spa</html>", "text/html");
      if (p.endsWith(".js")) return mkRes("js", "text/javascript");
      return mkRes("<html>app</html>", "text/html");
    },
  });
  vm.runInContext(swSrc, ctx);
  const dispatchFetch = async (url: string, o: { method?: string; mode?: string } = {}) => {
    let responded: Promise<any> | null = null;
    const ev = { request: { url, method: o.method ?? "GET", mode: o.mode ?? "no-cors", clone() { return this; } }, respondWith: (p: any) => { responded = Promise.resolve(p); } };
    listeners.fetch(ev);
    return responded ? await responded : null;
  };
  const wait = async (fn: Function, ev: any) => { let p: any; ev.waitUntil = (x: any) => { p = x; }; fn(ev); await p; };
  return { listeners, state, store, dispatchFetch, wait };
}

t("sw: /api/*, POST e outra origem (Supabase) passam direto, sem cache", async () => {
  const s = makeSw();
  assert.equal(await s.dispatchFetch(`${ORIGIN}/api/reports/summary`), null);
  assert.equal(await s.dispatchFetch(`${ORIGIN}/assets/a.js`, { method: "POST" }), null);
  assert.equal(await s.dispatchFetch("https://abc.supabase.co/rest/v1/members"), null);
  for (const m of s.store.values()) for (const k of m.keys()) assert.ok(!k.includes("/api/") && !k.includes("supabase"));
});
t("sw: navegação online guarda o casco; offline serve o casco; sem casco devolve 503", async () => {
  const s = makeSw();
  assert.equal(await (await s.dispatchFetch(`${ORIGIN}/`, { mode: "navigate" })).text(), "<html>app</html>");
  await new Promise((r) => setTimeout(r, 5));
  s.state.online = false;
  assert.equal(await (await s.dispatchFetch(`${ORIGIN}/grupos`, { mode: "navigate" })).text(), "<html>app</html>");
  const s2 = makeSw({ online: false });
  assert.equal((await s2.dispatchFetch(`${ORIGIN}/`, { mode: "navigate" })).status, 503);
});
t("sw: /assets/ vai ao cache e serve offline; HTML do fallback de SPA não é guardado", async () => {
  const s = makeSw();
  await s.dispatchFetch(`${ORIGIN}/assets/index-abc.js`);
  await new Promise((r) => setTimeout(r, 5));
  s.state.online = false;
  assert.equal(await (await s.dispatchFetch(`${ORIGIN}/assets/index-abc.js`)).text(), "js");
  const s2 = makeSw();
  await s2.dispatchFetch(`${ORIGIN}/assets/missing.js`);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal([...(s2.store.get("wop-sh-static-v2")?.keys() ?? [])].filter((k) => k.includes("missing")).length, 0);
});
t("sw: activate apaga caches antigos e mantém os atuais", async () => {
  const s = makeSw();
  s.store.set("old-cache", new Map()); s.store.set("wop-sh-static-v2", new Map());
  await s.wait(s.listeners.activate, {});
  assert.ok(!s.store.has("old-cache")); assert.ok(s.store.has("wop-sh-static-v2"));
});

Promise.all(out).then(() => console.log(`\n${n} cenários OK`)).catch((e) => { console.error("FALHOU:", e); process.exit(1); });
