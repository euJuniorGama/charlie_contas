// Guarda só a casca do app para abrir rápido e sem sinal. Dados nunca ficam em cache.
const CACHE = 'contas-v2';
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

// Aviso de conta: mostra a notificação e põe o número no ícone do app.
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* sem conteúdo */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.titulo || 'Contas da Casa', { body: d.corpo || '', tag: d.marca, icon: 'icones/icone-192.png', badge: 'icones/icone-192.png', lang: 'pt-BR' }),
    d.numero != null && self.navigator.setAppBadge ? self.navigator.setAppBadge(d.numero).catch(() => {}) : null,
  ]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((abertas) => {
    if (!abertas.length) return self.clients.openWindow('./#vencer');
    abertas[0].postMessage({ ir: 'vencer' });
    return abertas[0].focus();
  }));
});
