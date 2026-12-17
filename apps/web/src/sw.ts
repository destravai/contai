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
