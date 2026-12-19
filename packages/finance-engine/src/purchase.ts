import { addMonths, assertCents } from '@contai/shared';
import type { Cents, Month } from '@contai/shared';
import { computeMonthSummary } from './month-summary';
import type { BudgetStatus, EngineInput, MonthSummary } from './types';

// ---------------------------------------------------------------------------
// Simulação de compra (Etapa 9). A compra entra como um gasto hipotético de hoje
// no mesmo motor que calcula o mês: o "antes" e o "depois" saem das mesmas
// fórmulas (doc 04 §4.2), sem estimativa nova. Nada é gravado.
//
// Meses seguintes: a base é a sobra planejada do mês atual (renda prevista −
// fixas − orçamento variável), supondo que o plano se repete.
// ---------------------------------------------------------------------------

export const MAX_INSTALLMENTS = 24;
/** Abaixo de 10% da renda prevista, a sobra é considerada apertada. */
export const TIGHT_RATIO = 0.1;

export interface PurchaseInput {
  amountCents: Cents;
  /** 1 = à vista. */
  installments: number;
  categoryId: string | null;
  /** Primeira parcela só no mês seguinte (ex.: cartão de crédito já fechado). */
  firstInNextMonth: boolean;
}

export type PurchaseVerdict = 'fits' | 'tight' | 'does_not_fit';

export interface PurchaseMonth {
  month: Month;
  installmentCents: Cents;
  /** Base do mês: disponível atual (mês corrente) ou sobra planejada (seguintes). */
  beforeCents: Cents;
  afterCents: Cents;
}

export interface PurchaseSimulation {
  installments: Cents[];
  current: {
    availableBeforeCents: Cents;
    availableAfterCents: Cents;
    dailyLimitBeforeCents: Cents;
    dailyLimitAfterCents: Cents;
    category: {
      categoryId: string;
      limitCents: Cents;
      spentBeforeCents: Cents;
      spentAfterCents: Cents;
      remainingAfterCents: Cents;
      statusBefore: BudgetStatus;
      statusAfter: BudgetStatus;
    } | null;
  };
  months: PurchaseMonth[];
  verdict: PurchaseVerdict;
}

export class PurchaseInputError extends Error {}

/** Divide em parcelas inteiras; o resto dos centavos vai na primeira. */
export function splitInstallments(amountCents: Cents, n: number): Cents[] {
  const base = Math.floor(amountCents / n);
  return Array.from({ length: n }, (_, i) => (i === 0 ? base + (amountCents - base * n) : base));
}

export function simulatePurchase(input: EngineInput, purchase: PurchaseInput): PurchaseSimulation {
  assertCents(purchase.amountCents);
  if (purchase.amountCents <= 0) throw new PurchaseInputError('Valor deve ser maior que zero');
  if (
    !Number.isInteger(purchase.installments) ||
    purchase.installments < 1 ||
    purchase.installments > MAX_INSTALLMENTS
  ) {
    throw new PurchaseInputError(`Parcelas devem ir de 1 a ${MAX_INSTALLMENTS}`);
  }
  if (purchase.categoryId && !input.categories.some((c) => c.id === purchase.categoryId)) {
    throw new PurchaseInputError('Categoria desconhecida');
  }
  const before = computeMonthSummary(input);
  if (before.time.phase !== 'current')
    throw new PurchaseInputError('A simulação vale só para o mês atual');

  const parts = splitInstallments(purchase.amountCents, purchase.installments);
  const offset = purchase.firstInNextMonth ? 1 : 0;
  const thisMonthCents = offset === 0 ? parts[0]! : 0;

  const after: MonthSummary =
    thisMonthCents > 0
      ? computeMonthSummary({
          ...input,
          transactions: [
            ...input.transactions,
            {
              id: '__simulacao__',
              type: 'expense',
              amountCents: thisMonthCents,
              categoryId: purchase.categoryId,
              occurredOn: input.today,
              confirmationStatus: 'confirmed',
              deleted: false,
              plannedItemId: null,
            },
          ],
        })
      : before;

  const catBefore = purchase.categoryId
    ? before.categories.find((c) => c.categoryId === purchase.categoryId)
    : undefined;
  const catAfter = purchase.categoryId
    ? after.categories.find((c) => c.categoryId === purchase.categoryId)
    : undefined;

  const planned = before.balances.plannedCents;
  const months: PurchaseMonth[] = [];
  const lastIndex = offset + parts.length - 1;
  for (let i = 0; i <= lastIndex; i++) {
    const installment = i >= offset ? parts[i - offset]! : 0;
    const beforeCents = i === 0 ? before.balances.availableCents : planned;
    const afterCents = i === 0 ? after.balances.availableCents : planned - installment;
    months.push({
      month: addMonths(input.month, i),
      installmentCents: installment,
      beforeCents,
      afterCents,
    });
  }

  const tightLine = Math.round(before.income.plannedCents * TIGHT_RATIO);
  const afters = months.filter((m) => m.installmentCents > 0).map((m) => m.afterCents);
  const verdict: PurchaseVerdict = afters.some((v) => v < 0)
    ? 'does_not_fit'
    : afters.some((v) => v < tightLine)
      ? 'tight'
      : 'fits';

  return {
    installments: parts,
    current: {
      availableBeforeCents: before.balances.availableCents,
      availableAfterCents: after.balances.availableCents,
      dailyLimitBeforeCents: before.dailyLimitCents,
      dailyLimitAfterCents: after.dailyLimitCents,
      category:
        catBefore && catAfter
          ? {
              categoryId: catBefore.categoryId,
              limitCents: catBefore.limitCents,
              spentBeforeCents: catBefore.spentCents,
              spentAfterCents: catAfter.spentCents,
              remainingAfterCents: catAfter.remainingCents,
              statusBefore: catBefore.status,
              statusAfter: catAfter.status,
            }
          : null,
    },
    months,
    verdict,
  };
}
