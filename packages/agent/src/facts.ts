// Fatos determinísticos para o assistente. Todo valor é calculado aqui, pelo mesmo motor do
// painel; a IA só recebe o resultado pronto e é instruída a citar o campo `texto` sem refazer
// contas. Nada de I/O: os dados chegam por `AgentData`.
import {
  computeMonthSummary,
  monthlyComparison,
  PurchaseInputError,
  simulatePurchase,
  spendingByCategory,
  type BudgetStatus,
  type PurchaseVerdict,
} from '@contai/finance-engine';
import { monthInputs, monthsBetween, type HouseholdData } from '@contai/jobs';
import {
  addMonths,
  formatBRL,
  formatDateBR,
  formatMonthBR,
  monthOf,
  PAYMENT_METHOD_LABELS,
  type Cents,
  type LocalDate,
  type Month,
} from '@contai/shared';

export interface AgentData {
  /** Hoje no fuso de São Paulo. */
  today: LocalDate;
  /** Dados do domicílio do usuário de `from` a `to` (meses inclusive), já filtrados pelo RLS. */
  load(from: Month, to: Month): Promise<HouseholdData>;
}

export interface Money {
  centavos: Cents;
  texto: string;
}

export const money = (c: Cents): Money => ({ centavos: c, texto: formatBRL(c) });

/** Meses anteriores usados pela projeção (mesma janela do painel). */
const HISTORY_MONTHS = 3;
export const MAX_RANGE_MONTHS = 12;

export class ToolInputError extends Error {}

export function parseMonth(value: unknown, today: LocalDate, field = 'mes'): Month {
  const current = monthOf(today);
  if (value === undefined || value === null || value === '') return current;
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    throw new ToolInputError(`${field} deve estar no formato AAAA-MM`);
  }
  if (value < '2000-01' || value > addMonths(current, 12)) {
    throw new ToolInputError(`${field} fora do intervalo aceito`);
  }
  return value;
}

const STATUS_LABEL: Record<BudgetStatus, string> = {
  ok: 'dentro do orçamento',
  warning: 'atenção (75% ou mais do orçamento)',
  danger: 'perto do limite (90% ou mais)',
  over: 'orçamento ultrapassado',
  no_budget: 'sem orçamento definido',
};

const PLANNED_LABEL = {
  pending: 'pendente',
  paid: 'paga',
  received: 'recebida',
  skipped: 'pulada neste mês',
} as const;

function names(data: HouseholdData) {
  return new Map(data.categories.map((c) => [c.id, c.name]));
}

async function inputsFor(ctx: AgentData, from: Month, to: Month) {
  const data = await ctx.load(addMonths(from, -HISTORY_MONTHS), to);
  const months = monthsBetween(addMonths(from, -HISTORY_MONTHS), to);
  const inputs = monthInputs(data, months, ctx.today).slice(HISTORY_MONTHS);
  return { data, inputs };
}

// ---------------------------------------------------------------------------

export async function monthSummaryFacts(ctx: AgentData, month: Month) {
  const { inputs } = await inputsFor(ctx, month, month);
  const s = computeMonthSummary(inputs[0]!);
  return {
    mes: formatMonthBR(month),
    situacao_do_mes:
      s.time.phase === 'past' ? 'encerrado' : s.time.phase === 'future' ? 'futuro' : 'em andamento',
    dias_restantes: s.time.daysRemaining,
    renda: {
      prevista: money(s.income.plannedCents),
      recebida: money(s.income.realizedCents),
      a_receber: money(s.income.pendingCents),
    },
    despesas_fixas: {
      previstas: money(s.fixed.plannedCents),
      pagas: money(s.fixed.paidCents),
      a_pagar: money(s.fixed.pendingCents),
    },
    gastos_variaveis: {
      orcamento: money(s.variable.budgetCents),
      gasto: money(s.variable.spentCents),
      restante: money(s.variable.remainingPositiveCents),
    },
    despesas_realizadas_total: money(s.expenses.realizedCents),
    gastos_sem_categoria: money(s.expenses.uncategorizedCents),
    saldo: {
      caixa_do_mes: money(s.balances.cashCents),
      comprometido: money(s.balances.committedCents),
      disponivel: money(s.balances.availableCents),
    },
    limite_diario_sugerido: money(s.dailyLimitCents),
    projecao_fim_do_mes: {
      saldo_final: money(s.projection.closingBalanceCents),
      despesas: money(s.projection.expensesCents),
      metodo:
        s.projection.method === 'pace'
          ? 'ritmo de gastos do mês'
          : s.projection.method === 'history'
            ? 'média dos meses anteriores'
            : s.projection.method === 'budget'
              ? 'orçamento planejado'
              : 'mês encerrado',
    },
  };
}

export async function categoryFacts(ctx: AgentData, month: Month) {
  const { data, inputs } = await inputsFor(ctx, month, month);
  const input = inputs[0]!;
  const s = computeMonthSummary(input);
  const label = names(data);
  const budgets = new Map(s.categories.map((c) => [c.categoryId, c]));
  return {
    mes: formatMonthBR(month),
    gastos_por_categoria: spendingByCategory(input).map((c) => {
      const b = c.categoryId ? budgets.get(c.categoryId) : undefined;
      return {
        categoria: c.categoryId ? (label.get(c.categoryId) ?? 'Categoria') : 'Sem categoria',
        gasto: money(c.spentCents),
        participacao_percentual: Math.round(c.share * 1000) / 10,
        ...(b && b.limitCents > 0
          ? {
              orcamento: money(b.limitCents),
              restante: money(b.remainingCents),
              situacao: STATUS_LABEL[b.status],
            }
          : {}),
      };
    }),
    orcamentos_sem_gasto: s.categories
      .filter((c) => c.limitCents > 0 && c.spentCents === 0)
      .map((c) => ({
        categoria: label.get(c.categoryId) ?? 'Categoria',
        orcamento: money(c.limitCents),
      })),
  };
}

export interface TransactionQuery {
  from: Month;
  to: Month;
  text?: string;
  category?: string;
  type?: 'expense' | 'income';
  uncategorized?: boolean;
  limit: number;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

export async function transactionFacts(ctx: AgentData, q: TransactionQuery) {
  const data = await ctx.load(q.from, q.to);
  const label = names(data);
  const text = q.text ? fold(q.text) : '';
  const cat = q.category ? fold(q.category) : '';
  const rows = data.rows.transactions
    .filter((t) => t.deleted_at === null && t.confirmation_status !== 'ignored')
    .filter((t) => t.type !== 'transfer')
    .filter((t) => monthOf(t.occurred_on) >= q.from && monthOf(t.occurred_on) <= q.to)
    .filter((t) => !q.type || t.type === q.type)
    .filter((t) => !q.uncategorized || t.category_id === null)
    .filter((t) => !text || fold(t.merchant_normalized ?? '').includes(text))
    .filter(
      (t) => !cat || (t.category_id !== null && fold(label.get(t.category_id) ?? '').includes(cat)),
    )
    .sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || a.id.localeCompare(b.id));

  const sum = (type: 'expense' | 'income') =>
    rows.filter((t) => t.type === type).reduce((acc, t) => acc + (t.amount_cents ?? 0), 0);

  return {
    periodo:
      q.from === q.to ? formatMonthBR(q.from) : `${formatMonthBR(q.from)} a ${formatMonthBR(q.to)}`,
    encontrados: rows.length,
    mostrando: Math.min(rows.length, q.limit),
    total_gastos: money(sum('expense')),
    total_entradas: money(sum('income')),
    lancamentos: rows.slice(0, q.limit).map((t) => ({
      data: formatDateBR(t.occurred_on),
      tipo: t.type === 'income' ? 'entrada' : 'gasto',
      valor: t.amount_cents === null ? null : money(t.amount_cents),
      estabelecimento: t.merchant_normalized ?? null,
      categoria: t.category_id ? (label.get(t.category_id) ?? null) : null,
      forma_de_pagamento: t.payment_method ? PAYMENT_METHOD_LABELS[t.payment_method] : null,
      ...(t.confirmation_status === 'pending_review' ? { aguardando_revisao: true } : {}),
    })),
  };
}

export async function plannedFacts(ctx: AgentData, month: Month) {
  const data = await ctx.load(month, month);
  const income = new Map(data.incomes.map((i) => [i.id, i.name]));
  const fixed = new Map(data.fixed.map((f) => [f.id, f.name]));
  const items = data.rows.planned
    .filter((p) => p.competence_month === `${month}-01`)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const pending = (kind: 'income' | 'fixed_expense') =>
    items
      .filter((p) => p.source_type === kind && p.status === 'pending')
      .reduce((acc, p) => acc + p.amount_cents, 0);
  return {
    mes: formatMonthBR(month),
    hoje: formatDateBR(ctx.today),
    contas_a_pagar_pendentes: money(pending('fixed_expense')),
    receitas_a_receber_pendentes: money(pending('income')),
    itens: items.map((p) => ({
      nome:
        (p.source_type === 'income'
          ? income.get(p.income_source_id ?? '')
          : fixed.get(p.fixed_expense_id ?? '')) ?? 'Item previsto',
      tipo: p.source_type === 'income' ? 'receita' : 'despesa fixa',
      vencimento: formatDateBR(p.due_date),
      valor: money(p.amount_cents),
      situacao: PLANNED_LABEL[p.status],
      ...(p.status === 'pending' && p.due_date < ctx.today ? { atrasado: true } : {}),
    })),
  };
}

export async function comparisonFacts(ctx: AgentData, to: Month, count: number) {
  const from = addMonths(to, -(count - 1));
  const { inputs } = await inputsFor(ctx, from, to);
  return {
    meses: monthlyComparison(inputs).map((m) => ({
      mes: formatMonthBR(m.month),
      ...(m.empty
        ? { sem_dados: true }
        : {
            entradas: money(m.incomeCents),
            despesas: money(m.expensesCents),
            resultado: money(m.resultCents),
          }),
    })),
  };
}

// ---------------------------------------------------------------------------
// Simulação de compra: a compra entra como gasto hipotético no mesmo motor do mês.
// O valor vem da pergunta da pessoa (nunca é estimado pela IA) e volta no resultado.
// ---------------------------------------------------------------------------
export interface PurchaseQuery {
  amountCents: Cents;
  installments: number;
  /** Trecho do nome da categoria (opcional). */
  category?: string;
  firstInNextMonth: boolean;
}

const VERDICT_LABEL: Record<PurchaseVerdict, string> = {
  fits: 'cabe no planejamento',
  tight: 'cabe, mas aperta (em algum mês a sobra fica abaixo de 10% da renda prevista)',
  does_not_fit: 'não cabe (em algum mês o saldo ficaria negativo)',
};

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

export async function purchaseFacts(ctx: AgentData, q: PurchaseQuery) {
  const current = monthOf(ctx.today);
  const { data, inputs } = await inputsFor(ctx, current, current);
  let categoryId: string | null = null;
  let categoryName: string | null = null;
  if (q.category) {
    const wanted = plain(q.category);
    const match = data.categories.find(
      (c) => c.kind !== 'income' && plain(c.name).includes(wanted),
    );
    if (!match) throw new ToolInputError(`categoria não encontrada: ${q.category}`);
    categoryId = match.id;
    categoryName = match.name;
  }
  let sim;
  try {
    sim = simulatePurchase(inputs[0]!, {
      amountCents: q.amountCents,
      installments: q.installments,
      categoryId,
      firstInNextMonth: q.firstInNextMonth,
    });
  } catch (e) {
    if (e instanceof PurchaseInputError) throw new ToolInputError(e.message);
    throw e;
  }
  const cat = sim.current.category;
  return {
    mes_atual: formatMonthBR(current),
    valor_da_compra: money(q.amountCents),
    parcelas: q.installments,
    valor_das_parcelas: sim.installments.map(money),
    categoria: categoryName,
    primeira_parcela_no_mes_seguinte: q.firstInNextMonth,
    resultado: VERDICT_LABEL[sim.verdict],
    neste_mes: {
      disponivel_antes: money(sim.current.availableBeforeCents),
      disponivel_depois: money(sim.current.availableAfterCents),
      limite_diario_antes: money(sim.current.dailyLimitBeforeCents),
      limite_diario_depois: money(sim.current.dailyLimitAfterCents),
      ...(cat && cat.limitCents > 0
        ? {
            orcamento_da_categoria: money(cat.limitCents),
            gasto_na_categoria_antes: money(cat.spentBeforeCents),
            gasto_na_categoria_depois: money(cat.spentAfterCents),
            restante_na_categoria_depois: money(cat.remainingAfterCents),
            situacao_da_categoria_depois: STATUS_LABEL[cat.statusAfter],
          }
        : {}),
    },
    meses_seguintes: sim.months.slice(1).map((m) => ({
      mes: formatMonthBR(m.month),
      parcela: money(m.installmentCents),
      sobra_planejada_antes: money(m.beforeCents),
      sobra_planejada_depois: money(m.afterCents),
    })),
    premissa:
      'Nos meses seguintes a base é a sobra planejada do mês atual (renda prevista − fixas − orçamento variável). Nada foi registrado.',
  };
}
