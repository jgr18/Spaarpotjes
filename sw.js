// Haalt de app eerst van internet (dus altijd de nieuwste versie) en valt terug op de bewaarde kopie.
// Je gegevens komen niet in deze kopie terecht.
const NAAM = 'spaarpotjes-v1.03';
const BESTANDEN = ['./', 'index.html', 'style.css', 'app.js', 'reken.js', 'db.js', 'melding.js', 'koersbron.js', 'config.js', 'manifest.webmanifest', 'lib/supabase.js', 'lib/inter.woff2', 'icons/icon-192.png'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(NAAM).then((c) => c.addAll(BESTANDEN))); });
// Alleen eigen oude kopieën opruimen: andere apps op hetzelfde adres hebben hun eigen kopie.
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('spaarpotjes-') && n !== NAAM).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const k = r.clone(); caches.open(NAAM).then((c) => c.put(e.request, k)); }
    return r;
  }).catch(async () => (await caches.match(e.request, { cacheName: NAAM, ignoreSearch: true })) || Response.error()));
});
// Melding tonen, en bij tikken de app openen op de juiste plek.
self.addEventListener('push', (e) => {
  let b = {}; try { b = e.data.json(); } catch { /* lege melding */ }
  e.waitUntil(self.registration.showNotification('Spaarpotjes', { body: b.tekst || 'De maandinleg is geboekt.', tag: b.tag || 'inleg', renotify: true, lang: 'nl', icon: 'icons/icon-192.png', badge: 'badge.png', data: { pad: b.pad || '#/' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const pad = String(e.notification.data?.pad || '#/'), doel = self.registration.scope + (pad.startsWith('#/') ? pad : '#/');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (alle) => {
    const open = alle.find((c) => c.url.startsWith(self.registration.scope));
    if (!open) return self.clients.openWindow(doel);
    await open.focus();
    return open.navigate(doel).catch(() => self.clients.openWindow(doel));
  }));
});
