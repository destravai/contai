import { useEffect, useMemo, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { evaluateAlerts, type Alert, type AlertLabels } from '@contai/finance-engine';
import {
  alertInputFor,
  alertRow,
  labelsFrom,
  type AlertSettingsRow,
  type HouseholdData,
  type PendingReviewLite,
} from '@contai/jobs';
import { monthOf, today, type Month } from '@contai/shared';
import { supabase } from '../../lib/supabase';
import {
  useCategories,
  useFixedExpenses,
  useHouseholdId,
  useIncomeSources,
  useMonthData,
  usePastMonths,
} from '../planning/api';

async function must<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

export interface StoredAlertRow {
  id: string;
  kind: Alert['kind'];
  dedupe_key: string;
  severity: Alert['severity'];
  competence_month: string;
  impact_cents: number;
  payload: Alert['payload'];
  created_at: string;
  read_at: string | null;
  dismissed_at: string | null;
}

const ALERT_COLUMNS =
  'id, kind, dedupe_key, severity, competence_month, impact_cents, payload, created_at, read_at, dismissed_at';
const SETTINGS_COLUMNS =
  'budget_thresholds, pace_margin_pp, due_soon_days, income_late_days, disabled_kinds';

export const alertKeys = {
  stored: ['alerts', 'stored'] as const,
  settings: ['alerts', 'settings'] as const,
  // Sob a raiz "transactions": o Realtime já recarrega quando a fila muda.
  review: ['transactions', 'review-state'] as const,
};

/** Histórico de alertas emitidos (os 200 mais recentes). */
export function useStoredAlerts() {
  return useQuery({
    queryKey: alertKeys.stored,
    queryFn: () =>
      must<StoredAlertRow[]>(
        supabase
          .from('alerts')
          .select(ALERT_COLUMNS)
          .order('created_at', { ascending: false })
          .limit(200),
      ),
  });
}

export function useAlertSettings() {
  return useQuery({
    queryKey: alertKeys.settings,
    queryFn: async () =>
      (
        await must<AlertSettingsRow[]>(supabase.from('alert_settings').select(SETTINGS_COLUMNS))
      )[0] ?? null,
  });
}

export function useSaveAlertSettings() {
  const qc = useQueryClient();
  const household = useHouseholdId();
  return useMutation({
    mutationFn: async (row: AlertSettingsRow) => {
      await must(
        supabase
          .from('alert_settings')
          .upsert({ household_id: household.data!, ...row }, { onConflict: 'household_id' }),
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['alerts'] }),
  });
}

function useReviewState() {
  return useQuery({
    queryKey: alertKeys.review,
    queryFn: () =>
      must<PendingReviewLite[]>(
        supabase
          .from('transactions')
          .select('id, amount_cents, created_at, possible_duplicate_of')
          .eq('confirmation_status', 'pending_review')
          .is('deleted_at', null)
          .limit(500),
      ),
  });
}

export interface LiveAlerts {
  /** Alertas que valem agora, já ordenados por relevância. */
  alerts: Alert[];
  labels: AlertLabels;
}

/**
 * Avalia os alertas do mês corrente no aparelho, com o mesmo motor e a mesma montagem
 * de dados do job diário. Nada é inventado: sem dados, não há alertas.
 */
export function useLiveAlerts(): {
  data: LiveAlerts | undefined;
  isLoading: boolean;
  error: unknown;
} {
  const month: Month = monthOf(today());
  const categories = useCategories();
  const incomes = useIncomeSources();
  const fixed = useFixedExpenses();
  const current = useMonthData(month);
  const past = usePastMonths(month, 6);
  const review = useReviewState();
  const settings = useAlertSettings();
  const queries = [categories, incomes, fixed, current, past, review, settings];
  const ready = queries.every((q) => q.data !== undefined);

  const data = useMemo(() => {
    if (!ready) return undefined;
    const rows = {
      planned: [...past.data!.flatMap((p) => p.data.planned), ...current.data!.planned],
      budgets: [...past.data!.flatMap((p) => p.data.budgets), ...current.data!.budgets],
      transactions: [
        ...past.data!.flatMap((p) => p.data.transactions),
        ...current.data!.transactions,
      ],
    };
    const household: HouseholdData = {
      categories: categories.data!,
      incomes: incomes.data!,
      fixed: fixed.data!,
      rows,
      pendingReview: review.data!,
      settings: settings.data ?? null,
    };
    const alerts = evaluateAlerts(alertInputFor(household, month, today(), new Date()));
    const labels = labelsFrom(
      categories.data!,
      incomes.data!,
      fixed.data!,
      rows.planned,
      rows.transactions,
    );
    return { alerts, labels };
  }, [
    ready,
    month,
    categories.data,
    incomes.data,
    fixed.data,
    current.data,
    past.data,
    review.data,
    settings.data,
  ]);

  return {
    data,
    isLoading: queries.some((q) => q.isLoading),
    error: queries.find((q) => q.error)?.error ?? null,
  };
}

/**
 * Registra no banco os alertas que o aparelho viu (deduplicados por chave), para
 * o histórico e para o job diário não avisar de novo por push o que já foi visto.
 */
export function useRecordAlerts(alerts: Alert[] | undefined) {
  const qc = useQueryClient();
  const household = useHouseholdId();
  const last = useRef('');
  const hid = household.data;
  useEffect(() => {
    if (!hid || !alerts?.length) return;
    const signature = alerts.map((a) => a.dedupeKey).join('|');
    if (signature === last.current) return;
    last.current = signature;
    void supabase
      .from('alerts')
      .upsert(
        alerts.map((a) => alertRow(hid, a)),
        { onConflict: 'household_id,dedupe_key', ignoreDuplicates: true },
      )
      .then(({ error }) => {
        if (!error) void qc.invalidateQueries({ queryKey: alertKeys.stored });
      });
  }, [hid, alerts, qc]);
}

export interface ActiveAlert extends Alert {
  stored: StoredAlertRow | undefined;
}

/** Ativos = valem agora e não foram dispensados. Histórico = o resto do que foi emitido. */
export function splitAlerts(
  live: Alert[],
  stored: StoredAlertRow[],
): { active: ActiveAlert[]; history: StoredAlertRow[] } {
  const byKey = new Map(stored.map((s) => [s.dedupe_key, s]));
  const liveKeys = new Set(live.map((a) => a.dedupeKey));
  const active = live
    .map((a) => ({ ...a, stored: byKey.get(a.dedupeKey) }))
    .filter((a) => !a.stored?.dismissed_at);
  const history = stored.filter((s) => s.dismissed_at || !liveKeys.has(s.dedupe_key));
  return { active, history };
}

export function useAlertsState() {
  const live = useLiveAlerts();
  const stored = useStoredAlerts();
  useRecordAlerts(live.data?.alerts);
  const split = useMemo(
    () => (live.data && stored.data ? splitAlerts(live.data.alerts, stored.data) : undefined),
    [live.data, stored.data],
  );
  return {
    active: split?.active,
    history: split?.history,
    labels: live.data?.labels,
    unread: split?.active.filter((a) => !a.stored?.read_at).length ?? 0,
    isLoading: live.isLoading || stored.isLoading,
    error: live.error ?? stored.error ?? null,
  };
}

export function useMarkAlerts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ ids, field }: { ids: string[]; field: 'read_at' | 'dismissed_at' }) => {
      if (!ids.length) return;
      const now = new Date().toISOString();
      await must(
        supabase
          .from('alerts')
          .update(field === 'dismissed_at' ? { dismissed_at: now, read_at: now } : { read_at: now })
          .in('id', ids),
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: alertKeys.stored }),
  });
}
