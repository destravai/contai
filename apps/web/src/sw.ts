/// <reference lib="webworker" />
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope;

// App shell: HTML, JS, CSS, fontes e ícones gerados no build.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Navegações caem no index.html (SPA), inclusive offline.
// Dados do usuário (Supabase) NUNCA são cacheados aqui: ficam fora do Cache Storage.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));

// A nova versão só assume quando o usuário toca em "Atualizar".
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

// ---------------------------------------------------------------------------
// Web Push: o job diário envia { title, body, url, tag }. Por padrão o texto é
// discreto (sem valores nem nomes), para não expor nada na tela bloqueada.
// ---------------------------------------------------------------------------
interface PushMessage {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
}

self.addEventListener('push', (event) => {
  let msg: PushMessage;
  try {
    msg = (event.data?.json() as PushMessage | undefined) ?? {};
  } catch {
    msg = {};
  }
  event.waitUntil(
    self.registration.showNotification(msg.title || 'ContAI', {
      body: msg.body || 'Você tem novos alertas financeiros.',
      tag: msg.tag || 'contai-alertas',
      icon: '/pwa-192x192.png',
      badge: '/pwa-64x64.png',
      data: { url: msg.url && msg.url.startsWith('/') ? msg.url : '/alertas' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string } | null)?.url ?? '/alertas';
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          if ('navigate' in client) await client.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
