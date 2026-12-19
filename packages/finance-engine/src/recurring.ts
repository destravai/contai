import { addMonths, dayOfMonth } from '@contai/shared';
import type { Cents, LocalDate, Month } from '@contai/shared';
import { RECURRENCE_MIN_MONTHS, RECURRENCE_TOLERANCE } from './closing';
import { isCountable } from './month-summary';
import type { EngineInput } from './types';

// ---------------------------------------------------------------------------
// Sugestões de despesa fixa a partir de gastos recorrentes (Etapa 9).
// Mesma regra do fechamento (≥ 3 meses, valor ± 10% da mediana), mais:
// - ainda ativa: apareceu no mês atual ou no anterior;
// - não é lançamento de conta prevista (já é fixa) nem foi ignorada pelo usuário;
// - não bate com o nome de uma despesa fixa já cadastrada.
// O resultado só preenche um formulário: a despesa fixa só existe depois que o
// usuário confere e salva.
// ---------------------------------------------------------------------------

export interface RecurringSuggestion {
  merchant: string;
  months: Month[];
  /** Média mensal dos meses em que apareceu. */
  averageCents: Cents;
  /** Dia do mês mais comum da cobrança (mediana do primeiro lançamento de cada mês). */
  typicalDay: number;
  /** Categoria mais usada nesses lançamentos (`null` se nunca categorizado). */
  categoryId: string | null;
  lastOn: LocalDate;
}

export interface RecurringOptions {
  currentMonth: Month;
  /** Nomes das despesas fixas cadastradas (ativas ou não). */
  fixedNames: string[];
  /** Estabelecimentos que o usuário mandou ignorar. */
  dismissed: string[];
}

export const normalizeName = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

interface Acc {
  perMonth: Map<Month, Cents>;
  firstDay: Map<Month, number>;
  categories: Map<string, { count: number; last: LocalDate }>;
  linkedToPlanned: boolean;
  lastOn: LocalDate;
}

export function suggestRecurringFixed(
  months: EngineInput[],
  opts: RecurringOptions,
): RecurringSuggestion[] {
  const byMerchant = new Map<string, Acc>();
  for (const input of months) {
    for (const t of input.transactions) {
      if (t.type !== 'expense' || !t.merchant || !isCountable(t, input.month)) continue;
      const acc: Acc = byMerchant.get(t.merchant) ?? {
        perMonth: new Map(),
        firstDay: new Map(),
        categories: new Map(),
        linkedToPlanned: false,
        lastOn: t.occurredOn,
      };
      if (t.plannedItemId || t.source === 'planned') acc.linkedToPlanned = true;
      acc.perMonth.set(input.month, (acc.perMonth.get(input.month) ?? 0) + t.amountCents);
      const day = dayOfMonth(t.occurredOn);
      acc.firstDay.set(input.month, Math.min(acc.firstDay.get(input.month) ?? 31, day));
      if (t.categoryId) {
        const c = acc.categories.get(t.categoryId) ?? { count: 0, last: t.occurredOn };
        c.count += 1;
        if (t.occurredOn > c.last) c.last = t.occurredOn;
        acc.categories.set(t.categoryId, c);
      }
      if (t.occurredOn > acc.lastOn) acc.lastOn = t.occurredOn;
      byMerchant.set(t.merchant, acc);
    }
  }

  const dismissed = new Set(opts.dismissed.map(normalizeName));
  const fixedNames = opts.fixedNames.map(normalizeName).filter(Boolean);
  const recentFrom = addMonths(opts.currentMonth, -1);
  const out: RecurringSuggestion[] = [];

  for (const [merchant, acc] of byMerchant) {
    if (acc.linkedToPlanned || acc.perMonth.size < RECURRENCE_MIN_MONTHS) continue;
    const key = normalizeName(merchant);
    if (dismissed.has(key)) continue;
    if (fixedNames.some((n) => n === key || key.includes(n) || n.includes(key))) continue;
    const monthsSeen = [...acc.perMonth.keys()].sort();
    if (monthsSeen[monthsSeen.length - 1]! < recentFrom) continue;
    const values = [...acc.perMonth.values()];
    const med = median(values);
    if (!values.every((v) => Math.abs(v - med) <= med * RECURRENCE_TOLERANCE)) continue;

    let categoryId: string | null = null;
    let best = { count: 0, last: '' };
    for (const [id, c] of acc.categories) {
      if (c.count > best.count || (c.count === best.count && c.last > best.last)) {
        categoryId = id;
        best = c;
      }
    }
    out.push({
      merchant,
      months: monthsSeen,
      averageCents: Math.round(values.reduce((a, v) => a + v, 0) / values.length),
      typicalDay: Math.round(median([...acc.firstDay.values()])),
      categoryId,
      lastOn: acc.lastOn,
    });
  }
  return out.sort(
    (a, b) => b.averageCents - a.averageCents || a.merchant.localeCompare(b.merchant),
  );
}
