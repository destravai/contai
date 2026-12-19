import { assertCents, monthOf } from '@contai/shared';
import type { Cents, LocalDate, Month } from '@contai/shared';

// ---------------------------------------------------------------------------
// Metas de economia (Etapa 9). Funções puras: o valor guardado é a soma dos
// depósitos (retiradas são negativas) que o usuário registrou; nada é estimado.
// ---------------------------------------------------------------------------

export interface GoalContribution {
  amountCents: Cents;
  occurredOn: LocalDate;
}

export interface GoalInput {
  targetCents: Cents;
  /** Prazo opcional. */
  targetDate: LocalDate | null;
  /** Data de criação da meta (início do ritmo esperado). */
  startedOn: LocalDate;
  contributions: GoalContribution[];
}

export type GoalStatus = 'done' | 'no_deadline' | 'on_track' | 'behind' | 'overdue';

export interface GoalProgress {
  savedCents: Cents;
  remainingCents: Cents;
  /** 0–1 (limitado). */
  ratio: number;
  status: GoalStatus;
  /** Meses até o prazo contando o atual; `null` sem prazo. 0 = prazo vencido. */
  monthsLeft: number | null;
  /** Quanto guardar por mês para chegar no prazo; `null` sem prazo ou concluída. */
  monthlyNeededCents: Cents | null;
  /** Quanto já deveria estar guardado num ritmo linear; `null` sem prazo. */
  expectedByNowCents: Cents | null;
}

const dayNumber = (d: LocalDate) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));

function monthsBetween(from: Month, to: Month): number {
  return (+to.slice(0, 4) - +from.slice(0, 4)) * 12 + (+to.slice(5, 7) - +from.slice(5, 7));
}

export function goalProgress(goal: GoalInput, today: LocalDate): GoalProgress {
  assertCents(goal.targetCents);
  let saved = 0;
  for (const c of goal.contributions) {
    if (c.occurredOn <= today) saved += assertCents(c.amountCents);
  }
  saved = Math.max(0, saved);
  const remaining = Math.max(0, goal.targetCents - saved);
  const ratio = goal.targetCents > 0 ? Math.min(1, saved / goal.targetCents) : 1;
  const base = { savedCents: saved, remainingCents: remaining, ratio };

  if (remaining === 0) {
    return {
      ...base,
      status: 'done',
      monthsLeft: null,
      monthlyNeededCents: null,
      expectedByNowCents: null,
    };
  }
  if (!goal.targetDate) {
    return {
      ...base,
      status: 'no_deadline',
      monthsLeft: null,
      monthlyNeededCents: null,
      expectedByNowCents: null,
    };
  }
  if (goal.targetDate < today) {
    return {
      ...base,
      status: 'overdue',
      monthsLeft: 0,
      monthlyNeededCents: remaining,
      expectedByNowCents: goal.targetCents,
    };
  }
  const monthsLeft = monthsBetween(monthOf(today), monthOf(goal.targetDate)) + 1;
  const total = dayNumber(goal.targetDate) - dayNumber(goal.startedOn);
  const elapsed = Math.max(0, dayNumber(today) - dayNumber(goal.startedOn));
  const expected =
    total <= 0
      ? goal.targetCents
      : Math.min(goal.targetCents, Math.round((goal.targetCents * elapsed) / total));
  return {
    ...base,
    status: saved >= expected ? 'on_track' : 'behind',
    monthsLeft,
    monthlyNeededCents: Math.ceil(remaining / monthsLeft),
    expectedByNowCents: expected,
  };
}

export interface GoalsPlanFit {
  /** Soma do que as metas com prazo pedem por mês. */
  monthlyNeededCents: Cents;
  /** Sobra planejada do mês (renda prevista − fixas − orçamento variável). */
  plannedBalanceCents: Cents;
  fits: boolean;
  /** Quanto falta na sobra planejada para cobrir as metas (0 se cabe). */
  shortfallCents: Cents;
}

/** As metas cabem na sobra planejada do mês? */
export function goalsFitPlan(progress: GoalProgress[], plannedBalanceCents: Cents): GoalsPlanFit {
  const needed = progress.reduce((a, p) => a + (p.monthlyNeededCents ?? 0), 0);
  const shortfall = Math.max(0, needed - Math.max(0, plannedBalanceCents));
  return {
    monthlyNeededCents: needed,
    plannedBalanceCents,
    fits: shortfall === 0,
    shortfallCents: shortfall,
  };
}
