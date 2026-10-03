// Rodar: npx tsx scripts/sso-url.test.ts
import assert from "node:assert/strict";
import { readSsoFromUrl } from "../src/lib/ssoUrl";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log("ok -", name); };
const B = "https://pa.example.org";

t("fragmento com tokens é lido e removido", () => {
  const r = readSsoFromUrl(`${B}/#access_token=AAA&refresh_token=RRR&expires_in=3600&token_type=bearer`);
  assert.equal(r.access_token, "AAA"); assert.equal(r.refresh_token, "RRR");
  assert.equal(r.cleanHref, `${B}/`); assert.equal(r.ignoredQueryTokens, false);
});
t("query string NUNCA é usada, só removida", () => {
  const r = readSsoFromUrl(`${B}/?access_token=AAA&refresh_token=RRR&x=1`);
  assert.equal(r.access_token, null); assert.equal(r.refresh_token, null);
  assert.equal(r.ignoredQueryTokens, true); assert.equal(r.cleanHref, `${B}/?x=1`);
});
t("query + fragmento: só o fragmento vale", () => {
  const r = readSsoFromUrl(`${B}/?access_token=EVIL&refresh_token=EVIL#access_token=OK&refresh_token=OK2`);
  assert.equal(r.access_token, "OK"); assert.equal(r.refresh_token, "OK2");
  assert.equal(r.cleanHref, `${B}/`);
});
t("rota no fragmento é preservada", () => {
  const r = readSsoFromUrl(`${B}/#/painel?access_token=A&refresh_token=R&aba=2`);
  assert.equal(r.access_token, "A"); assert.equal(r.cleanHref, `${B}/#/painel?aba=2`);
  const r2 = readSsoFromUrl(`${B}/#/painel?access_token=A&refresh_token=R`);
  assert.equal(r2.cleanHref, `${B}/#/painel`);
});
t("sem tokens: nada a limpar, parâmetros alheios intactos", () => {
  const r = readSsoFromUrl(`${B}/?tab=metas#secao`);
  assert.equal(r.access_token, null); assert.equal(r.cleanHref, null); assert.equal(r.ignoredQueryTokens, false);
});
t("fragmento só com access_token: retorna refresh null e limpa", () => {
  const r = readSsoFromUrl(`${B}/#access_token=A`);
  assert.equal(r.access_token, "A"); assert.equal(r.refresh_token, null); assert.equal(r.cleanHref, `${B}/`);
});
t("provider_token na query também é removido", () => {
  const r = readSsoFromUrl(`${B}/?provider_token=P`);
  assert.equal(r.cleanHref, `${B}/`); assert.equal(r.ignoredQueryTokens, false);
});
console.log(`\n${n} cenários OK`);
