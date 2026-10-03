// Tarefa 11: leitura de tokens de SSO/OAuth na URL.
// Tokens só valem se vierem no FRAGMENTO (#...): o fragmento não é enviado ao
// servidor, nem aos logs do Cloudflare, nem no cabeçalho Referer. Tokens na query
// string (?...) são ignorados e removidos da URL.

export interface SsoUrlResult {
  access_token: string | null;
  refresh_token: string | null;
  /** URL já sem nenhum parâmetro de token; null quando não havia nada a limpar. */
  cleanHref: string | null;
  /** true quando havia access_token/refresh_token na query string (descartados). */
  ignoredQueryTokens: boolean;
}

const TOKEN_PARAMS = [
  'access_token',
  'refresh_token',
  'provider_token',
  'provider_refresh_token',
  'expires_in',
  'expires_at',
  'token_type',
];

export function readSsoFromUrl(href: string): SsoUrlResult {
  const url = new URL(href);
  let changed = false;

  // 1. Query string: nunca é usada; apenas removida.
  const ignoredQueryTokens = url.searchParams.has('access_token') || url.searchParams.has('refresh_token');
  for (const k of TOKEN_PARAMS) {
    if (url.searchParams.has(k)) {
      url.searchParams.delete(k);
      changed = true;
    }
  }

  // 2. Fragmento: "#access_token=..." ou "#/rota?access_token=..."
  let access_token: string | null = null;
  let refresh_token: string | null = null;
  const hashStr = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
  if (hashStr) {
    const q = hashStr.indexOf('?');
    const route = q >= 0 ? hashStr.slice(0, q) : '';
    const params = new URLSearchParams(q >= 0 ? hashStr.slice(q + 1) : hashStr);
    if (TOKEN_PARAMS.some((k) => params.has(k))) {
      access_token = params.get('access_token');
      refresh_token = params.get('refresh_token');
      for (const k of TOKEN_PARAMS) params.delete(k);
      const rest = params.toString();
      url.hash = q >= 0 ? (rest ? `${route}?${rest}` : route) : rest;
      changed = true;
    }
  }

  let cleanHref: string | null = null;
  if (changed) {
    cleanHref = url.toString();
    if (cleanHref.endsWith('#')) cleanHref = cleanHref.slice(0, -1);
  }
  return { access_token, refresh_token, cleanHref, ignoredQueryTokens };
}
