/* DECLIC : fonctionnement hors connexion (zones blanches en voiture).
   Les fichiers de l'application sont gardés sur le téléphone ; à chaque
   ouverture avec du réseau, ils sont remis à jour en arrière-plan.
   Les données (progression, questions) ne passent pas par ici : elles sont
   gardées par l'application elle-même et envoyées au retour du réseau. */
const CACHE = 'declic-v2';
const FICHIERS = ['./', 'index.html', 'css/style.css', 'js/config.js', 'js/demo-banque.js', 'js/planning.js', 'js/app.js', 'vendor/supabase-2.120.0.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const cle = req.mode === 'navigate' ? 'index.html' : req;
  e.respondWith(caches.open(CACHE).then(async c => {
    const enCache = await c.match(cle, { ignoreSearch: true });
    const reseau = fetch(req).then(r => { if (r && r.ok) c.put(cle, r.clone()); return r; }).catch(() => null);
    if (enCache) { e.waitUntil(reseau); return enCache; }
    return (await reseau) || new Response('Hors connexion', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }));
});
