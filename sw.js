self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Necessário para ser considerado um PWA instalável
  event.respondWith(
    fetch(event.request).catch(error => {
      // Se a rede estiver offline ou a requisição falhar, logamos para depuração
      if (event.request.url.includes('supabase.co')) {
        console.error('Falha na comunicação com Supabase:', error);
      }
      throw error;
    })
  );
});
