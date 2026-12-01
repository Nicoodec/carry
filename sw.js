// CARRY · service worker: funciona sin conexión tras la primera carga
const CACHE = 'carry-v21';
const CORE = [
  './', './index.html', './manifest.webmanifest', './css/app.css', './css/v2.css',
  './js/app.js', './js/util.js', './js/physics.js', './js/clubs.js', './js/course.js', './js/render3d.js',
  './js/tracker.js', './js/lm.js', './js/play.js', './js/ui.js', './js/state.js', './js/audio.js', './js/charts.js', './js/shotcalc.js', './js/rig.js', './js/preflight.js', './js/fakecam.js', './js/coach.js', './js/golfer.js', './js/guide.js', './js/diag.js', './js/arm.js', './js/recorder.js', './js/hero.js', './js/thumbs.js', './js/voztext.js', './audio/voz.bin',
  './icons/icon-1024.png', './icons/icon-180.png', './icons/icon-512.png',
];
const CDN = 'https://cdn.jsdelivr.net/npm/three@0.170.0/';
const THREE_FILES = [
  'build/three.module.js', 'build/three.core.js', 'examples/jsm/objects/Sky.js', 'examples/jsm/utils/BufferGeometryUtils.js',
  'examples/jsm/lines/Line2.js', 'examples/jsm/lines/LineSegments2.js', 'examples/jsm/lines/LineMaterial.js',
  'examples/jsm/lines/LineGeometry.js', 'examples/jsm/lines/LineSegmentsGeometry.js',
].map((f) => CDN + f);

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(CORE);
    for (const u of THREE_FILES) { try { await c.add(u); } catch {} }
    self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
// Red primero para la app (para recibir actualizaciones), caché si no hay red
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const isCDN = req.url.startsWith(CDN);
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (isCDN) {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }
    try {
      // revalidar siempre con el servidor (evita esperar a la caché HTTP de 10 min)
      const same = new URL(req.url).origin === location.origin;
      const res = await fetch(same ? new Request(req, { cache: 'no-cache' }) : req);
      if (res.ok && same) c.put(req, res.clone());
      return res;
    } catch {
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') return c.match('./index.html');
      throw new Error('offline');
    }
  })());
});
