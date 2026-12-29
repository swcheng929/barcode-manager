// 條碼管家 Service Worker（離線網頁外殼快取）
const SHELL_CACHE_NAME = 'barcode-manager-shell-v1';
const ORIG_IMG_CACHE_NAME = 'barcode-orig-images-v1';

const APP_SHELL_URLS = [
  './',
  './index.html',
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js',
  'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js',
  'https://unpkg.com/@zxing/library@0.20.0/umd/index.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE_NAME).then(async (cache) => {
      // 逐一快取，避免單一外部資源暫時失敗導致整個 Service Worker 安裝失敗
      await Promise.allSettled(
        APP_SHELL_URLS.map(async (url) => {
          try {
            const resp = await fetch(url, { cache: 'reload' });
            if (resp && (resp.ok || resp.type === 'opaque')) {
              await cache.put(url, resp);
            }
          } catch (e) {
            // 略過單一失敗項目
          }
        })
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          // 僅清除舊版網頁外殼快取，保留原本的條碼原圖快取 (barcode-orig-images-v1)
          if (key !== SHELL_CACHE_NAME && key !== ORIG_IMG_CACHE_NAME && key.startsWith('barcode-manager-shell-')) {
            return caches.delete(key);
          }
        })
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = req.url || '';
  // 不攔截 Supabase 雲端 API 與 Storage（交由原本的同步與原圖 Cache API 處理）
  if (url.includes('supabase.co')) return;

  // 網頁本體（index.html）：網路優先，有網時永遠拿最新版本，離線時自動讀取手機快取
  if (req.mode === 'navigate' || url.endsWith('/index.html') || url.endsWith('/')) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.ok) {
            const clone = resp.clone();
            caches.open(SHELL_CACHE_NAME).then((cache) => {
              cache.put('./index.html', clone.clone());
              cache.put(req, clone);
            });
          }
          return resp;
        })
        .catch(async () => {
          const cached = (await caches.match(req)) || (await caches.match('./index.html')) || (await caches.match('./'));
          return cached || Response.error();
        })
    );
    return;
  }

  // 外部套件與樣式（CDN）：快取優先，加快離線與弱網載入速度
  if (
    url.includes('cdn.tailwindcss.com') ||
    url.includes('cdn.jsdelivr.net') ||
    url.includes('unpkg.com') ||
    url.includes('cdnjs.cloudflare.com')
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((resp) => {
          if (resp && (resp.ok || resp.type === 'opaque')) {
            const clone = resp.clone();
            caches.open(SHELL_CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return resp;
        });
      })
    );
  }
});
