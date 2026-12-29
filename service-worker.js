/* service-worker.js — офлайн-кэш BiteRate v3.1.1 (PNG-иконки для iOS) */
const VERSION = 'biterate-v3.1.1';
const SHELL = VERSION + '-shell';
const RUNTIME = VERSION + '-runtime';

/* Оболочка приложения: без неё офлайн-запуск невозможен.
   PNG-иконки обязательны: iOS не принимает SVG и data:URL для apple-touch-icon. */
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './assets/icon.svg',
  './assets/apple-touch-icon.png',
  './assets/apple-touch-icon.png?v=311',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png'
];

/* Библиотека распознавания (~330 КБ) — кэшируется при установке или первом скане */
const CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'
];

/* Встроенная офлайн-заглушка: показывается только если приложение ни разу не открывалось онлайн */
const OFFLINE_HTML =
  '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
  '<meta name="color-scheme" content="light dark"><title>BiteRate · офлайн</title><style>' +
  ':root{color-scheme:light;--paper:#fff;--ink:#000;--muted:#6B6B71;--hair:#E5E5EA}' +
  '@media (prefers-color-scheme:dark){:root{color-scheme:dark;--paper:#0B0B0C;--ink:#fff;--muted:#9A9AA1;--hair:#2A2A2F}}' +
  '*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:28px;' +
  'background:var(--paper);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;text-align:center}' +
  '.mark{width:56px;height:56px;border-radius:18px;background:var(--ink);color:var(--paper);display:grid;place-items:center;margin:0 auto 20px}' +
  '.mark svg{width:28px;height:28px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round}' +
  'h1{font-size:24px;letter-spacing:-.03em;margin:0 0 10px}p{font-size:14px;line-height:1.6;color:var(--muted);margin:0 auto 24px;max-width:340px}' +
  'button{min-height:50px;padding:0 26px;border-radius:50px;border:1px solid var(--hair);background:var(--ink);color:var(--paper);' +
  'font:inherit;font-weight:600;font-size:15px;cursor:pointer}' +
  '</style></head><body><div>' +
  '<div class="mark"><svg viewBox="0 0 24 24"><path d="M4 5v14M7.5 5v14M11 5v10M14.5 5v14M18 5v10M20.5 5v14"/></svg></div>' +
  '<h1>BiteRate ещё не закэширован</h1>' +
  '<p>Откройте приложение один раз с интернетом — дальше сканер, категории, оценки и экспорт CSV работают полностью автономно.</p>' +
  '<button onclick="location.reload()">Повторить</button>' +
  '</div></body></html>';

/* ═══ УСТАНОВКА ═══ */
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);

    /* Оболочка: одиночный 404 (например, ещё не сгенерированный PNG) не ломает установку */
    await Promise.all(SHELL_ASSETS.map(async url => {
      try { await cache.add(new Request(url, { cache: 'reload' })); } catch (e) {}
    }));

    /* CDN: сначала честный CORS-ответ, при неудаче — opaque через no-cors */
    await Promise.all(CDN_ASSETS.map(async url => {
      try {
        const res = await fetch(new Request(url, { mode: 'cors', cache: 'reload' }));
        if (res && res.ok) { await cache.put(url, res.clone()); return; }
      } catch (e) {}
      try {
        const opaque = await fetch(new Request(url, { mode: 'no-cors', cache: 'reload' }));
        if (opaque) await cache.put(url, opaque);
      } catch (e) { /* догрузится при первом сканировании онлайн */ }
    }));

    await self.skipWaiting();
  })());
});

/* ═══ АКТИВАЦИЯ ═══ */
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    /* Удаляем кэши старых версий — иначе пользователь застрянет на старом коде */
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== SHELL && k !== RUNTIME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

/* ═══ СООБЩЕНИЯ ОТ СТРАНИЦЫ ═══ */
self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: VERSION });
  }
});

/* ═══ СТРАТЕГИЯ: CACHE-FIRST + ФОНОВОЕ ОБНОВЛЕНИЕ ═══ */
async function staleWhileRevalidate(event, cacheName) {
  const cache = await caches.open(cacheName);
  const request = event.request;
  const hit = await cache.match(request, { ignoreVary: true });

  const network = (async () => {
    try {
      const res = await fetch(request);
      if (res && (res.ok || res.type === 'opaque')) await cache.put(request, res.clone());
      return res;
    } catch (e) { return null; }
  })();

  /* В кэше есть — отдаём мгновенно, копию тихо обновляем в фоне */
  if (hit) { event.waitUntil(network); return hit; }

  /* В кэше нет — ждём сеть */
  const fresh = await network;
  if (fresh) return fresh;

  /* Последний шанс для CDN — opaque-ответ */
  try {
    const opaque = await fetch(new Request(request.url, { mode: 'no-cors' }));
    if (opaque) { await cache.put(request, opaque.clone()); return opaque; }
  } catch (e) {}

  return new Response('Offline resource unavailable', {
    status: 504,
    statusText: 'Offline',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

/* ═══ ПЕРЕХВАТ ЗАПРОСОВ ═══ */
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;            /* POST и прочее не кэшируем */
  const url = new URL(request.url);
  if (!url.protocol.startsWith('http')) return;     /* chrome-extension:// и т.п. пропускаем */
  if (request.headers.has('range')) return;         /* частичные загрузки — мимо кэша */

  /* Навигация: сеть → кэш → встроенная заглушка */
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL);
      try {
        const res = await fetch(request);
        if (res && res.ok) event.waitUntil(cache.put('./index.html', res.clone()));
        return res;
      } catch (e) {
        const hit = (await cache.match('./index.html', { ignoreVary: true })) ||
                    (await cache.match('./', { ignoreVary: true }));
        return hit || new Response(OFFLINE_HTML, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' }
        });
      }
    })());
    return;
  }

  /* Собственные файлы приложения, включая PNG-иконки с ?v=… */
  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(event, SHELL));
    return;
  }

  /* CDN-библиотека сканера */
  if (CDN_ASSETS.some(asset => request.url.startsWith(asset.split('@')[0]))) {
    event.respondWith(staleWhileRevalidate(event, RUNTIME));
  }
  /* Прочих внешних запросов приложение не делает */
});
