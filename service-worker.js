```javascript
/* service-worker.js — офлайн-кэш Local Product Scanner v2 */
const VERSION = 'lps-v2.0.0';
const SHELL = VERSION + '-shell';
const RUNTIME = VERSION + '-runtime';

/* Ресурсы самого приложения — кэшируются при установке */
const SHELL_ASSETS = ['./', './index.html', './manifest.json', './assets/icon.svg'];

/* Тяжёлая библиотека сканера (~330 КБ) — кэшируется при первом использовании */
const CDN_ASSETS = ['https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'];

/* ═══ УСТАНОВКА ═══ */
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    /* Shell обязателен — без него приложение не откроется офлайн */
    await Promise.all(SHELL_ASSETS.map(async url => {
      try { await cache.add(new Request(url, { cache: 'reload' })); } catch (e) { /* 404 не ломает установку */ }
    }));
    /* CDN — best effort: если нет сети при установке, догрузится позже */
    await Promise.all(CDN_ASSETS.map(async url => {
      try {
        const res = await fetch(new Request(url, { mode: 'no-cors', cache: 'reload' }));
        if (res) await cache.put(url, res);
      } catch (e) {}
    }));
    self.skipWaiting(); /* новая версия активируется сразу, без ожидания закрытия вкладок */
  })());
});

/* ═══ АКТИВАЦИЯ ═══ */
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    /* Удаляем кэши старых версий — иначе пользователь застрянет на старом коде */
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== SHELL && k !== RUNTIME).map(k => caches.delete(k)));
    await self.clients.claim(); /* берём управление над уже открытыми вкладками */
  })());
});

/* ═══ СООБЩЕНИЯ ОТ СТРАНИЦЫ ═══ */
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

/* ═══ СТРАТЕГИЯ: CACHE-FIRST С ФОНОВЫМ ОБНОВЛЕНИЕМ ═══ */
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) {
    /* Отдаём из кэша мгновенно, но тихо обновляем копию в фоне */
    fetch(request).then(res => {
      if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
    }).catch(() => {});
    return hit;
  }
  /* В кэше нет — идём в сеть и сохраняем результат */
  try {
    const res = await fetch(request);
    if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
    return res;
  } catch (e) {
    /* Сети нет — пробуем no-cors как последний шанс (для CDN) */
    try {
      const fb = await fetch(new Request(request.url, { mode: 'no-cors' }));
      if (fb) { cache.put(request, fb.clone()); return fb; }
    } catch (e2) {}
    return new Response('Offline resource unavailable', { status: 504, statusText: 'Offline' });
  }
}

/* ═══ ПЕРЕХВАТ ЗАПРОСОВ ═══ */
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;          /* POST и прочее не кэшируем */
  const url = new URL(request.url);
  if (!url.protocol.startsWith('http')) return;   /* chrome-extension:// и т.п. пропускаем */
  if (request.headers.has('range')) return;       /* частичные загрузки видео — мимо */

  /* Навигация (открытие страницы) — network-first с офлайн-фолбэком */
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(request);
        const cache = await caches.open(SHELL);
        cache.put('./index.html', res.clone());   /* всегда держим свежую главную */
        return res;
      } catch (e) {
        const cache = await caches.open(SHELL);
        const hit = (await cache.match('./index.html')) || (await cache.match('./'));
        return hit || new Response(
          '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Офлайн</title></head>' +
          '<body style="font-family:-apple-system,sans-serif;display:grid;place-items:center;height:100vh;margin:0;text-align:center;padding:24px">' +
          '<div><h1>Нет соединения</h1><p>Откройте приложение один раз с интернетом — дальше оно работает автономно.</p></div></body></html>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }
    })());
    return;
  }

  /* Собственные файлы приложения */
  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirst(request, SHELL));
    return;
  }

  /* CDN-библиотека сканера */
  if (CDN_ASSETS.some(asset => request.url.startsWith(asset.split('@')[0]))) {
    event.respondWith(cacheFirst(request, RUNTIME));
  }
  /* Остальные внешние запросы (их нет) — пропускаем в сеть как есть */
});
```

### Как это работает:
1.  **При первой установке:** Service Worker скачивает и сохраняет `index.html`, `manifest.json`, иконку и библиотеку сканера ZXing.
2.  **При отсутствии интернета:** Все сохраненные файлы отдаются мгновенно из кэша. Приложение открывается и работает полностью автономно.
3.  **При обновлении кода:** Если вы измените версию (`VERSION = 'lps-v2.0.1'`), старые файлы удалятся, и пользователь получит новую версию при следующей загрузке.
