import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { normalizeMerchant, normalizeText } from '@contai/categorization';
import {
  formatDateBR,
  localDateOf,
  noonInstant,
  today,
  type LocalDate,
  type Month,
  type PaymentMethod,
  type TransactionType,
} from '@contai/shared';
import { supabase } from '../../lib/supabase';
import {
  TRANSACTION_COLUMNS,
  type CategoryRuleRow,
  type HouseholdPolicyRow,
  type ImportBatchRow,
  type TransactionRow,
  type TransactionSourceRow,
} from '../../lib/db-types';
import { monthStart, useCategories, useHouseholdId } from '../planning/api';
import { changedFields, type OutboxSummary } from '../../sync/outbox';
import { runOrQueue } from '../../sync/SyncProvider';
import { buildCategorizeContext, policyFromRow, searchTerm, type ImportRowPayload } from './model';

async function must<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

export const txKeys = {
  all: ['transactions'] as const,
  list: (f: TransactionFilters) => ['transactions', 'list', f] as const,
  pending: ['transactions', 'pending'] as const,
  pendingCount: ['transactions', 'pending-count'] as const,
  rules: ['category_rules'] as const,
  history: ['categorization_history'] as const,
  policy: ['household_policy'] as const,
  imports: ['import_batches'] as const,
};

/** Tudo que depende de lançamentos (inclusive a fotografia do mês). */
export function useInvalidateTransactions() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: txKeys.all }),
      qc.invalidateQueries({ queryKey: ['month'] }),
      qc.invalidateQueries({ queryKey: txKeys.history }),
      qc.invalidateQueries({ queryKey: txKeys.rules }),
      qc.invalidateQueries({ queryKey: txKeys.imports }),
    ]);
}

// ---------------------------------------------------------------------------
// Leituras
// ---------------------------------------------------------------------------
export interface TransactionFilters {
  month: Month;
  search?: string;
  type?: TransactionType | '';
  categoryId?: string;
  paymentMethod?: PaymentMethod | '';
  personId?: string;
  institutionId?: string;
  source?: TransactionSourceRow | '';
  status?: 'pending_review' | 'confirmed' | 'ignored' | '';
}

export function useTransactions(filters: TransactionFilters) {
  return useQuery({
    queryKey: txKeys.list(filters),
    queryFn: () => {
      let q = supabase
        .from('transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('competence_month', monthStart(filters.month))
        .is('deleted_at', null)
        .order('occurred_at', { ascending: false })
        .limit(1000);
      if (filters.type) q = q.eq('type', filters.type);
      if (filters.categoryId === 'none') q = q.is('category_id', null);
      else if (filters.categoryId) q = q.eq('category_id', filters.categoryId);
      if (filters.paymentMethod) q = q.eq('payment_method', filters.paymentMethod);
      if (filters.personId) q = q.eq('person_id', filters.personId);
      if (filters.institutionId) q = q.eq('institution_id', filters.institutionId);
      if (filters.source) q = q.eq('source', filters.source);
      if (filters.status) q = q.eq('confirmation_status', filters.status);
      const term = searchTerm(filters.search ?? '');
      if (term) {
        const folded = normalizeText(term);
        q = q.or(
          `merchant_normalized.ilike.*${folded}*,description.ilike.*${term}*,merchant_raw.ilike.*${term}*,notes.ilike.*${term}*`,
        );
      }
      return must<TransactionRow[]>(q);
    },
  });
}

export function usePendingReview() {
  return useQuery({
    queryKey: txKeys.pending,
    queryFn: () =>
      must<TransactionRow[]>(
        supabase
          .from('transactions')
          .select(TRANSACTION_COLUMNS)
          .eq('confirmation_status', 'pending_review')
          .is('deleted_at', null)
          .order('occurred_at', { ascending: false })
          .limit(200),
      ),
  });
}

export function usePendingCount() {
  return useQuery({
    queryKey: txKeys.pendingCount,
    queryFn: async () => {
      const { count, error } = await supabase
        .from('transactions')
        .select('id', { count: 'exact', head: true })
        .eq('confirmation_status', 'pending_review')
        .is('deleted_at', null);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/** Lançamentos originais de possíveis duplicidades (podem estar em outro mês). */
export function useTransactionsByIds(ids: string[]) {
  const sorted = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ['transactions', 'by-ids', sorted],
    enabled: sorted.length > 0,
    queryFn: () =>
      must<TransactionRow[]>(
        supabase.from('transactions').select(TRANSACTION_COLUMNS).in('id', sorted),
      ),
  });
}

export function useRules() {
  return useQuery({
    queryKey: txKeys.rules,
    queryFn: () =>
      must<CategoryRuleRow[]>(
        supabase
          .from('category_rules')
          .select('id, match_type, pattern, source_app, category_id, hits, active, created_at')
          .order('hits', { ascending: false })
          .order('pattern'),
      ),
  });
}

export function useHistory() {
  return useQuery({
    queryKey: txKeys.history,
    queryFn: () =>
      must<{ merchant_normalized: string; category_id: string; confirmations: number }[]>(
        supabase.rpc('categorization_history'),
      ),
  });
}

export function usePolicy() {
  const household = useHouseholdId();
  return useQuery({
    queryKey: [...txKeys.policy, household.data],
    enabled: Boolean(household.data),
    queryFn: async () => {
      const rows = await must<HouseholdPolicyRow[]>(
        supabase
          .from('households')
          .select('id, auto_confirm_min_confidence, review_all, review_above_cents')
          .eq('id', household.data!),
      );
      return rows[0] ?? null;
    },
  });
}

/** Contexto de categorização (regras + histórico + categorias) pronto para o motor. */
export function useCategorizer() {
  const categories = useCategories();
  const rules = useRules();
  const history = useHistory();
  const policy = usePolicy();
  const ready = Boolean(categories.data && rules.data && history.data && policy.isFetched);
  const ctx = useMemo(
    () =>
      categories.data && rules.data && history.data
        ? buildCategorizeContext(categories.data, rules.data, history.data)
        : null,
    [categories.data, rules.data, history.data],
  );
  const policyValue = useMemo(() => policyFromRow(policy.data), [policy.data]);
  return {
    ready,
    error: categories.error ?? rules.error ?? history.error ?? policy.error,
    ctx: ready ? ctx : null,
    policy: policyValue,
  };
}

export function useImportBatches() {
  return useQuery({
    queryKey: txKeys.imports,
    queryFn: () =>
      must<ImportBatchRow[]>(
        supabase
          .from('import_batches')
          .select(
            'id, format, rows_total, inserted, duplicates, flagged, pending_review, period_start, period_end, undone_at, created_at',
          )
          .order('created_at', { ascending: false })
          .limit(10),
      ),
  });
}

// ---------------------------------------------------------------------------
// Escritas
// ---------------------------------------------------------------------------
export interface TransactionInput {
  id?: string;
  clientId: string;
  type: TransactionType;
  amountCents: number;
  date: LocalDate;
  merchant: string;
  notes: string;
  /**
   * Com a proteção das observações ligada: texto cifrado a gravar (ou `null`). Nesse modo a coluna
   * `notes` em texto claro fica vazia.
   */
  notesEnc?: string | null;
  categoryId: string | null;
  paymentMethod: PaymentMethod | null;
  personId: string | null;
  institutionId?: string | null;
  plannedItemId: string | null;
  /** Na edição: confirmar o lançamento (sai da fila de revisão). */
  confirm?: boolean;
}

/** Linha para o banco. Hoje → horário atual; outro dia → meio-dia, marcado como "só data". */
export function toTransactionRow(input: TransactionInput, now: Date = new Date()) {
  const isToday = input.date === localDateOf(now);
  const merchant = input.merchant.trim();
  return {
    type: input.type,
    amount_cents: input.amountCents,
    occurred_at: isToday ? now.toISOString() : noonInstant(input.date),
    occurred_at_precision: isToday ? ('exact' as const) : ('date_only' as const),
    merchant_raw: merchant ? merchant.slice(0, 120) : null,
    merchant_normalized: normalizeMerchant(merchant),
    ...(input.notesEnc !== undefined
      ? { notes: null, notes_enc: input.notesEnc }
      : { notes: input.notes.trim() ? input.notes.trim().slice(0, 500) : null }),
    category_id: input.type === 'transfer' ? null : input.categoryId,
    payment_method: input.paymentMethod,
    person_id: input.personId,
    institution_id: input.institutionId ?? null,
    planned_item_id: input.type === 'transfer' ? null : input.plannedItemId,
  };
}

export interface SaveResult {
  /** Linha gravada; `null` quando ficou na fila do aparelho. */
  row: TransactionRow | null;
  queued: boolean;
}

/** Campos editáveis do lançamento, como estão no banco (base para enviar só o que mudou). */
function editableFields(t: TransactionRow): Record<string, unknown> {
  return {
    type: t.type,
    amount_cents: t.amount_cents,
    occurred_at: t.occurred_at,
    occurred_at_precision: t.occurred_at_precision,
    merchant_raw: t.merchant_raw,
    merchant_normalized: t.merchant_normalized,
    notes: t.notes,
    notes_enc: t.notes_enc ?? null,
    category_id: t.category_id,
    payment_method: t.payment_method,
    person_id: t.person_id,
    institution_id: t.institution_id ?? null,
    planned_item_id: t.planned_item_id,
    categorization_status: t.categorization_status,
    categorization_confidence: t.categorization_confidence,
    confirmation_status: t.confirmation_status,
  };
}

/**
 * Monta a gravação: linha nova completa ou, na edição, só os campos alterados.
 * Na edição sem troca de data, o horário original é mantido.
 */
export function buildSave(
  input: TransactionInput,
  base: TransactionRow | null,
  householdId: string | null | undefined,
  now: Date = new Date(),
):
  | { kind: 'create'; row: Record<string, unknown> & { client_id: string } }
  | { kind: 'update'; id: string; patch: Record<string, unknown> } {
  const row = toTransactionRow(input, now);
  if (base && base.occurred_on === input.date) {
    row.occurred_at = base.occurred_at;
    row.occurred_at_precision = base.occurred_at_precision as typeof row.occurred_at_precision;
  }
  const categorization = {
    categorization_status: row.category_id ? 'user_confirmed' : 'uncategorized',
    categorization_confidence: row.category_id ? 1 : null,
  };
  if (input.id) {
    const next = {
      ...row,
      ...categorization,
      ...(input.confirm ? { confirmation_status: 'confirmed' } : {}),
    };
    return {
      kind: 'update',
      id: input.id,
      patch: base ? changedFields(editableFields(base), next) : next,
    };
  }
  return {
    kind: 'create',
    row: {
      ...row,
      ...categorization,
      household_id: householdId,
      client_id: input.clientId,
      source: 'manual',
      confirmation_status:
        row.category_id || row.type === 'transfer' ? 'confirmed' : 'pending_review',
    },
  };
}

function summaryOf(input: TransactionInput, action: string): OutboxSummary {
  const merchant = input.merchant.trim();
  return {
    title:
      merchant ||
      (input.type === 'income'
        ? 'Receita'
        : input.type === 'transfer'
          ? 'Transferência'
          : 'Despesa'),
    detail: `${action} · ${formatDateBR(input.date)}`,
    amountCents: input.type === 'expense' ? -input.amountCents : input.amountCents,
  };
}

export function useSaveTransaction() {
  const household = useHouseholdId();
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (
      input: TransactionInput & { base?: TransactionRow | null },
    ): Promise<SaveResult> => {
      const plan = buildSave(input, input.base ?? null, household.data);
      if (plan.kind === 'update') {
        const r = await runOrQueue(
          {
            kind: 'tx.update',
            id: plan.id,
            patch: plan.patch,
            baseUpdatedAt: input.base?.updated_at ?? null,
          },
          summaryOf(input, 'Edição'),
          async () => {
            const q = supabase.from('transactions');
            const rows = await must<TransactionRow[]>(
              Object.keys(plan.patch).length > 0
                ? q.update(plan.patch).eq('id', plan.id).select(TRANSACTION_COLUMNS)
                : q.select(TRANSACTION_COLUMNS).eq('id', plan.id),
            );
            return rows[0]!;
          },
        );
        return r.queued ? { row: null, queued: true } : { row: r.value, queued: false };
      }
      if (!household.data && !navigator.onLine) {
        throw new Error('Os dados da família ainda não foram carregados neste aparelho.');
      }
      const r = await runOrQueue(
        { kind: 'tx.create', row: plan.row },
        summaryOf(input, 'Novo lançamento'),
        async () => {
          const { data, error } = await supabase
            .from('transactions')
            .insert(plan.row)
            .select(TRANSACTION_COLUMNS);
          // client_id torna a gravação idempotente: repetir após queda de rede não duplica.
          if (error && (error as { code?: string }).code === '23505') {
            const rows = await must<TransactionRow[]>(
              supabase
                .from('transactions')
                .select(TRANSACTION_COLUMNS)
                .eq('client_id', input.clientId),
            );
            return rows[0]!;
          }
          if (error) throw error;
          return (data as unknown as TransactionRow[])[0]!;
        },
      );
      return r.queued ? { row: null, queued: true } : { row: r.value, queued: false };
    },
    onSuccess: (r) => {
      if (!r.queued) return invalidate();
    },
  });
}

export function useSetDeleted() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async ({
      id,
      deleted,
      summary,
    }: {
      id: string;
      deleted: boolean;
      summary?: OutboxSummary;
    }) => {
      const r = await runOrQueue(
        { kind: 'tx.delete', id, deleted },
        summary ?? { title: deleted ? 'Exclusão de lançamento' : 'Restauração de lançamento' },
        () =>
          must(
            supabase
              .from('transactions')
              .update({ deleted_at: deleted ? new Date().toISOString() : null })
              .eq('id', id)
              .select('id'),
          ),
      );
      return { queued: r.queued };
    },
    onSuccess: (r) => {
      if (!r.queued) return invalidate();
    },
  });
}

export function useIgnoreTransaction() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async ({ id, ignored }: { id: string; ignored: boolean }) => {
      await must(
        supabase
          .from('transactions')
          .update({ confirmation_status: ignored ? 'ignored' : 'pending_review' })
          .eq('id', id)
          .select('id'),
      );
    },
    onSuccess: invalidate,
  });
}

export function useConfirmTransaction() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (v: {
      id: string;
      categoryId: string | null;
      learn: boolean;
      summary?: OutboxSummary;
    }): Promise<{ rule_id: string | null; similar_pending: number } | null> => {
      const r = await runOrQueue(
        { kind: 'tx.confirm', id: v.id, categoryId: v.categoryId, learn: v.learn },
        v.summary ?? { title: 'Confirmação de lançamento' },
        () =>
          must<{ rule_id: string | null; similar_pending: number }>(
            supabase.rpc('confirm_transaction', {
              p_tx: v.id,
              p_category: v.categoryId,
              p_learn: v.learn,
            }),
          ),
      );
      // `null`: ficou na fila; semelhantes são sugeridos depois do envio.
      return r.queued ? null : r.value;
    },
    onSuccess: (r) => {
      if (r) return invalidate();
    },
  });
}

export function useApplySimilar() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (id: string) =>
      must<number>(supabase.rpc('apply_category_to_similar', { p_tx: id })),
    onSuccess: invalidate,
  });
}

export function useResolveDuplicate() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (v: { id: string; same: boolean }) =>
      must<string>(supabase.rpc('resolve_duplicate', { p_tx: v.id, p_same: v.same })),
    onSuccess: invalidate,
  });
}

export interface ImportResult {
  batch_id: string;
  inserted: number;
  duplicates: number;
  flagged: number;
  pending_review: number;
}

export function useImportTransactions() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (v: { format: 'csv' | 'ofx'; rows: ImportRowPayload[] }) =>
      must<ImportResult>(
        supabase.rpc('import_transactions', { p_batch: { format: v.format, rows: v.rows } }),
      ),
    onSuccess: invalidate,
  });
}

export function useUndoImport() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (batchId: string) =>
      must<number>(supabase.rpc('undo_import', { p_batch: batchId })),
    onSuccess: invalidate,
  });
}

export function useSaveRule() {
  const household = useHouseholdId();
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (
      v:
        | { id: string; patch: Partial<Pick<CategoryRuleRow, 'category_id' | 'active'>> }
        | {
            id?: undefined;
            match_type: CategoryRuleRow['match_type'];
            pattern: string;
            category_id: string;
          },
    ) => {
      if ('patch' in v) {
        await must(supabase.from('category_rules').update(v.patch).eq('id', v.id).select('id'));
      } else {
        await must(
          supabase
            .from('category_rules')
            .insert({
              household_id: household.data,
              match_type: v.match_type,
              pattern: v.pattern,
              category_id: v.category_id,
            })
            .select('id'),
        );
      }
    },
    onSuccess: invalidate,
  });
}

export function useDeleteRule() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (id: string) => {
      await must(supabase.from('category_rules').delete().eq('id', id).select('id'));
    },
    onSuccess: invalidate,
  });
}

export function useSavePolicy() {
  const household = useHouseholdId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<Omit<HouseholdPolicyRow, 'id'>>) => {
      await must(supabase.from('households').update(patch).eq('id', household.data!).select('id'));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: txKeys.policy }),
  });
}

/** Data de hoje (exportada para facilitar testes de componentes). */
export const todayLocal = () => today();
