import { Repeat } from 'lucide-react';
import type { RecurringSuggestion } from '@contai/finance-engine';
import { addMonths, formatBRL, formatMonthBR, monthOf, today } from '@contai/shared';
import { Button } from '../../design-system';
import type { CategoryRow } from '../../lib/db-types';
import type { FixedInput } from '../planning/api';
import { useDismissRecurrence, useRecurringSuggestions } from './api';
import styles from './Projections.module.css';

/** Formulário de despesa fixa preenchido a partir de uma recorrência detectada. */
export interface FixedDraft {
  draft: FixedInput;
  merchant: string;
  note: string | null;
}

const titleCase = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^|\s)\S/g, (c) => c.toUpperCase())
    .slice(0, 60);

export function draftFromSuggestion(
  s: RecurringSuggestion,
  fixedCategories: CategoryRow[],
  todayDate: string = today(),
): FixedDraft {
  const month = monthOf(todayDate);
  // Já cobrado neste mês: começa no próximo, para não contar a cobrança em dobro.
  const chargedThisMonth = monthOf(s.lastOn) === month;
  const startMonth = chargedThisMonth ? addMonths(month, 1) : month;
  const category =
    fixedCategories.find((c) => c.id === s.categoryId) ??
    fixedCategories.find((c) => c.slug === 'outros-fixos') ??
    fixedCategories[0];
  return {
    merchant: s.merchant,
    note: chargedThisMonth
      ? `Começa em ${formatMonthBR(startMonth)}, porque a cobrança deste mês já foi lançada.`
      : null,
    draft: {
      category_id: category?.id ?? '',
      person_id: null,
      name: titleCase(s.merchant),
      amount_cents: s.averageCents,
      due_day: Math.min(31, Math.max(1, s.typicalDay)),
      recurrence: 'monthly',
      installments_total: null,
      payment_method: null,
      starts_on: `${startMonth}-01`,
    },
  };
}

export function RecurringSuggestions({
  fixedCategories,
  onUse,
}: {
  fixedCategories: CategoryRow[];
  onUse: (draft: FixedDraft) => void;
}) {
  const { suggestions } = useRecurringSuggestions();
  const dismiss = useDismissRecurrence();
  if (!suggestions || suggestions.length === 0) return null;

  return (
    <section className={styles.suggestions} aria-labelledby="recorrentes-titulo">
      <h3 id="recorrentes-titulo">
        <Repeat size={16} aria-hidden="true" /> Parecem contas fixas
      </h3>
      <p className={styles.muted}>
        Estes gastos se repetiram com valor parecido em 3 meses ou mais. Quer cadastrar como despesa
        fixa?
      </p>
      <ul className={styles.list}>
        {suggestions.map((s) => (
          <li key={s.merchant} className={styles.suggestion}>
            <span className={styles.suggestionText}>
              <strong>{s.merchant}</strong>
              <small>
                cerca de {formatBRL(s.averageCents)}/mês · por volta do dia {s.typicalDay} ·{' '}
                {s.months.length} meses
              </small>
            </span>
            <span className={styles.suggestionActions}>
              <Button
                size="small"
                variant="secondary"
                onClick={() => dismiss.mutate(s.merchant)}
                disabled={dismiss.isPending}
              >
                Ignorar
              </Button>
              <Button size="small" onClick={() => onUse(draftFromSuggestion(s, fixedCategories))}>
                Adicionar como fixa
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
