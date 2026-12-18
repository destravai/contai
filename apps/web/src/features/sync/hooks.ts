import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Quando os dados que estão na tela vieram do servidor pela última vez (o mais recente entre as
 * consultas carregadas, inclusive as restauradas da cópia local). `null` se nada foi carregado.
 */
export function useDataUpdatedAt(): Date | null {
  const qc = useQueryClient();
  const cache = qc.getQueryCache();
  const subscribe = useCallback((cb: () => void) => cache.subscribe(cb), [cache]);
  const latest = useSyncExternalStore(
    subscribe,
    () => cache.getAll().reduce((m, q) => Math.max(m, q.state.dataUpdatedAt), 0),
    () => 0,
  );
  return latest > 0 ? new Date(latest) : null;
}
