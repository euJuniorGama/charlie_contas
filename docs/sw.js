// Guarda só a casca do app para abrir rápido e sem sinal. Dados nunca ficam em cache.
const CACHE = 'contas-v1';
const CASCA = ['./', 'index.html', 'estilo.css', 'app.js', 'leitor.js', 'financas.js', 'config.js', 'vendor/supabase.js', 'vendor/instrument-sans-latin-wght-normal.woff2', 'manifest.webmanifest', 'icones/icone-192.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CASCA)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
