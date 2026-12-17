import { formatBRL } from '@contai/shared';
import type { MonthSummary } from './types';

export type InsightTone = 'positive' | 'info' | 'warning' | 'negative';

export interface Insight {
  kind: 'no_income' | 'planned_deficit' | 'planned_surplus' | 'fixed_heavy' | 'fixed_share';
  tone: InsightTone;
  message: string;
}

/** Limite a partir do qual as despesas fixas pesam demais na renda. */
export const FIXED_HEAVY_RATIO = 0.5;

const pct = (ratio: number) => `${Math.round(ratio * 100)}%`;

/**
 * Mensagens da fotografia financeira. Texto gerado só a partir do resultado
 * do motor determinístico — nenhum número é estimado aqui.
 * Ordenadas por prioridade (mais grave primeiro).
 */
export function planningInsights(s: MonthSummary): Insight[] {
  if (s.income.plannedCents === 0) {
    return [
      {
        kind: 'no_income',
        tone: 'info',
        message:
          'Você ainda não cadastrou receitas. Sem elas, não dá para calcular quanto da renda está comprometido.',
      },
    ];
  }

  const out: Insight[] = [];
  const planned = s.balances.plannedCents;

  if (planned < 0) {
    out.push({
      kind: 'planned_deficit',
      tone: 'negative',
      message: `Seu planejamento fecha negativo em ${formatBRL(-planned)}. Vale revisar o orçamento variável ou as despesas fixas.`,
    });
  }

  const fixedRatio = s.income.committedByFixedRatio;
  if (fixedRatio !== null) {
    out.push(
      fixedRatio > FIXED_HEAVY_RATIO
        ? {
            kind: 'fixed_heavy',
            tone: 'warning',
            message: `Suas despesas fixas consomem ${pct(fixedRatio)} da renda. Acima de 50%, sobra pouca margem para imprevistos.`,
          }
        : {
            kind: 'fixed_share',
            tone: 'info',
            message: `Suas despesas fixas consomem ${pct(fixedRatio)} da renda mensal.`,
          },
    );
  }

  if (planned > 0) {
    out.push({
      kind: 'planned_surplus',
      tone: 'positive',
      message: `Depois das contas e do orçamento, sobram ${formatBRL(planned)} no mês. Você pode guardar esse valor.`,
    });
  }

  return out;
}
