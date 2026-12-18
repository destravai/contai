import type { Alert, AlertKind, AlertSeverity } from '@contai/finance-engine';
import type { Month } from '@contai/shared';

/** Nome de cada tipo de alerta na configuração (doc 04 §4.6). */
export const KIND_LABEL: Record<AlertKind, string> = {
  budget_threshold: 'Orçamento da categoria atingindo os limites',
  pace: 'Gasto acima do ritmo do mês',
  closing_negative: 'Projeção de fechamento negativa',
  cash_risk: 'Risco de faltar dinheiro antes da próxima receita',
  bill_due: 'Conta perto do vencimento',
  bill_overdue: 'Conta vencida',
  income_late: 'Receita prevista não recebida',
  outlier: 'Gasto fora do padrão',
  category_increase: 'Categoria subindo em relação ao mês passado',
  review_pending: 'Lançamentos aguardando revisão',
  possible_duplicate: 'Possível lançamento repetido',
};

export const SEVERITY_LABEL: Record<AlertSeverity, string> = {
  critical: 'Urgente',
  warning: 'Atenção',
  info: 'Para saber',
};

/** Opções de limiar de orçamento oferecidas na configuração. */
export const THRESHOLD_OPTIONS = [50, 60, 75, 80, 90, 100] as const;

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** Para onde o alerta leva: a tela onde a pessoa resolve o assunto. */
export function alertLink(a: Pick<Alert, 'kind' | 'payload' | 'month'>): {
  to: string;
  label: string;
} {
  const month: Month = a.month;
  const cat = str(a.payload.categoryId);
  switch (a.kind) {
    case 'budget_threshold':
    case 'pace':
    case 'category_increase':
    case 'outlier':
      return {
        to: `/lancamentos?${new URLSearchParams({ mes: month, ...(cat ? { cat } : {}) })}`,
        label: 'Ver lançamentos',
      };
    case 'bill_due':
    case 'bill_overdue':
    case 'income_late':
      return { to: '/planejamento', label: 'Abrir planejamento' };
    case 'closing_negative':
    case 'cash_risk':
      return { to: `/painel?mes=${month}`, label: 'Ver painel' };
    case 'review_pending':
    case 'possible_duplicate':
      return { to: '/revisao', label: 'Revisar' };
  }
}
