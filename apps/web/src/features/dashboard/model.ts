import {
  OTHER_GROUP,
  type DailyPoint,
  type DashboardFilters,
  type MonthSummary,
  type ProjectionMethod,
} from '@contai/finance-engine';
import {
  formatBRL,
  monthOf,
  PAYMENT_METHOD_LABELS,
  today,
  type Month,
  type PaymentMethod,
  type TransactionSource,
} from '@contai/shared';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TYPES = new Set(['income', 'expense']);
const SOURCES = new Set(['manual', 'import', 'capture', 'planned']);

/** Parâmetros da URL do painel: mes, cat, tipo, pag, pessoa, inst, origem. */
export const FILTER_PARAMS = ['cat', 'tipo', 'pag', 'pessoa', 'inst', 'origem'] as const;

export function parseDashboardParams(params: URLSearchParams): {
  month: Month;
  filters: DashboardFilters;
} {
  const mes = params.get('mes') ?? '';
  const tipo = params.get('tipo') ?? '';
  const pag = params.get('pag') ?? '';
  const origem = params.get('origem') ?? '';
  const filters: DashboardFilters = {};
  if (params.get('cat')) filters.category = params.get('cat')!;
  if (TYPES.has(tipo)) filters.type = tipo as 'income' | 'expense';
  if (pag in PAYMENT_METHOD_LABELS) filters.paymentMethod = pag as PaymentMethod;
  if (params.get('pessoa')) filters.personId = params.get('pessoa')!;
  if (params.get('inst')) filters.institutionId = params.get('inst')!;
  if (SOURCES.has(origem)) filters.source = origem as TransactionSource;
  return { month: MONTH_RE.test(mes) ? mes : monthOf(today()), filters };
}

/** Link para Lançamentos com o mesmo recorte do painel (quando o filtro existe lá). */
export function transactionsLink(month: Month, f: DashboardFilters): string {
  const p = new URLSearchParams({ mes: month });
  if (f.category) p.set('cat', f.category);
  if (f.type) p.set('tipo', f.type);
  if (f.paymentMethod) p.set('pag', f.paymentMethod);
  if (f.personId) p.set('pessoa', f.personId);
  if (f.institutionId) p.set('inst', f.institutionId);
  if (f.source) p.set('origem', f.source);
  return `/lancamentos?${p.toString()}`;
}

const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });

export function formatPercent(ratio: number | null): string {
  return ratio === null ? '—' : percent.format(ratio).replace(/\u00a0/g, ' ');
}

export const PROJECTION_LABEL: Record<ProjectionMethod, string> = {
  pace: 'pelo ritmo de gastos até hoje',
  history: 'pela média dos últimos meses',
  budget: 'pelo orçamento (ainda é cedo para medir o ritmo)',
  closed: 'mês encerrado',
};

export interface Kpi {
  key: string;
  label: string;
  value: string;
  detail: string;
  negative?: boolean;
}

/** Os indicadores da seção 5 do briefing, todos lidos do resumo do motor. */
export function buildKpis(s: MonthSummary): Kpi[] {
  return [
    {
      key: 'income',
      label: 'Renda do mês',
      value: formatBRL(s.income.plannedCents),
      detail: `${formatBRL(s.income.realizedCents)} recebidos`,
    },
    {
      key: 'fixed',
      label: 'Despesas fixas',
      value: formatBRL(s.fixed.plannedCents),
      detail: `${formatBRL(s.fixed.paidCents)} pagas`,
    },
    {
      key: 'variable',
      label: 'Orçamento variável',
      value: formatBRL(s.variable.budgetCents),
      detail: `${formatBRL(s.variable.spentCents)} usados`,
    },
    {
      key: 'expenses',
      label: 'Despesas realizadas',
      value: formatBRL(s.expenses.realizedCents),
      detail:
        s.time.phase === 'past'
          ? 'no mês'
          : s.time.phase === 'future'
            ? 'mês ainda não começou'
            : 'no mês até hoje',
    },
    {
      key: 'planned',
      label: 'Saldo previsto',
      value: formatBRL(s.balances.plannedCents),
      detail: 'renda − fixas − orçamento',
      negative: s.balances.plannedCents < 0,
    },
    {
      key: 'committed',
      label: 'Comprometido',
      value: formatBRL(s.balances.committedCents),
      detail: 'contas a pagar + orçamento restante',
    },
    {
      key: 'incomeCommitted',
      label: 'Renda comprometida',
      value: formatPercent(s.income.committedByFixedRatio),
      detail: s.income.committedByFixedRatio === null ? 'sem renda prevista' : 'com despesas fixas',
    },
    {
      key: 'budgetUsed',
      label: 'Orçamento consumido',
      value: formatPercent(s.variable.consumedRatio),
      detail:
        s.variable.consumedRatio === null
          ? 'sem orçamento definido'
          : `de ${formatBRL(s.variable.budgetCents)}`,
    },
  ];
}

/** Gasto acumulado realizado + reta de projeção de hoje até o fim do mês. */
export function projectionLine(days: DailyPoint[], s: MonthSummary): (number | null)[] {
  if (s.time.phase !== 'current') return days.map(() => null);
  const todayIdx = days.findIndex((d) => d.future) - 1;
  if (todayIdx < 0) return days.map(() => null);
  const start = days[todayIdx]!.cumulativeExpenseCents ?? 0;
  const end = Math.max(start, s.projection.expensesCents);
  const span = days.length - 1 - todayIdx;
  return days.map((_, i) =>
    i < todayIdx
      ? null
      : span === 0
        ? end
        : Math.round(start + ((end - start) * (i - todayIdx)) / span),
  );
}

/** Diferença entre realizado e planejado no último dia com dado. */
export function paceGap(days: DailyPoint[]): { day: number; gapCents: number } | null {
  const last = [...days].reverse().find((d) => d.cumulativeExpenseCents !== null);
  if (!last) return null;
  return {
    day: last.day,
    gapCents: last.cumulativeExpenseCents! - last.plannedCumulativeExpenseCents,
  };
}

export function hasMovement(days: DailyPoint[]): boolean {
  return days.some((d) => d.incomeCents > 0 || d.expenseCents > 0);
}

export function monthShort(month: Month): string {
  const [y, m] = month.split('-').map(Number);
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y!, m! - 1, 15)))
    .replace('.', '');
  return month.slice(0, 4) === monthOf(today()).slice(0, 4)
    ? label
    : `${label}/${String(y).slice(2)}`;
}

export function isOtherGroup(id: string | null): boolean {
  return id === OTHER_GROUP;
}
