import type { SupabaseClient } from '@supabase/supabase-js';
import type { Month } from '@contai/shared';
import { addMonths } from '@contai/shared';
import { monthStart, type HouseholdData } from './assemble';
import { MAX_PUSH_FAILURES, type DailyCheckStore, type StoredAlert } from './daily-check';

// Implementação do DailyCheckStore com supabase-js (service role, no servidor).
// Só `import type` do supabase-js: o cliente é criado pela Edge Function.

export const TX_JOB_COLUMNS =
  'id, type, amount_cents, category_id, occurred_on, confirmation_status, deleted_at, planned_item_id, payment_method, person_id, institution_id, source, merchant_normalized';
const PLANNED_COLUMNS =
  'id, source_type, income_source_id, fixed_expense_id, competence_month, due_date, amount_cents, status';

async function must<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error instanceof Error ? error : new Error(JSON.stringify(error));
  return data as T;
}

/** A API devolve no máximo 1000 linhas por chamada (max_rows): busca em páginas. */
export const PAGE_SIZE = 1000;

async function loadTransactions(
  db: SupabaseClient,
  h: string,
  start: string,
  end: string,
): Promise<HouseholdData['rows']['transactions']> {
  const out: HouseholdData['rows']['transactions'] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const page = await must<HouseholdData['rows']['transactions']>(
      db
        .from('transactions')
        .select(TX_JOB_COLUMNS)
        .eq('household_id', h)
        .gte('competence_month', start)
        .lt('competence_month', end)
        .is('deleted_at', null)
        .order('id')
        .range(from, from + PAGE_SIZE - 1),
    );
    out.push(...page);
    if (page.length < PAGE_SIZE) return out;
  }
}

export function supabaseStore(db: SupabaseClient): DailyCheckStore {
  return {
    async listHouseholds() {
      const rows = await must<{ id: string }[]>(db.from('households').select('id').order('id'));
      return rows.map((r) => r.id);
    },

    async ensureMonth(householdId, month) {
      await must(
        db.rpc('job_ensure_month', { p_household: householdId, p_month: monthStart(month) }),
      );
    },

    async loadHousehold(h, from: Month, to: Month): Promise<HouseholdData> {
      const start = monthStart(from);
      const end = monthStart(addMonths(to, 1));
      const [categories, incomes, fixed, planned, budgets, transactions, pendingReview, settings] =
        await Promise.all([
          must<HouseholdData['categories']>(
            db
              .from('categories')
              .select('id, name, kind')
              .or(`household_id.is.null,household_id.eq.${h}`),
          ),
          must<HouseholdData['incomes']>(
            db
              .from('income_sources')
              .select('id, name, category_id, person_id')
              .eq('household_id', h),
          ),
          must<HouseholdData['fixed']>(
            db
              .from('fixed_expenses')
              .select('id, name, category_id, person_id, payment_method')
              .eq('household_id', h),
          ),
          must<HouseholdData['rows']['planned']>(
            db
              .from('planned_items')
              .select(PLANNED_COLUMNS)
              .eq('household_id', h)
              .gte('competence_month', start)
              .lt('competence_month', end),
          ),
          must<HouseholdData['rows']['budgets']>(
            db
              .from('budgets')
              .select('category_id, competence_month, limit_cents')
              .eq('household_id', h)
              .gte('competence_month', start)
              .lt('competence_month', end),
          ),
          loadTransactions(db, h, start, end),
          must<HouseholdData['pendingReview']>(
            db
              .from('transactions')
              .select('id, amount_cents, created_at, possible_duplicate_of')
              .eq('household_id', h)
              .eq('confirmation_status', 'pending_review')
              .is('deleted_at', null),
          ),
          must<HouseholdData['settings'][]>(
            db
              .from('alert_settings')
              .select(
                'budget_thresholds, pace_margin_pp, due_soon_days, income_late_days, disabled_kinds',
              )
              .eq('household_id', h),
          ),
        ]);
      return {
        categories,
        incomes,
        fixed,
        rows: { planned, budgets, transactions },
        pendingReview,
        settings: settings[0] ?? null,
      };
    },

    async insertAlerts(rows) {
      if (!rows.length) return [];
      return must<StoredAlert[]>(
        db
          .from('alerts')
          .upsert(rows, { onConflict: 'household_id,dedupe_key', ignoreDuplicates: true })
          .select('id, kind, severity, payload, impact_cents'),
      );
    },

    async closingExists(h, month) {
      const rows = await must<{ id: string }[]>(
        db
          .from('monthly_closings')
          .select('id')
          .eq('household_id', h)
          .eq('competence_month', monthStart(month)),
      );
      return rows.length > 0;
    },

    async insertClosing(row) {
      await must(
        db
          .from('monthly_closings')
          .upsert(row, { onConflict: 'household_id,competence_month', ignoreDuplicates: true }),
      );
    },

    async listSubscriptions(h) {
      return must(
        db
          .from('push_subscriptions')
          .select('id, endpoint, p256dh, auth, show_details, failure_count')
          .eq('household_id', h),
      );
    },

    async markNotified(ids) {
      if (!ids.length) return;
      await must(db.from('alerts').update({ notified_at: new Date().toISOString() }).in('id', ids));
    },

    async recordDelivery(sub, result) {
      if (result === 'gone' || (result === 'error' && sub.failure_count + 1 >= MAX_PUSH_FAILURES)) {
        await must(db.from('push_subscriptions').delete().eq('id', sub.id));
      } else if (result === 'ok') {
        await must(
          db
            .from('push_subscriptions')
            .update({ failure_count: 0, last_success_at: new Date().toISOString() })
            .eq('id', sub.id),
        );
      } else {
        await must(
          db
            .from('push_subscriptions')
            .update({ failure_count: sub.failure_count + 1 })
            .eq('id', sub.id),
        );
      }
    },
  };
}
