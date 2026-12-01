// Service Worker da Clínica Garden Mansur
// - Navegação (index.html): rede primeiro, cache como reserva (sempre pega a versão nova quando online).
// - Demais arquivos (scripts/estilos de CDN, ícones): cache primeiro + atualização em segundo plano.
// - /api/ nunca passa pelo cache (os dados offline ficam no IndexedDB do aplicativo).
const CACHE_NAME = 'clinica-garden-v16';
const ASSETS = [
  './',
  './index.html',
  './script.js',
  './manifest.json',
  './icone.png',
  './icone-192.png',
  './icone-512.png',
  './icone-maskable-512.png',
  'https://cdn.tailwindcss.com',
  'https://unpkg.com/vue@3/dist/vue.global.js',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
  'https://unpkg.com/dexie@3.2.4/dist/dexie.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.29/jspdf.plugin.autotable.min.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Um recurso que falhe não pode derrubar a instalação inteira.
    await Promise.all(ASSETS.map((url) => cache.add(url).catch((err) => console.warn('SW: não foi possível pré-carregar', url, err))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const chaves = await caches.keys();
    await Promise.all(chaves.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.url.includes('/api/')) return;

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        const cache = await caches.open(CACHE_NAME);
        cache.put('./index.html', res.clone());
        return res;
      } catch (err) {
        return (await caches.match('./index.html')) || (await caches.match('./')) || Response.error();
      }
    })());
    return;
  }

  e.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const guardado = await cache.match(req);
    const rede = fetch(req).then((res) => {
      if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    return guardado || (await rede) || Response.error();
  })());
});
