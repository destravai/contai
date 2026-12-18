import { dayOfMonth, daysInMonth, formatBRL, formatDateBR, monthOf } from '@contai/shared';
import type { Cents, LocalDate, Month } from '@contai/shared';
import { realizedEvents } from './dashboard';
import { computeMonthSummary, isCountable } from './month-summary';
import type { EngineInput, EngineTransaction, MonthSummary } from './types';

// ---------------------------------------------------------------------------
// Alertas determinísticos (doc 04 §4.6). Nenhuma IA: cada alerta sai de uma regra
// com limiar configurável e carrega uma `dedupeKey` para não se repetir.
// ---------------------------------------------------------------------------

export type AlertKind =
  | 'budget_threshold'
  | 'pace'
  | 'closing_negative'
  | 'bill_due'
  | 'bill_overdue'
  | 'income_late'
  | 'outlier'
  | 'category_increase'
  | 'cash_risk'
  | 'review_pending'
  | 'possible_duplicate';

export const ALERT_KINDS: readonly AlertKind[] = [
  'budget_threshold',
  'pace',
  'closing_negative',
  'bill_due',
  'bill_overdue',
  'income_late',
  'outlier',
  'category_increase',
  'cash_risk',
  'review_pending',
  'possible_duplicate',
];

export type AlertSeverity = 'info' | 'warning' | 'critical';

export interface AlertSettings {
  /** Limiares de orçamento em %, em ordem crescente. */
  budgetThresholds: number[];
  /** Ritmo: % consumido acima do % do mês decorrido por mais que isto (pontos percentuais). */
  paceMarginPp: number;
  /** Ritmo só é avaliado a partir deste dia do mês. */
  paceFromDay: number;
  /** Vencimento próximo: até quantos dias antes. */
  dueSoonDays: number;
  /** Receita não recebida: dias de atraso. */
  incomeLateDays: number;
  /** Gasto fora do padrão: múltiplo da mediana da categoria. */
  outlierFactor: number;
  outlierMinSamples: number;
  /** Aumento de categoria: múltiplo do mesmo período do mês anterior e diferença mínima. */
  increaseFactor: number;
  increaseMinCents: Cents;
  /** Orçamentos abaixo disto não geram alertas de orçamento/ritmo. */
  minBudgetCents: Cents;
  /** Fila de revisão: horas até lembrar. */
  reviewAfterHours: number;
  disabledKinds: AlertKind[];
}

export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  budgetThresholds: [50, 75, 90, 100],
  paceMarginPp: 15,
  paceFromDay: 5,
  dueSoonDays: 3,
  incomeLateDays: 2,
  outlierFactor: 3,
  outlierMinSamples: 5,
  increaseFactor: 1.2,
  increaseMinCents: 5_000,
  minBudgetCents: 5_000,
  reviewAfterHours: 24,
  disabledKinds: [],
};

export interface AlertReviewState {
  pendingCount: number;
  /** Instante (ISO) do lançamento pendente mais antigo. */
  oldestPendingAt: string | null;
  duplicates: { id: string; amountCents: Cents | null }[];
}

export interface AlertInput {
  /** Mês corrente (o de `today`), já com o histórico para a projeção. */
  current: EngineInput;
  /** Mês anterior, para "aumento de categoria". */
  previous?: EngineInput;
  /** Lançamentos de meses anteriores, para a mediana de "gasto fora do padrão". */
  pastTransactions?: EngineTransaction[];
  review?: AlertReviewState;
  /** Instante atual (ISO), para a idade da fila de revisão. */
  now: string;
  settings?: Partial<AlertSettings>;
}

export type AlertPayload = Record<string, string | number | null>;

export interface Alert {
  kind: AlertKind;
  dedupeKey: string;
  severity: AlertSeverity;
  month: Month;
  /** Impacto estimado em centavos, para ordenar por relevância. */
  impactCents: Cents;
  payload: AlertPayload;
}

const SEVERITY_WEIGHT: Record<AlertSeverity, number> = { critical: 3, warning: 2, info: 1 };

export function settingsWithDefaults(s: Partial<AlertSettings> = {}): AlertSettings {
  const merged = { ...DEFAULT_ALERT_SETTINGS, ...s };
  return { ...merged, budgetThresholds: [...merged.budgetThresholds].sort((a, b) => a - b) };
}

function addDays(date: LocalDate, n: number): LocalDate {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function daysBetween(a: LocalDate, b: LocalDate): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function budgetSeverity(threshold: number): AlertSeverity {
  if (threshold >= 100) return 'critical';
  if (threshold >= 75) return 'warning';
  return 'info';
}

/** Itens previstos liquidados por um lançamento confirmado do mês. */
function settledIds(input: EngineInput): Set<string> {
  const ids = new Set<string>();
  for (const t of input.transactions) {
    if (t.plannedItemId && isCountable(t, input.month)) ids.add(t.plannedItemId);
  }
  return ids;
}

function spentByCategoryUntil(input: EngineInput, lastDay: number): Map<string, Cents> {
  const out = new Map<string, Cents>();
  for (const e of realizedEvents(input)) {
    if (e.type !== 'expense' || !e.categoryId) continue;
    if (dayOfMonth(e.date) > lastDay) continue;
    out.set(e.categoryId, (out.get(e.categoryId) ?? 0) + e.amountCents);
  }
  return out;
}

export function evaluateAlerts(input: AlertInput, summary?: MonthSummary): Alert[] {
  const cfg = settingsWithDefaults(input.settings);
  const cur = input.current;
  const s = summary ?? computeMonthSummary(cur);
  const month = cur.month;
  const today = cur.today;
  const current = s.time.phase === 'current';
  const alerts: Alert[] = [];
  const push = (a: Omit<Alert, 'month'>) => alerts.push({ ...a, month });

  const kindOf = new Map(cur.categories.map((c) => [c.id, c.kind]));

  // --- Orçamento por categoria: o maior limiar cruzado ---
  for (const c of s.categories) {
    if (c.limitCents < cfg.minBudgetCents || c.consumedRatio === null) continue;
    const pct = c.consumedRatio * 100;
    const crossed = cfg.budgetThresholds.filter((t) => pct >= t);
    const threshold = crossed.at(-1);
    if (threshold !== undefined) {
      push({
        kind: 'budget_threshold',
        dedupeKey: `budget:${threshold}:${c.categoryId}:${month}`,
        severity: budgetSeverity(threshold),
        impactCents: c.spentCents,
        payload: {
          categoryId: c.categoryId,
          threshold,
          spentCents: c.spentCents,
          limitCents: c.limitCents,
        },
      });
    }

    // --- Ritmo acima do necessário ---
    if (
      current &&
      s.time.daysElapsed >= cfg.paceFromDay &&
      c.status !== 'over' &&
      pct > (s.time.daysElapsed / s.time.daysInMonth) * 100 + cfg.paceMarginPp
    ) {
      push({
        kind: 'pace',
        dedupeKey: `pace:${c.categoryId}:${month}`,
        severity: 'warning',
        impactCents: c.spentCents - c.expectedByNowCents,
        payload: {
          categoryId: c.categoryId,
          consumedPct: Math.round(pct),
          elapsedPct: Math.round((s.time.daysElapsed / s.time.daysInMonth) * 100),
          spentCents: c.spentCents,
          limitCents: c.limitCents,
        },
      });
    }
  }

  // --- Fechamento negativo ---
  if (current && s.projection.closingBalanceCents < 0) {
    push({
      kind: 'closing_negative',
      dedupeKey: `closing-negative:${month}`,
      severity: 'critical',
      impactCents: -s.projection.closingBalanceCents,
      payload: { closingCents: s.projection.closingBalanceCents, method: s.projection.method },
    });
  }

  // --- Contas e receitas previstas ---
  const settled = settledIds(cur);
  const pendingPlanned = cur.planned.filter(
    (p) => p.status === 'pending' && !settled.has(p.id) && monthOf(p.dueDate) === month,
  );
  if (current) {
    for (const p of pendingPlanned) {
      if (p.kind === 'fixed_expense') {
        if (p.dueDate < today) {
          push({
            kind: 'bill_overdue',
            dedupeKey: `overdue:${p.id}`,
            severity: 'critical',
            impactCents: p.amountCents,
            payload: { plannedItemId: p.id, dueDate: p.dueDate, amountCents: p.amountCents },
          });
        } else if (p.dueDate <= addDays(today, cfg.dueSoonDays)) {
          push({
            kind: 'bill_due',
            dedupeKey: `due:${p.id}`,
            severity: 'warning',
            impactCents: p.amountCents,
            payload: {
              plannedItemId: p.id,
              dueDate: p.dueDate,
              amountCents: p.amountCents,
              inDays: daysBetween(today, p.dueDate),
            },
          });
        }
      } else if (p.dueDate <= addDays(today, -cfg.incomeLateDays)) {
        push({
          kind: 'income_late',
          dedupeKey: `income-late:${p.id}`,
          severity: 'warning',
          impactCents: p.amountCents,
          payload: { plannedItemId: p.id, dueDate: p.dueDate, amountCents: p.amountCents },
        });
      }
    }
  }

  // --- Gasto fora do padrão ---
  const monthExpenses = cur.transactions.filter(
    (t): t is EngineTransaction & { amountCents: Cents } =>
      isCountable(t, month) && t.type === 'expense' && t.categoryId !== null,
  );
  const pastByCategory = new Map<string, number[]>();
  for (const t of input.pastTransactions ?? []) {
    if (t.type !== 'expense' || !t.categoryId || t.amountCents === null) continue;
    if (t.deleted || t.confirmationStatus !== 'confirmed' || monthOf(t.occurredOn) >= month) {
      continue;
    }
    const list = pastByCategory.get(t.categoryId) ?? [];
    list.push(t.amountCents);
    pastByCategory.set(t.categoryId, list);
  }
  for (const t of monthExpenses) {
    if (t.plannedItemId) continue; // contas fixas têm valor combinado, não "padrão de gasto"
    const samples = [
      ...(pastByCategory.get(t.categoryId!) ?? []),
      ...monthExpenses
        .filter((o) => o.id !== t.id && o.categoryId === t.categoryId && !o.plannedItemId)
        .map((o) => o.amountCents),
    ];
    if (samples.length < cfg.outlierMinSamples) continue;
    const m = median(samples);
    if (m > 0 && t.amountCents > cfg.outlierFactor * m) {
      push({
        kind: 'outlier',
        dedupeKey: `outlier:${t.id}`,
        severity: 'warning',
        impactCents: Math.round(t.amountCents - m),
        payload: {
          transactionId: t.id,
          categoryId: t.categoryId,
          amountCents: t.amountCents,
          medianCents: Math.round(m),
        },
      });
    }
  }

  // --- Aumento de categoria (mesmo período do mês anterior) ---
  if (current && input.previous) {
    const day = dayOfMonth(today);
    const prevDays = daysInMonth(input.previous.month);
    const now = spentByCategoryUntil(cur, day);
    const before = spentByCategoryUntil(input.previous, Math.min(day, prevDays));
    for (const [categoryId, spent] of now) {
      if (kindOf.get(categoryId) !== 'variable') continue;
      const prev = before.get(categoryId) ?? 0;
      if (prev <= 0) continue;
      if (spent > cfg.increaseFactor * prev && spent - prev >= cfg.increaseMinCents) {
        push({
          kind: 'category_increase',
          dedupeKey: `increase:${categoryId}:${month}`,
          severity: 'info',
          impactCents: spent - prev,
          payload: { categoryId, spentCents: spent, previousCents: prev, day },
        });
      }
    }
  }

  // --- Risco de caixa antes da próxima receita ---
  // Sem saldo bancário de abertura, só avalia depois que alguma receita do mês entrou.
  if (current && s.income.realizedCents > 0) {
    const nextIncome = pendingPlanned
      .filter((p) => p.kind === 'income' && p.dueDate >= today)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    const horizon =
      nextIncome?.dueDate ?? `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;
    const billsUntil = pendingPlanned
      .filter((p) => p.kind === 'fixed_expense' && p.dueDate <= horizon)
      .reduce((acc, p) => acc + p.amountCents, 0);
    const pace = s.time.daysElapsed > 0 ? s.variable.spentCents / s.time.daysElapsed : 0;
    const projected =
      s.balances.cashCents - billsUntil - Math.round(pace * daysBetween(today, horizon));
    if (projected < 0) {
      push({
        kind: 'cash_risk',
        dedupeKey: `cash-risk:${month}:${nextIncome?.id ?? 'fim'}`,
        severity: 'critical',
        impactCents: -projected,
        payload: {
          beforeDate: horizon,
          plannedItemId: nextIncome?.id ?? null,
          projectedCents: projected,
        },
      });
    }
  }

  // --- Fila de revisão e duplicidades ---
  const review = input.review;
  if (review && review.pendingCount > 0 && review.oldestPendingAt) {
    const ageHours = (Date.parse(input.now) - Date.parse(review.oldestPendingAt)) / 3_600_000;
    if (ageHours >= cfg.reviewAfterHours) {
      push({
        kind: 'review_pending',
        dedupeKey: `review:${today}`,
        severity: 'info',
        impactCents: 0,
        payload: { count: review.pendingCount },
      });
    }
  }
  for (const d of review?.duplicates ?? []) {
    push({
      kind: 'possible_duplicate',
      dedupeKey: `duplicate:${d.id}`,
      severity: 'info',
      impactCents: d.amountCents ?? 0,
      payload: { transactionId: d.id, amountCents: d.amountCents },
    });
  }

  const disabled = new Set(cfg.disabledKinds);
  return rankAlerts(alerts.filter((a) => !disabled.has(a.kind)));
}

/** Severidade primeiro, depois impacto em R$ (doc 04 §4.6). */
export function rankAlerts<T extends Pick<Alert, 'severity' | 'impactCents'>>(list: T[]): T[] {
  return [...list].sort(
    (a, b) =>
      SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity] || b.impactCents - a.impactCents,
  );
}

export const MAX_INSIGHTS = 3;

export function topInsights<T extends Pick<Alert, 'severity' | 'impactCents'>>(
  list: T[],
  n = MAX_INSIGHTS,
): T[] {
  return rankAlerts(list).slice(0, n);
}

// ---------------------------------------------------------------------------
// Texto em pt-BR. Só formata números já calculados; nomes vêm de `labels`.
// ---------------------------------------------------------------------------

export interface AlertLabels {
  category: (id: string) => string;
  planned: (id: string) => string;
  transaction: (id: string) => string;
}

export interface AlertText {
  title: string;
  body: string;
}

const num = (p: AlertPayload, k: string) => Number(p[k] ?? 0);
const str = (p: AlertPayload, k: string) => String(p[k] ?? '');

function whenDue(inDays: number, date: LocalDate): string {
  if (inDays === 0) return 'vence hoje';
  if (inDays === 1) return 'vence amanhã';
  return `vence em ${formatDateBR(date)}`;
}

export function alertText(a: Pick<Alert, 'kind' | 'payload'>, labels: AlertLabels): AlertText {
  const p = a.payload;
  const cat = () => labels.category(str(p, 'categoryId'));
  switch (a.kind) {
    case 'budget_threshold': {
      const t = num(p, 'threshold');
      const spent = num(p, 'spentCents');
      const limit = num(p, 'limitCents');
      return t >= 100
        ? {
            title: `${cat()} passou do orçamento`,
            body: `${formatBRL(spent)} de ${formatBRL(limit)}: ${formatBRL(spent - limit)} acima.`,
          }
        : {
            title: `${cat()} chegou a ${t}% do orçamento`,
            body: `${formatBRL(spent)} de ${formatBRL(limit)}. Restam ${formatBRL(limit - spent)} para o mês.`,
          };
    }
    case 'pace':
      return {
        title: `${cat()} está acima do ritmo`,
        body: `Já foi ${num(p, 'consumedPct')}% do orçamento com ${num(p, 'elapsedPct')}% do mês decorrido.`,
      };
    case 'closing_negative':
      return {
        title: 'Projeção de fechamento negativa',
        body: `No ritmo atual, o mês fecha em ${formatBRL(num(p, 'closingCents'))}.`,
      };
    case 'bill_due':
      return {
        title: `${labels.planned(str(p, 'plannedItemId'))} ${whenDue(num(p, 'inDays'), str(p, 'dueDate'))}`,
        body: `${formatBRL(num(p, 'amountCents'))}. Marque como paga quando pagar.`,
      };
    case 'bill_overdue':
      return {
        title: `${labels.planned(str(p, 'plannedItemId'))} está vencida`,
        body: `Venceu em ${formatDateBR(str(p, 'dueDate'))}: ${formatBRL(num(p, 'amountCents'))}. Se já pagou, marque como paga.`,
      };
    case 'income_late':
      return {
        title: `${labels.planned(str(p, 'plannedItemId'))} ainda não foi recebida`,
        body: `Era prevista para ${formatDateBR(str(p, 'dueDate'))} (${formatBRL(num(p, 'amountCents'))}). Se já recebeu, marque como recebida.`,
      };
    case 'outlier':
      return {
        title: `Gasto fora do padrão em ${cat()}`,
        body: `${formatBRL(num(p, 'amountCents'))} em ${labels.transaction(str(p, 'transactionId'))}; o habitual é ${formatBRL(num(p, 'medianCents'))}.`,
      };
    case 'category_increase':
      return {
        title: `${cat()} subiu em relação ao mês passado`,
        body: `${formatBRL(num(p, 'spentCents'))} até o dia ${num(p, 'day')}, contra ${formatBRL(num(p, 'previousCents'))} no mesmo período do mês passado.`,
      };
    case 'cash_risk': {
      const income = p.plannedItemId ? labels.planned(str(p, 'plannedItemId')) : null;
      return {
        title: `Risco de caixa antes de ${formatDateBR(str(p, 'beforeDate'))}`,
        body: `Com as contas a pagar e o ritmo de gastos, o caixa do mês pode chegar a ${formatBRL(num(p, 'projectedCents'))}${income ? ` antes de entrar ${income}` : ' até o fim do mês'}.`,
      };
    }
    case 'review_pending': {
      const n = num(p, 'count');
      return {
        title: n === 1 ? '1 lançamento aguarda revisão' : `${n} lançamentos aguardam revisão`,
        body: 'Confirme as categorias para manter os números do mês certos.',
      };
    }
    case 'possible_duplicate':
      return {
        title: 'Possível lançamento repetido',
        body: `${p.amountCents === null ? 'Um lançamento' : formatBRL(num(p, 'amountCents'))} em ${labels.transaction(str(p, 'transactionId'))} parece já ter sido registrado.`,
      };
  }
}

/** Texto discreto para notificação na tela bloqueada (sem valores nem nomes). */
export function discreetText(count: number): AlertText {
  return {
    title: 'ContAI',
    body:
      count === 1
        ? 'Você tem um novo alerta financeiro.'
        : `Você tem ${count} novos alertas financeiros.`,
  };
}
