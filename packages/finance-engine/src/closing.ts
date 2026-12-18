import { addMonths } from '@contai/shared';
import type { Cents, Month } from '@contai/shared';
import { spendingByCategory } from './dashboard';
import { computeMonthSummary, isCountable } from './month-summary';
import type { EngineInput, MonthSummary } from './types';

// ---------------------------------------------------------------------------
// Fechamento mensal (doc 04 §4.7). Função pura: congela o resumo do mês, compara
// com o anterior e propõe o orçamento do mês seguinte. A proposta só vira
// orçamento depois que o usuário confirma.
// ---------------------------------------------------------------------------

/** Pesos da média dos últimos 3 meses: o mês fechado pesa mais. */
export const PROPOSAL_WEIGHTS = [3, 2, 1] as const;
/** Valores propostos são arredondados para múltiplos de R$ 10. */
export const PROPOSAL_STEP_CENTS = 1_000;
/** Recorrência: mesmo estabelecimento em ≥ 3 meses, com valor ± 10% da mediana. */
export const RECURRENCE_MIN_MONTHS = 3;
export const RECURRENCE_TOLERANCE = 0.1;

export interface ClosingInput {
  /** Meses em ordem cronológica, terminando no mês a fechar (até 6). */
  months: EngineInput[];
  /** Previsto do mês seguinte (receitas e fixas já cadastradas). */
  next: { month: Month; plannedIncomeCents: Cents; plannedFixedCents: Cents };
}

export interface BudgetDiff {
  categoryId: string;
  limitCents: Cents;
  spentCents: Cents;
  /** Gasto − orçamento (positivo = acima). */
  diffCents: Cents;
}

export interface Recurrence {
  merchant: string;
  months: Month[];
  averageCents: Cents;
}

export interface ProposalLine {
  categoryId: string;
  /** Média ponderada dos meses com dados (antes do limite). */
  basisCents: Cents;
  proposedCents: Cents;
  currentLimitCents: Cents;
}

export interface BudgetProposal {
  month: Month;
  lines: ProposalLine[];
  totalCents: Cents;
  plannedIncomeCents: Cents;
  plannedFixedCents: Cents;
  /** Renda − fixas − orçamento proposto (nunca negativo, salvo se as fixas já passam a renda). */
  plannedBalanceCents: Cents;
  /** A média foi reduzida para o saldo planejado não ficar negativo. */
  scaled: boolean;
}

export interface MonthlyClosing {
  month: Month;
  summary: MonthSummary;
  previous: { month: Month; incomeCents: Cents; expensesCents: Cents; resultCents: Cents } | null;
  result: { incomeCents: Cents; expensesCents: Cents; resultCents: Cents };
  overBudget: BudgetDiff[];
  underBudget: BudgetDiff[];
  recurrences: Recurrence[];
  proposal: BudgetProposal;
}

const roundUp = (v: number) => Math.ceil(v / PROPOSAL_STEP_CENTS) * PROPOSAL_STEP_CENTS;
const roundDown = (v: number) => Math.floor(v / PROPOSAL_STEP_CENTS) * PROPOSAL_STEP_CENTS;

function hasData(input: EngineInput): boolean {
  return input.transactions.some((t) => isCountable(t, input.month));
}

export function detectRecurrences(months: EngineInput[]): Recurrence[] {
  const byMerchant = new Map<string, Map<Month, Cents>>();
  for (const input of months) {
    for (const t of input.transactions) {
      if (t.type !== 'expense' || !t.merchant || !isCountable(t, input.month)) continue;
      const perMonth = byMerchant.get(t.merchant) ?? new Map<Month, Cents>();
      perMonth.set(input.month, (perMonth.get(input.month) ?? 0) + t.amountCents);
      byMerchant.set(t.merchant, perMonth);
    }
  }
  const out: Recurrence[] = [];
  for (const [merchant, perMonth] of byMerchant) {
    if (perMonth.size < RECURRENCE_MIN_MONTHS) continue;
    const values = [...perMonth.values()].sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    const med = values.length % 2 ? values[mid]! : (values[mid - 1]! + values[mid]!) / 2;
    const steady = values.every((v) => Math.abs(v - med) <= med * RECURRENCE_TOLERANCE);
    if (!steady) continue;
    out.push({
      merchant,
      months: [...perMonth.keys()].sort(),
      averageCents: Math.round(values.reduce((a, v) => a + v, 0) / values.length),
    });
  }
  return out.sort((a, b) => b.averageCents - a.averageCents);
}

export function proposeBudgets(
  months: EngineInput[],
  summary: MonthSummary,
  next: ClosingInput['next'],
): BudgetProposal {
  const recent = months.slice(-PROPOSAL_WEIGHTS.length).reverse(); // mês fechado primeiro
  const variable = new Set(
    months
      .at(-1)!
      .categories.filter((c) => c.kind === 'variable')
      .map((c) => c.id),
  );
  const spentBy = recent.map(
    (m) => new Map(spendingByCategory(m).map((c) => [c.categoryId ?? '', c.spentCents])),
  );
  const currentLimit = new Map(summary.categories.map((c) => [c.categoryId, c.limitCents]));

  const lines: ProposalLine[] = [];
  for (const categoryId of variable) {
    let weighted = 0;
    let weights = 0;
    recent.forEach((m, i) => {
      if (!hasData(m)) return;
      weighted += (spentBy[i]!.get(categoryId) ?? 0) * PROPOSAL_WEIGHTS[i]!;
      weights += PROPOSAL_WEIGHTS[i]!;
    });
    const limit = currentLimit.get(categoryId) ?? 0;
    const basis = weights > 0 ? Math.round(weighted / weights) : limit;
    if (basis <= 0 && limit <= 0) continue;
    lines.push({
      categoryId,
      basisCents: basis,
      proposedCents: roundUp(basis),
      currentLimitCents: limit,
    });
  }

  const room = next.plannedIncomeCents - next.plannedFixedCents;
  let total = lines.reduce((a, l) => a + l.proposedCents, 0);
  let scaled = false;
  if (total > room) {
    scaled = true;
    const factor = room > 0 ? room / total : 0;
    for (const l of lines) l.proposedCents = roundDown(l.proposedCents * factor);
    total = lines.reduce((a, l) => a + l.proposedCents, 0);
  }
  lines.sort((a, b) => b.proposedCents - a.proposedCents);

  return {
    month: next.month,
    lines,
    totalCents: total,
    plannedIncomeCents: next.plannedIncomeCents,
    plannedFixedCents: next.plannedFixedCents,
    plannedBalanceCents: room - total,
    scaled,
  };
}

export function buildClosing(input: ClosingInput): MonthlyClosing {
  const target = input.months.at(-1);
  if (!target) throw new Error('Fechamento sem mês');
  const summary = computeMonthSummary(target);
  const prevInput = input.months.find((m) => m.month === addMonths(target.month, -1));
  const prev = prevInput ? computeMonthSummary(prevInput) : null;

  const diffs: BudgetDiff[] = summary.categories
    .filter((c) => c.limitCents > 0)
    .map((c) => ({
      categoryId: c.categoryId,
      limitCents: c.limitCents,
      spentCents: c.spentCents,
      diffCents: c.spentCents - c.limitCents,
    }));

  return {
    month: target.month,
    summary,
    previous:
      prev && prevInput && hasData(prevInput)
        ? {
            month: prev.month,
            incomeCents: prev.income.realizedCents,
            expensesCents: prev.expenses.realizedCents,
            resultCents: prev.income.realizedCents - prev.expenses.realizedCents,
          }
        : null,
    result: {
      incomeCents: summary.income.realizedCents,
      expensesCents: summary.expenses.realizedCents,
      resultCents: summary.income.realizedCents - summary.expenses.realizedCents,
    },
    overBudget: diffs.filter((d) => d.diffCents > 0).sort((a, b) => b.diffCents - a.diffCents),
    underBudget: diffs.filter((d) => d.diffCents < 0).sort((a, b) => a.diffCents - b.diffCents),
    recurrences: detectRecurrences(input.months),
    proposal: proposeBudgets(input.months, summary, input.next),
  };
}
