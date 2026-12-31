/* DECLIC : fonctionnement hors connexion (zones blanches en voiture).
   Les fichiers de l'application sont gardés sur le téléphone. Avec du
   réseau, la version en ligne passe en premier (une mise à jour est donc
   visible dès l'ouverture suivante) ; sans réseau, ou si le réseau met
   plus de 4 s à répondre, la copie du téléphone prend le relais.
   Les données (progression, questions) ne passent pas par ici : elles sont
   gardées par l'application elle-même et envoyées au retour du réseau. */
const CACHE = 'declic-v12';
const FICHIERS = ['./', 'index.html', 'css/style.css', 'js/config.js', 'js/demo-banque.js', 'js/planning.js', 'js/app.js', 'vendor/supabase-2.120.0.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-512.png'];
// cache: 'reload' / 'no-cache' : ne jamais reprendre une vieille copie du cache HTTP du navigateur
// (GitHub Pages autorise 10 min de cache, ce qui faisait garder l'ancienne version après une mise à jour).
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const cle = req.mode === 'navigate' ? 'index.html' : req;
  e.respondWith(caches.open(CACHE).then(async c => {
    const reseau = fetch(req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : new Request(req, { cache: 'no-cache' })).then(r => { if (r && r.ok) c.put(cle, r.clone()); return r; }).catch(() => null);
    const delai = new Promise(ok => setTimeout(() => ok(null), 4000));
    const r = await Promise.race([reseau, delai]);
    if (r && r.ok) return r;
    const enCache = await c.match(cle, { ignoreSearch: true });
    if (enCache) { e.waitUntil(reseau); return enCache; }
    return (await reseau) || new Response('Hors connexion', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }));
});
