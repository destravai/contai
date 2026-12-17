import { Link } from 'react-router';
import { planningInsights } from '@contai/finance-engine';
import { formatDateBR, formatMonthBR, monthOf, today } from '@contai/shared';
import { Banner, Card, Money, buttonClass } from '../../design-system';
import { CategoryIcon } from '../planning/CategoryIcon';
import { useCategories, useFixedExpenses, useMonthData, useMonthSummary } from '../planning/api';
import { IncomeComposition, PlanningStats } from './SnapshotStats';
import styles from './Snapshot.module.css';

export function SnapshotPage() {
  const month = monthOf(today());
  const { summary, isLoading, error } = useMonthSummary(month);
  const categories = useCategories();
  const fixed = useFixedExpenses();
  const monthData = useMonthData(month);

  if (error)
    return <Banner tone="negative">Não foi possível carregar sua fotografia financeira.</Banner>;
  if (isLoading || !summary) return <p aria-busy="true">Carregando…</p>;

  const catById = new Map((categories.data ?? []).map((c) => [c.id, c]));
  const fixedById = new Map((fixed.data ?? []).map((f) => [f.id, f]));
  const fixedItems = (monthData.data?.planned ?? []).filter(
    (p) => p.source_type === 'fixed_expense',
  );
  const budgets = summary.categories
    .filter((c) => c.limitCents > 0)
    .sort((a, b) => b.limitCents - a.limitCents);
  const insights = planningInsights(summary);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.eyebrow}>{formatMonthBR(month)}</span>
        <h1>Sua fotografia financeira</h1>
      </header>

      <Card className={styles.hero}>
        <div className={styles.stack}>
          <span className={styles.heroLabel}>Saldo planejado do mês</span>
          <Money cents={summary.balances.plannedCents} size="display" tone="auto" />
        </div>
        <IncomeComposition s={summary} />
      </Card>

      <PlanningStats s={summary} />

      {insights.map((i) => (
        <Banner key={i.kind} tone={i.tone}>
          {i.message}
        </Banner>
      ))}

      {fixedItems.length > 0 ? (
        <Card>
          <h2 className={styles.sectionTitle}>Contas fixas do mês</h2>
          <div className={styles.list}>
            {fixedItems.map((p) => {
              const f = fixedById.get(p.fixed_expense_id ?? '');
              const c = f ? catById.get(f.category_id) : undefined;
              return (
                <div key={p.id} className={styles.row}>
                  {c ? <CategoryIcon icon={c.icon} color={c.color} /> : null}
                  <span className={styles.rowMain}>
                    {f?.name ?? 'Despesa fixa'}
                    <small>Vence em {formatDateBR(p.due_date)}</small>
                  </span>
                  <Money cents={p.amount_cents} />
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {budgets.length > 0 ? (
        <Card>
          <h2 className={styles.sectionTitle}>Orçamento por categoria</h2>
          <div className={styles.list}>
            {budgets.map((b) => {
              const c = catById.get(b.categoryId);
              return (
                <div key={b.categoryId} className={styles.row}>
                  {c ? <CategoryIcon icon={c.icon} color={c.color} /> : null}
                  <span className={styles.rowMain}>{c?.name ?? 'Categoria'}</span>
                  <Money cents={b.limitCents} />
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      <Link to="/" className={buttonClass({ block: true })}>
        Ir para o início
      </Link>
    </div>
  );
}
