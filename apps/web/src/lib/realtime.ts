import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useHouseholdId } from '../features/planning/api';

/** Tabelas que, ao mudar, alteram os números do painel e das listas. */
export const REALTIME_TABLES = ['transactions', 'planned_items', 'budgets'] as const;

/** Raízes das consultas recalculadas quando chega um aviso do Realtime. */
const AFFECTED_ROOTS = new Set(['month', 'transactions', 'categorization_history']);

export function invalidateAfterChange(qc: QueryClient) {
  return qc.invalidateQueries({
    predicate: (q) => AFFECTED_ROOTS.has(String(q.queryKey[0])),
  });
}

/**
 * Escuta mudanças do domicílio (outro aparelho, outra pessoa da família, a captura
 * Android) e refaz as consultas. O aviso só diz "mudou"; os dados vêm de novo pelas
 * consultas normais, sob RLS. Vários avisos seguidos (importação) viram uma só recarga.
 */
export function useRealtimeSync(delayMs = 500) {
  const qc = useQueryClient();
  const household = useHouseholdId();
  const hid = household.data;

  useEffect(() => {
    if (!hid) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void invalidateAfterChange(qc), delayMs);
    };
    const channel = supabase.channel(`household:${hid}`);
    for (const table of REALTIME_TABLES) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `household_id=eq.${hid}` },
        refresh,
      );
    }
    channel.subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [hid, qc, delayMs]);
}
