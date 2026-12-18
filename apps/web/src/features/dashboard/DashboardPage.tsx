import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  budgetRows,
  foldTop,
  incomeVsExpenses,
  spendingByKind,
  type DashboardFilters,
} from '@contai/finance-engine';
import {
  addMonths,
  formatBRL,
  formatDateBR,
  formatMonthBR,
  monthOf,
  PAYMENT_METHOD_LABELS,
  today,
} from '@contai/shared';
import { Banner, Button, Card, Money, SelectField, Sheet } from '../../design-system';
import { BarRows, ChartCard, ColumnChart, dayTicks, LineChart, type BarRow } from '../../charts';
import type { CategoryRow } from '../../lib/db-types';
import { CategoryIcon } from '../planning/CategoryIcon';
import { useCategories, useInstitutions, usePeople } from '../planning/api';
import { SOURCE_LABEL } from '../transactions/TransactionsPage';
import { useDashboard, type DashboardData } from './api';
import {
  buildKpis,
  FILTER_PARAMS,
  formatPercent,
  hasMovement,
  isOtherGroup,
  monthShort,
  paceGap,
  parseDashboardParams,
  projectionLine,
  PROJECTION_LABEL,
  transactionsLink,
} from './model';
import { InsightsCard } from '../alerts/AlertsPage';
import styles from './Dashboard.module.css';

const C1 = 'var(--chart-1)';
const C2 = 'var(--chart-2)';
const C3 = 'var(--chart-3)';
const TYPE_LABEL = { income: 'Receitas', expense: 'Despesas' } as const;

export function DashboardPage() {
  const [params, setParams] = useSearchParams();
  const { month, filters } = parseDashboardParams(params);
  const { data, isLoading, isStale, error } = useDashboard(month, filters);
  const categories = useCategories();
  const people = usePeople();
  const institutions = useInstitutions();
  const [filtersOpen, setFiltersOpen] = useState(false);

  const catById = useMemo(
    () => new Map((categories.data ?? []).map((c) => [c.id, c])),
    [categories.data],
  );
  const names = {
    person: new Map((people.data ?? []).map((p) => [p.id, p.name])),
    institution: new Map((institutions.data ?? []).map((i) => [i.id, i.name])),
  };

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const chips = filterChips(filters, catById, names);

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <h1>Painel</h1>
        <div className={styles.monthNav}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Mês anterior"
            onClick={() => set({ mes: addMonths(month, -1) })}
          >
            <ChevronLeft size={18} />
          </button>
          <span className={styles.monthLabel} aria-live="polite">
            {formatMonthBR(month)}
          </span>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Próximo mês"
            onClick={() => set({ mes: addMonths(month, 1) })}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <button
          type="button"
          className={styles.filterButton}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(true)}
        >
          <SlidersHorizontal size={16} aria-hidden />
          Filtros
          {chips.length ? <span className={styles.badge}>{chips.length}</span> : null}
        </button>
      </div>

      {chips.length ? (
        <div className={styles.chips}>
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              className={styles.chip}
              onClick={() => set({ [c.key]: '' })}
            >
              {c.label} <X size={14} aria-label="remover filtro" />
            </button>
          ))}
        </div>
      ) : null}

      {error ? <Banner tone="negative">Não foi possível carregar o painel.</Banner> : null}
      {isLoading ? <p aria-busy="true">Carregando…</p> : null}

      {data ? (
        <div className={`${styles.content} ${isStale ? styles.stale : ''}`} aria-busy={isStale}>
          {data.filtered ? (
            <Banner tone="info">
              Visão filtrada: os valores consideram só o que corresponde aos filtros. Orçamentos
              entram apenas nos filtros de categoria e de despesas; contas e receitas previstas, nos
              filtros que elas registram (categoria, pessoa, forma de pagamento).
            </Banner>
          ) : null}
          <Overview data={data} />
          {!data.filtered && month === monthOf(today()) ? <InsightsCard /> : null}
          {month < monthOf(today()) ? (
            <Link to={`/fechamento?mes=${month}`} className={styles.seeAll}>
              Ver o fechamento de {formatMonthBR(month)} <ArrowRight size={16} aria-hidden />
            </Link>
          ) : null}
          <Charts data={data} catById={catById} />
          <Link to={transactionsLink(month, filters)} className={styles.seeAll}>
            Ver os lançamentos deste recorte <ArrowRight size={16} aria-hidden />
          </Link>
        </div>
      ) : null}

      <FiltersSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        filters={filters}
        set={set}
        categories={categories.data ?? []}
        people={people.data ?? []}
        institutions={institutions.data ?? []}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Indicadores
// ---------------------------------------------------------------------------
function Overview({ data }: { data: DashboardData }) {
  const s = data.summary;
  const kpis = buildKpis(s);
  return (
    <section className={styles.overview} aria-label="Indicadores do mês">
      <Card className={styles.hero}>
        <span className={styles.heroLabel}>Saldo disponível</span>
        <Money cents={s.balances.availableCents} size="display" tone="auto" />
        <p className={styles.heroText}>
          {formatBRL(s.balances.cashCents)} em caixa no mês − {formatBRL(s.balances.committedCents)}{' '}
          já comprometidos
        </p>
        <div className={styles.heroStats}>
          <div>
            <span>Limite diário recomendado</span>
            <strong className="tabular">
              {s.time.phase === 'past' ? '—' : formatBRL(s.dailyLimitCents)}
            </strong>
            <small>
              {s.time.phase === 'past'
                ? 'mês encerrado'
                : `${s.time.daysRemaining} ${s.time.daysRemaining === 1 ? 'dia restante' : 'dias restantes'}`}
            </small>
          </div>
          <div>
            <span>Projeção de fechamento</span>
            <strong
              className="tabular"
              style={
                s.projection.closingBalanceCents < 0 ? { color: 'var(--c-negative)' } : undefined
              }
            >
              {formatBRL(s.projection.closingBalanceCents)}
            </strong>
            <small>{PROJECTION_LABEL[s.projection.method]}</small>
          </div>
        </div>
      </Card>
      <ul className={styles.kpis}>
        {kpis.map((k) => (
          <li key={k.key} className={styles.kpi}>
            <span>{k.label}</span>
            <strong
              className="tabular"
              style={k.negative ? { color: 'var(--c-negative)' } : undefined}
            >
              {k.value}
            </strong>
            <small>{k.detail}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Gráficos
// ---------------------------------------------------------------------------
function Charts({ data, catById }: { data: DashboardData; catById: Map<string, CategoryRow> }) {
  const { summary: s, daily, spending, comparison } = data;
  const n = daily.length;
  const ticks = dayTicks(n);
  const dayLabel = (i: number) => String(i + 1);
  const dayTitle = (i: number) => formatDateBR(daily[i]!.date);
  const moved = hasMovement(daily);
  const elapsed = daily.filter((d) => !d.future).length;
  const plannedTotal = s.fixed.plannedCents + s.variable.budgetCents;

  // 1. Receita × despesas
  const ive = incomeVsExpenses(s);
  const iveRows: BarRow[] = [
    {
      key: 'income',
      label: 'Receitas',
      value: ive.income.realizedCents,
      valueLabel: formatBRL(ive.income.realizedCents),
      marker: ive.income.plannedCents || undefined,
      color: C3,
      flagOver: false,
      note: `previsto ${formatBRL(ive.income.plannedCents)}`,
    },
    {
      key: 'expense',
      label: 'Despesas',
      value: ive.expenses.realizedCents,
      valueLabel: formatBRL(ive.expenses.realizedCents),
      marker: ive.expenses.plannedCents || undefined,
      color: C2,
      note: `previsto ${formatBRL(ive.expenses.plannedCents)}`,
    },
  ];

  // 2. Orçamento × realizado
  const budgets = budgetRows(s);
  const budgetBars: BarRow[] = budgets.map((b) => {
    const c = catById.get(b.categoryId);
    return {
      key: b.categoryId,
      label: c?.name ?? 'Categoria',
      icon: c ? <CategoryIcon icon={c.icon} color={c.color} size={16} /> : undefined,
      value: b.spentCents,
      valueLabel: formatBRL(b.spentCents),
      marker: b.limitCents || undefined,
      note: <BudgetNote status={b.status} spent={b.spentCents} limit={b.limitCents} />,
    };
  });

  // 3. Gasto acumulado
  const projection = projectionLine(daily, s);
  const realized = daily.map((d) => d.cumulativeExpenseCents);

  // 4. Planejado × realizado
  const gap = paceGap(daily);

  // 5. Gastos por segmento
  const folded = foldTop(spending, 7);
  const byKind = spendingByKind(spending);
  const segmentBars: BarRow[] = folded.map((c) => {
    const cat = c.categoryId ? catById.get(c.categoryId) : undefined;
    return {
      key: c.categoryId ?? 'none',
      label: isOtherGroup(c.categoryId)
        ? 'Outras categorias'
        : c.categoryId
          ? (cat?.name ?? 'Categoria')
          : 'Sem categoria',
      icon: cat ? <CategoryIcon icon={cat.icon} color={cat.color} size={16} /> : undefined,
      value: c.spentCents,
      valueLabel: formatBRL(c.spentCents),
      note: `${formatPercent(c.share)} das despesas${c.kind === 'fixed' ? ' · fixa' : ''}`,
    };
  });

  // 6. Fluxo diário
  const flowDays = daily.filter((d) => d.incomeCents || d.expenseCents);

  // 7. Comparação mensal
  const anyMonth = comparison.some((m) => !m.empty);

  // 8. Saldo disponível
  const available = daily.map((d) => d.availableCents);

  const futureMonth = s.time.phase === 'future';
  const noDataYet = futureMonth ? 'Este mês ainda não começou.' : null;

  return (
    <div className={styles.charts}>
      <ChartCard
        title="Receita × despesas"
        subtitle={
          <>
            Resultado até agora:{' '}
            <strong className="tabular">
              {formatBRL(ive.resultCents, { signDisplay: 'exceptZero' })}
            </strong>
          </>
        }
        legend={[
          { label: 'Realizado', color: 'var(--c-text-2)', shape: 'rect' },
          { label: 'Previsto', color: 'var(--c-text-2)', shape: 'dashed' },
        ]}
        empty={
          ive.income.plannedCents ||
          ive.income.realizedCents ||
          ive.expenses.plannedCents ||
          ive.expenses.realizedCents
            ? null
            : 'Sem receitas ou despesas registradas neste mês.'
        }
        table={{
          caption: 'Receita e despesas: previsto, realizado e projeção',
          columns: ['', 'Previsto', 'Realizado', 'Projeção'],
          rows: [
            {
              key: 'i',
              cells: [
                'Receitas',
                formatBRL(ive.income.plannedCents),
                formatBRL(ive.income.realizedCents),
                formatBRL(ive.income.projectedCents),
              ],
            },
            {
              key: 'e',
              cells: [
                'Despesas',
                formatBRL(ive.expenses.plannedCents),
                formatBRL(ive.expenses.realizedCents),
                formatBRL(ive.expenses.projectedCents),
              ],
            },
          ],
        }}
      >
        <BarRows rows={iveRows} color={C1} ariaLabel="Receitas e despesas realizadas e previstas" />
      </ChartCard>

      <ChartCard
        title="Orçamento × realizado"
        subtitle="Gastos variáveis por categoria; a linha tracejada é o orçamento"
        empty={budgets.length ? null : 'Nenhum orçamento ou gasto variável neste mês.'}
        table={{
          caption: 'Orçamento e gasto por categoria',
          columns: ['Categoria', 'Orçamento', 'Gasto', 'Restante', 'Usado'],
          rows: budgets.map((b) => ({
            key: b.categoryId,
            cells: [
              catById.get(b.categoryId)?.name ?? 'Categoria',
              formatBRL(b.limitCents),
              formatBRL(b.spentCents),
              formatBRL(b.remainingCents),
              formatPercent(b.consumedRatio),
            ],
          })),
        }}
      >
        <BarRows
          rows={budgetBars}
          color={C1}
          ariaLabel="Gasto por categoria comparado ao orçamento"
        />
      </ChartCard>

      <ChartCard
        title="Gastos acumulados no mês"
        subtitle={
          s.time.phase === 'current'
            ? `Projeção de fechamento das despesas: ${formatBRL(s.projection.expensesCents)}`
            : 'Despesas somadas dia a dia'
        }
        legend={[
          { label: 'Realizado', color: C1, shape: 'line' },
          ...(s.time.phase === 'current'
            ? [{ label: 'Projeção', color: C1, shape: 'dashed' as const }]
            : []),
        ]}
        empty={noDataYet ?? (moved ? null : 'Sem despesas registradas neste mês.')}
        table={{
          caption: 'Gasto acumulado por dia',
          columns: ['Dia', 'Acumulado', 'Projeção'],
          rows: daily
            .filter((d, i) => d.expenseCents > 0 || projection[i] !== null)
            .map((d) => ({
              key: d.date,
              cells: [
                formatDateBR(d.date),
                d.cumulativeExpenseCents === null ? '—' : formatBRL(d.cumulativeExpenseCents),
                projection[d.day - 1] === null ? '—' : formatBRL(projection[d.day - 1]!),
              ],
            })),
        }}
      >
        <LineChart
          count={n}
          xTicks={ticks}
          xLabel={dayLabel}
          tooltipTitle={dayTitle}
          formatValue={(v) => formatBRL(v)}
          ariaLabel={`Gasto acumulado: ${formatBRL(s.expenses.realizedCents)} até agora`}
          endLabelKey="real"
          reference={
            plannedTotal > 0
              ? {
                  value: plannedTotal,
                  label: `Previsto ${formatBRL(plannedTotal, { withCents: false })}`,
                }
              : undefined
          }
          series={[
            { key: 'real', label: 'Realizado', color: C1, values: realized, area: true },
            ...(s.time.phase === 'current'
              ? [{ key: 'proj', label: 'Projeção', color: C1, values: projection, dashed: true }]
              : []),
          ]}
        />
      </ChartCard>

      <ChartCard
        title="Planejado × realizado"
        subtitle={
          gap
            ? gap.gapCents > 0
              ? `Até o dia ${gap.day}: ${formatBRL(gap.gapCents)} acima do planejado`
              : `Até o dia ${gap.day}: ${formatBRL(-gap.gapCents)} abaixo do planejado`
            : 'Curva de gastos planejada para o mês'
        }
        legend={[
          { label: 'Realizado', color: C1, shape: 'line' },
          { label: 'Planejado', color: C2, shape: 'line' },
        ]}
        empty={plannedTotal > 0 || moved ? null : 'Sem planejamento nem gastos neste mês.'}
        table={{
          caption: 'Gasto acumulado planejado e realizado por dia',
          columns: ['Dia', 'Planejado', 'Realizado'],
          rows: daily.map((d) => ({
            key: d.date,
            cells: [
              formatDateBR(d.date),
              formatBRL(d.plannedCumulativeExpenseCents),
              d.cumulativeExpenseCents === null ? '—' : formatBRL(d.cumulativeExpenseCents),
            ],
          })),
        }}
      >
        <LineChart
          count={n}
          xTicks={ticks}
          xLabel={dayLabel}
          tooltipTitle={dayTitle}
          formatValue={(v) => formatBRL(v)}
          ariaLabel="Curva de gastos planejada comparada à realizada"
          endLabelKey="real"
          series={[
            {
              key: 'plan',
              label: 'Planejado',
              color: C2,
              values: daily.map((d) => d.plannedCumulativeExpenseCents),
            },
            { key: 'real', label: 'Realizado', color: C1, values: realized },
          ]}
        />
      </ChartCard>

      <ChartCard
        title="Gastos por segmento"
        subtitle={`Fixas ${formatBRL(byKind.fixedCents)} · Variáveis ${formatBRL(byKind.variableCents)}${byKind.otherCents ? ` · Sem categoria ${formatBRL(byKind.otherCents)}` : ''}`}
        empty={spending.length ? null : 'Sem despesas registradas neste mês.'}
        table={{
          caption: 'Despesas por categoria',
          columns: ['Categoria', 'Gasto', 'Participação'],
          rows: spending.map((c) => ({
            key: c.categoryId ?? 'none',
            cells: [
              c.categoryId ? (catById.get(c.categoryId)?.name ?? 'Categoria') : 'Sem categoria',
              formatBRL(c.spentCents),
              formatPercent(c.share),
            ],
          })),
        }}
      >
        <BarRows rows={segmentBars} color={C1} ariaLabel="Despesas por categoria" />
      </ChartCard>

      <ChartCard
        title="Fluxo de caixa diário"
        subtitle="Entradas para cima, saídas para baixo"
        legend={[
          { label: 'Entradas', color: C3, shape: 'rect' },
          { label: 'Saídas', color: C2, shape: 'rect' },
        ]}
        empty={noDataYet ?? (moved ? null : 'Sem movimentações registradas neste mês.')}
        table={{
          caption: 'Entradas e saídas por dia',
          columns: ['Dia', 'Entradas', 'Saídas', 'Saldo do dia'],
          rows: flowDays.map((d) => ({
            key: d.date,
            cells: [
              formatDateBR(d.date),
              formatBRL(d.incomeCents),
              formatBRL(d.expenseCents),
              formatBRL(d.incomeCents - d.expenseCents, { signDisplay: 'exceptZero' }),
            ],
          })),
        }}
      >
        <ColumnChart
          layout="diverging"
          count={n}
          xTicks={ticks}
          xLabel={dayLabel}
          tooltipTitle={dayTitle}
          formatValue={(v) => formatBRL(v)}
          ariaLabel="Entradas e saídas por dia do mês"
          series={[
            { key: 'in', label: 'Entradas', color: C3, values: daily.map((d) => d.incomeCents) },
            { key: 'out', label: 'Saídas', color: C2, values: daily.map((d) => -d.expenseCents) },
          ]}
        />
      </ChartCard>

      <ChartCard
        title="Comparação mensal"
        subtitle={`Receitas e despesas realizadas nos últimos ${comparison.length} meses`}
        legend={[
          { label: 'Receitas', color: C3, shape: 'rect' },
          { label: 'Despesas', color: C2, shape: 'rect' },
        ]}
        empty={anyMonth ? null : 'Ainda não há meses com dados para comparar.'}
        table={{
          caption: 'Receitas, despesas e resultado por mês',
          columns: ['Mês', 'Receitas', 'Despesas', 'Resultado'],
          rows: comparison.map((m) => ({
            key: m.month,
            cells: [
              formatMonthBR(m.month),
              m.empty ? '—' : formatBRL(m.incomeCents),
              m.empty ? '—' : formatBRL(m.expensesCents),
              m.empty ? 'sem dados' : formatBRL(m.resultCents, { signDisplay: 'exceptZero' }),
            ],
          })),
        }}
      >
        <ColumnChart
          layout="grouped"
          count={comparison.length}
          xLabel={(i) => monthShort(comparison[i]!.month)}
          tooltipTitle={(i) =>
            `${formatMonthBR(comparison[i]!.month)}${comparison[i]!.empty ? ' — sem dados' : ''}`
          }
          formatValue={(v) => formatBRL(v)}
          ariaLabel="Receitas e despesas por mês"
          series={[
            {
              key: 'in',
              label: 'Receitas',
              color: C3,
              values: comparison.map((m) => m.incomeCents),
            },
            {
              key: 'out',
              label: 'Despesas',
              color: C2,
              values: comparison.map((m) => m.expensesCents),
            },
          ]}
        />
      </ChartCard>

      <ChartCard
        title="Evolução do saldo disponível"
        subtitle="Caixa do mês menos o que já está comprometido, dia a dia"
        empty={noDataYet ?? (elapsed > 0 ? null : 'Sem dias para mostrar.')}
        table={{
          caption: 'Saldo disponível ao fim de cada dia',
          columns: ['Dia', 'Saldo disponível'],
          rows: daily
            .filter((d) => d.availableCents !== null)
            .map((d) => ({
              key: d.date,
              cells: [formatDateBR(d.date), formatBRL(d.availableCents!)],
            })),
        }}
      >
        <LineChart
          count={n}
          xTicks={ticks}
          xLabel={dayLabel}
          tooltipTitle={dayTitle}
          formatValue={(v) => formatBRL(v)}
          ariaLabel={`Saldo disponível: ${formatBRL(s.balances.availableCents)} hoje`}
          endLabelKey="avail"
          series={[{ key: 'avail', label: 'Saldo disponível', color: C1, values: available }]}
        />
      </ChartCard>
    </div>
  );
}

function BudgetNote({ status, spent, limit }: { status: string; spent: number; limit: number }) {
  if (status === 'no_budget' || limit <= 0) {
    return (
      <>
        <CircleDashed size={14} aria-hidden /> Sem orçamento definido
      </>
    );
  }
  if (status === 'over') {
    return (
      <span style={{ color: 'var(--c-negative)' }}>
        <AlertTriangle size={14} aria-hidden style={{ verticalAlign: '-2px' }} />{' '}
        {formatBRL(spent - limit)} acima do orçamento de {formatBRL(limit)}
      </span>
    );
  }
  const pct = formatPercent(spent / limit);
  if (status === 'danger' || status === 'warning') {
    return (
      <span style={{ color: 'var(--c-warning)' }}>
        <AlertTriangle size={14} aria-hidden style={{ verticalAlign: '-2px' }} /> {pct} de{' '}
        {formatBRL(limit)} — resta {formatBRL(limit - spent)}
      </span>
    );
  }
  return (
    <>
      <CheckCircle2 size={14} aria-hidden /> {pct} de {formatBRL(limit)} — resta{' '}
      {formatBRL(limit - spent)}
    </>
  );
}

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------
function filterChips(
  f: DashboardFilters,
  catById: Map<string, CategoryRow>,
  names: { person: Map<string, string>; institution: Map<string, string> },
) {
  const out: { key: string; label: string }[] = [];
  if (f.type) out.push({ key: 'tipo', label: TYPE_LABEL[f.type] });
  if (f.category)
    out.push({
      key: 'cat',
      label:
        f.category === 'none' ? 'Sem categoria' : (catById.get(f.category)?.name ?? 'Categoria'),
    });
  if (f.paymentMethod) out.push({ key: 'pag', label: PAYMENT_METHOD_LABELS[f.paymentMethod] });
  if (f.personId) out.push({ key: 'pessoa', label: names.person.get(f.personId) ?? 'Pessoa' });
  if (f.institutionId)
    out.push({ key: 'inst', label: names.institution.get(f.institutionId) ?? 'Instituição' });
  if (f.source) out.push({ key: 'origem', label: SOURCE_LABEL[f.source] });
  return out;
}

function FiltersSheet({
  open,
  onClose,
  filters,
  set,
  categories,
  people,
  institutions,
}: {
  open: boolean;
  onClose: () => void;
  filters: DashboardFilters;
  set: (patch: Record<string, string>) => void;
  categories: CategoryRow[];
  people: { id: string; name: string }[];
  institutions: { id: string; name: string }[];
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Filtros do painel">
      <div className={styles.form}>
        <SelectField
          label="Tipo de movimentação"
          value={filters.type ?? ''}
          onChange={(e) => set({ tipo: e.target.value })}
          options={[
            { value: '', label: 'Receitas e despesas' },
            { value: 'income', label: 'Só receitas' },
            { value: 'expense', label: 'Só despesas' },
          ]}
        />
        <SelectField
          label="Categoria"
          value={filters.category ?? ''}
          onChange={(e) => set({ cat: e.target.value })}
          options={[
            { value: '', label: 'Todas' },
            { value: 'none', label: 'Sem categoria' },
            ...categories.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
        <SelectField
          label="Forma de pagamento"
          value={filters.paymentMethod ?? ''}
          onChange={(e) => set({ pag: e.target.value })}
          options={[
            { value: '', label: 'Todas' },
            ...Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({ value, label })),
          ]}
        />
        {people.length > 0 ? (
          <SelectField
            label="Pessoa responsável"
            value={filters.personId ?? ''}
            onChange={(e) => set({ pessoa: e.target.value })}
            options={[
              { value: '', label: 'Todas' },
              ...people.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        ) : null}
        <SelectField
          label="Instituição financeira"
          value={filters.institutionId ?? ''}
          onChange={(e) => set({ inst: e.target.value })}
          options={[
            { value: '', label: 'Todas' },
            ...institutions.map((i) => ({ value: i.id, label: i.name })),
          ]}
        />
        <SelectField
          label="Origem do registro"
          value={filters.source ?? ''}
          onChange={(e) => set({ origem: e.target.value })}
          options={[
            { value: '', label: 'Todas' },
            ...Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label })),
          ]}
        />
        <div className={styles.formActions}>
          <Button
            type="button"
            variant="secondary"
            onClick={() => set(Object.fromEntries(FILTER_PARAMS.map((k) => [k, ''])))}
          >
            Limpar
          </Button>
          <Button type="button" onClick={onClose}>
            Ver painel
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
