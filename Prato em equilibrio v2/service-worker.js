/**
 * PRATO EM EQUILÍBRIO — service-worker.js
 * - Assets estáticos: cache-first
 * - API (Apps Script): network-first, com cópia offline da última resposta
 * - Navegação: network-first, volta para index.html em cache se estiver offline
 * - Push (FCM) e clique na notificação
 *
 * Ao mudar qualquer arquivo estático, aumente VERSAO para forçar a atualização.
 */
const VERSAO = 'v2';
const CACHE_ASSETS = 'pe-assets-' + VERSAO;
const CACHE_API = 'pe-api-' + VERSAO;

const ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/logo.png',
  '/logo-small.png',
  '/favicon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

const HOSTS_API = ['script.google.com', 'script.googleusercontent.com'];
const HOSTS_FONTES = ['fonts.googleapis.com', 'fonts.gstatic.com'];

// ---------- Instalação: pré-cache tolerante a falhas ----------
self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_ASSETS).then(function (cache) {
      return Promise.all(ASSETS.map(function (url) {
        return cache.add(url).catch(function () { /* ignora arquivo ausente */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

// ---------- Ativação: remove caches antigos ----------
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (nomes) {
      return Promise.all(nomes
        .filter(function (n) { return n !== CACHE_ASSETS && n !== CACHE_API; })
        .map(function (n) { return caches.delete(n); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// ---------- Estratégias ----------
function networkFirst(request, nomeCache) {
  return fetch(request).then(function (resp) {
    if (resp && resp.ok) {
      const copia = resp.clone();
      caches.open(nomeCache).then(function (c) { c.put(request, copia); });
    }
    return resp;
  }).catch(function () {
    return caches.match(request).then(function (r) {
      return r || new Response(JSON.stringify({ ok: false, error: 'sem conexão' }), {
        status: 503, headers: { 'Content-Type': 'application/json' },
      });
    });
  });
}

function cacheFirst(request) {
  return caches.match(request).then(function (cached) {
    if (cached) return cached;
    return fetch(request).then(function (resp) {
      if (resp && resp.ok) {
        const copia = resp.clone();
        caches.open(CACHE_ASSETS).then(function (c) { c.put(request, copia); });
      }
      return resp;
    });
  });
}

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;            // POST (admin, inscrições) nunca passa pelo cache
  const url = new URL(req.url);

  // API do Apps Script
  if (HOSTS_API.indexOf(url.hostname) !== -1) {
    event.respondWith(networkFirst(req, CACHE_API));
    return;
  }

  // Navegação (abrir o site)
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(function () { return caches.match('/index.html'); })
    );
    return;
  }

  // Assets do próprio site e fontes do Google
  if (url.origin === self.location.origin || HOSTS_FONTES.indexOf(url.hostname) !== -1) {
    event.respondWith(cacheFirst(req));
  }
  // Demais origens (analytics etc.): não interceptar
});

// ---------- Push ----------
// O backend envia mensagens "data-only": { title, body, url }.
self.addEventListener('push', function (event) {
  let dados = {};
  try {
    const j = event.data ? event.data.json() : {};
    dados = j.data || j.notification || j;      // FCM entrega em j.data
  } catch (e) {
    dados = { body: event.data ? event.data.text() : '' };
  }
  const titulo = dados.title || 'Prato em Equilíbrio';
  event.waitUntil(self.registration.showNotification(titulo, {
    body: dados.body || 'Tem uma dica nova esperando por você.',
    icon: '/icons/icon-192.png',
    badge: '/favicon.png',
    tag: 'dica-do-dia',
    data: { url: dados.url || '/' },
  }));
});

// ---------- Clique na notificação ----------
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const alvo = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (janelas) {
      for (let i = 0; i < janelas.length; i++) {
        if ('focus' in janelas[i]) return janelas[i].focus();   // reaproveita a aba aberta
      }
      return self.clients.openWindow(alvo);
    })
  );
});
