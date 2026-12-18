import { useMemo, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useAuth } from '../features/auth/AuthProvider';
import { SyncProvider } from '../sync/SyncProvider';
import { CACHE_MAX_AGE_MS, userPersister } from '../sync/persist';
import { NATIVE_KEY } from '../features/capture/api';

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: 1,
        refetchOnWindowFocus: true,
        // Mantém em memória o que pode ir para a cópia local (senão some antes de ser gravado).
        gcTime: CACHE_MAX_AGE_MS,
      },
      // As gravações decidem sozinhas o que fazer sem conexão (fila do aparelho).
      mutations: { networkMode: 'always' },
    },
  });
}

/**
 * Dados por usuário: um cliente de consultas novo a cada login (nada de um usuário fica na memória
 * do outro), cópia local própria no IndexedDB e a fila de envio ligada ao usuário.
 */
export function UserDataProvider({ children }: { children: ReactNode }) {
  const { session, user } = useAuth();
  const userId = session === undefined ? undefined : (user?.id ?? null);
  // Um cliente novo a cada troca de usuário (userId é a dependência intencional).
  const client = useMemo(() => (void userId, makeQueryClient()), [userId]);

  if (!userId) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return (
    <PersistQueryClientProvider
      key={userId}
      client={client}
      persistOptions={{
        persister: userPersister(userId),
        maxAge: CACHE_MAX_AGE_MS,
        buster: __APP_VERSION__,
        dehydrateOptions: {
          // Consultas ao plugin Android (texto de notificações) nunca vão para a cópia local.
          shouldDehydrateQuery: (q) => q.state.status === 'success' && q.queryKey[0] !== NATIVE_KEY,
          shouldDehydrateMutation: () => false,
        },
      }}
    >
      <SyncProvider userId={userId}>{children}</SyncProvider>
    </PersistQueryClientProvider>
  );
}
