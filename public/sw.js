// WOP Sh — service worker (Tarefa 12)
// Nunca intercepta /api/*, métodos diferentes de GET nem outras origens (Supabase fica direto na rede):
// dados autenticados jamais ficam em cache. Só o "casco" do app e os arquivos estáticos são guardados.
const VERSION = 'v5-logo-menu';
const SHELL_CACHE = `wop-sh-shell-${VERSION}`;
const STATIC_CACHE = `wop-sh-static-${VERSION}`;
const SHELL_URL = '/';
const PRECACHE = [
  '/manifest.webmanifest',
  '/icon/icon-192.png',
  '/icon/icon-512.png',
  '/brand/mark.webp',
  '/brand/wop-logo-round.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      // Um arquivo ausente não pode impedir a instalação.
      .then((cache) => Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => undefined))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names.filter((n) => n !== SHELL_CACHE && n !== STATIC_CACHE).map((n) => caches.delete(n))
      ))
      .then(() => self.clients.claim())
  );
});

const isCacheable = (res) => !!res && res.status === 200 && res.type === 'basic';
const isHtml = (res) => (res.headers.get('content-type') || '').includes('text/html');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // Supabase, fontes etc.: direto na rede
  if (url.pathname.startsWith('/api/')) return;      // Functions e dados: nunca em cache

  // Navegação: rede primeiro; offline cai no casco guardado.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (isCacheable(res) && isHtml(res)) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(SHELL_URL, copy));
          }
          return res;
        })
        .catch(() =>
          caches.open(SHELL_CACHE).then((c) => c.match(SHELL_URL)).then((hit) =>
            hit || new Response('Sem conexão. Abra o WOP Sh novamente quando estiver online.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            })
          )
        )
    );
    return;
  }

  // Arquivos com hash do Vite: imutáveis, cache primeiro.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(req).then((hit) =>
          hit || fetch(req).then((res) => {
            // O fallback de SPA devolve HTML com 200 para arquivo inexistente: não guardar.
            if (isCacheable(res) && !isHtml(res)) cache.put(req, res.clone());
            return res;
          })
        )
      )
    );
    return;
  }

  // Ícones e marca: guarda e revalida em segundo plano.
  if (url.pathname.startsWith('/icon/') || url.pathname.startsWith('/brand/')) {
    event.respondWith(
      caches.open(STATIC_CACHE).then((cache) =>
        cache.match(req).then((hit) => {
          const net = fetch(req).then((res) => {
            if (isCacheable(res) && !isHtml(res)) cache.put(req, res.clone());
            return res;
          }).catch(() => hit);
          return hit || net;
        })
      )
    );
  }
  // Demais caminhos (manifest, sw.js...): rede normal.
});
