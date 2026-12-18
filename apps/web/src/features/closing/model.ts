import type { BudgetProposal } from '@contai/finance-engine';
import { addMonths, monthOf, today, type Month } from '@contai/shared';

/** Último mês que já pode ser fechado (o anterior ao atual). */
export function lastClosableMonth(todayDate = today()): Month {
  return addMonths(monthOf(todayDate), -1);
}

/** `?mes=` válido e já encerrado; senão, o último mês fechável. */
export function parseClosingMonth(raw: string | null, todayDate = today()): Month {
  const max = lastClosableMonth(todayDate);
  if (!raw || !/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) return max;
  return raw > max ? max : raw;
}

export type ProposalEdits = Record<string, number>;

export function initialEdits(p: BudgetProposal): ProposalEdits {
  return Object.fromEntries(p.lines.map((l) => [l.categoryId, l.proposedCents]));
}

/** Totais da proposta como editada: o saldo planejado acompanha cada ajuste. */
export function proposalTotals(p: BudgetProposal, edits: ProposalEdits) {
  const totalCents = p.lines.reduce((s, l) => s + (edits[l.categoryId] ?? l.proposedCents), 0);
  return {
    totalCents,
    plannedBalanceCents: p.plannedIncomeCents - p.plannedFixedCents - totalCents,
  };
}

/** Variação entre dois valores para "vs. mês anterior" (null sem base). */
export function deltaRatio(current: number, previous: number | null | undefined): number | null {
  if (previous === null || previous === undefined || previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}
