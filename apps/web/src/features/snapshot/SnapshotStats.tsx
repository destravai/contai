import type { MonthSummary } from '@contai/finance-engine';
import { Money } from '../../design-system';
import styles from './Snapshot.module.css';

const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r * 100)}%`);

/** Barra de composição da renda: fixas, orçamento variável e sobra. */
export function IncomeComposition({ s }: { s: MonthSummary }) {
  const income = s.income.plannedCents;
  if (income <= 0) return null;
  const fixed = Math.min(s.fixed.plannedCents, income);
  const variable = Math.min(s.variable.budgetCents, income - fixed);
  const free = Math.max(0, income - fixed - variable);
  const w = (v: number) => `${(v / income) * 100}%`;
  return (
    <div className={styles.stack}>
      <div
        className={styles.composition}
        role="img"
        aria-label={`Da renda: ${pct(fixed / income)} em despesas fixas, ${pct(variable / income)} em orçamento variável e ${pct(free / income)} livre.`}
      >
        <span style={{ width: w(fixed), background: 'var(--c-comp-1)' }} />
        <span style={{ width: w(variable), background: 'var(--c-comp-2)' }} />
        <span style={{ width: w(free), background: 'var(--c-comp-3)' }} />
      </div>
      <div className={styles.legend} aria-hidden="true">
        <span>
          <i style={{ background: 'var(--c-comp-1)' }} /> Fixas {pct(fixed / income)}
        </span>
        <span>
          <i style={{ background: 'var(--c-comp-2)' }} /> Dia a dia {pct(variable / income)}
        </span>
        <span>
          <i style={{ background: 'var(--c-comp-3)' }} /> Livre {pct(free / income)}
        </span>
      </div>
    </div>
  );
}

export function PlanningStats({ s }: { s: MonthSummary }) {
  return (
    <div className={styles.stats}>
      <div className={styles.stat}>
        <span>Renda prevista</span>
        <strong>
          <Money cents={s.income.plannedCents} />
        </strong>
      </div>
      <div className={styles.stat}>
        <span>Despesas fixas</span>
        <strong>
          <Money cents={s.fixed.plannedCents} />
        </strong>
      </div>
      <div className={styles.stat}>
        <span>Orçamento variável</span>
        <strong>
          <Money cents={s.variable.budgetCents} />
        </strong>
      </div>
      <div className={styles.stat}>
        <span>Renda comprometida</span>
        <strong className="tabular">{pct(s.income.committedByFixedRatio)}</strong>
      </div>
    </div>
  );
}
