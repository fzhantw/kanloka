/**
 * Service worker：靜態資產 cache-first，單機模式離線可玩。
 * Vite 雜湊檔名無法預先列舉 → app shell 預快取固定資產，
 * 其餘同源 GET 走 runtime cache-first（抓到就存），導覽請求離線時回退首頁。
 * 跨源請求（房間 ws / Sentry）一律放行不快取。
 */

const CACHE = 'kanloka-v1';
const SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/fonts/noto-sans-tc.woff2',
  '/fonts/outfit.woff2',
  '/fonts/inter.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // ws / Sentry / 外部資源放行

  if (req.mode === 'navigate') {
    // 導覽：網路優先，離線回退已快取首頁（單機可玩）
    e.respondWith(fetch(req).catch(() => caches.match('/', { ignoreSearch: true })));
    return;
  }

  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
