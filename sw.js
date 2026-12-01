/* ==== sw.js ==== オフライン用 Service Worker。版は version.js。シェルとデータを全部キャッシュしてから有効化
 * 2026-11-27：キャッシュの名前に置き場所（パス）を入れる（同じ github.io の PenView0.3.1/ と PenView0.3.2/ が消し合わない）。
 * 保存したものを返したあと裏で取り直す（同じ版番号のまま上げ直しても、次に開いたときに新しくなる） */
importScripts('./version.js');

const SCOPE_PATH = new URL(self.registration.scope).pathname;
const CACHE_PREFIX = `penview-${SCOPE_PATH}@`;
const CACHE_NAME = `${CACHE_PREFIX}${self.APP_VERSION}`;
const LEGACY = /^penview-\d/;   // 0.3.2 までの名前（置き場所なし）
const APP_SHELL = [
  './', './index.html', './version.js', './manifest.webmanifest', './css/app.css',
  './js/main.js', './js/state.js', './js/store.js', './js/geo.js', './js/coords.js', './js/projection.js',
  './js/map-view.js', './js/map-render.js', './js/ruler.js', './js/chart-geo.js', './js/chart-import.js', './js/charts.js', './js/annotations.js', './js/ui-charts.js', './js/ui-draw.js', './js/print-layout.js', './js/print-render.js', './js/pdf-writer.js', './js/ui-print.js', './js/objects.js', './js/obj-render.js', './js/mez.js', './js/ui-objects.js', './js/icp.js', './js/hooks.js', './js/hook-render.js', './js/ui-hooks.js', './js/strip.js', './js/ui-strip.js', './js/ui-dol.js', './js/tos.js', './js/dtos.js', './js/motion.js', './js/ui-motion.js', './js/rec.js', './js/ui-rec.js', './js/ui-playback.js', './js/label-place.js', './js/grid.js', './js/gps.js', './js/demo.js', './js/autopilot.js', './js/ui.js',
  './js/aero.js', './js/flightplan.js', './js/points.js', './js/route.js', './js/aircraft.js', './js/clock.js', './js/nav.js',
  './js/keypad.js', './js/ui-nav.js', './js/ui-route.js', './js/ui-data.js',
  './js/zip.js', './js/kml.js', './js/navdata.js', './js/nav-render.js', './js/ui-settings-data.js',
  './js/procgeo.js', './js/procedures.js', './js/proc-render.js', './js/proc-wire.js', './js/ui-proc.js', './js/android.js', './js/route-proc.js',
  './js/pdf-text.js', './js/aip-parse.js', './js/aip-import.js', './js/aip-iac.js', './js/ui-aip.js', './js/aip-text.js', './vendor/pdfjs/pdf.min.mjs', './vendor/pdfjs/pdf.worker.min.mjs',
  './data/land.json', './data/airspace.json', './data/airports.json', './data/navaids.json', './data/obstacles.json',
  './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => (k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME) || LEGACY.test(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// キャッシュ優先（オフラインで必ず動く）＋裏で取り直し。この置き場所のキャッシュだけを見る。クエリ文字列は無視
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const refresh = caches.open(CACHE_NAME).then((cache) => fetch(request, { cache: 'no-cache' }).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  }));
  event.respondWith(caches.open(CACHE_NAME).then((cache) => cache.match(request, { ignoreSearch: true })).then((cached) => {
    if (cached) { event.waitUntil(refresh.catch(() => null)); return cached; }
    return refresh.catch(() => (request.mode === 'navigate' ? caches.open(CACHE_NAME).then((c) => c.match('./index.html')) : Response.error()));
  }));
});
