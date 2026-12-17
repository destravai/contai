import { Link, Navigate } from 'react-router';
import { ArrowRight, CalendarClock, PiggyBank, Wallet } from 'lucide-react';
import { formatDateBR, formatMonthBR, monthOf, today } from '@contai/shared';
import { Banner, Card, Money, buttonClass } from '../../design-system';
import { useProfile } from '../settings/profile';
import { SKIP_KEY } from '../onboarding/OnboardingPage';
import { useFixedExpenses, useMonthData, useMonthSummary } from '../planning/api';
import { StatusToggle } from '../planning/PlanningPage';
import { IncomeComposition } from '../snapshot/SnapshotStats';
import styles from './HomePage.module.css';

function greeting(hour: number): string {
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

function hourInSaoPaulo(): number {
  return Number(
    new Intl.DateTimeFormat('pt-BR', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'America/Sao_Paulo',
    }).format(new Date()),
  );
}

export function HomePage() {
  const { data: profile, isLoading } = useProfile();
  const name = profile?.display_name?.split(' ')[0];
  const onboarded = Boolean(profile?.onboarding_completed_at);

  if (!isLoading && profile && !onboarded && !sessionStorage.getItem(SKIP_KEY)) {
    return <Navigate to="/configurar" replace />;
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.eyebrow}>{formatMonthBR(monthOf(today()))}</span>
        <h1>
          {greeting(hourInSaoPaulo())}
          {name ? `, ${name}` : ''}
        </h1>
      </header>
      {isLoading ? null : onboarded ? <MonthOverview /> : <SetupCard />}
    </div>
  );
}

function SetupCard() {
  return (
    <Card className={styles.next}>
      <h2>Vamos montar sua fotografia financeira</h2>
      <p>Em poucos minutos, o ContAI conversa com você para cadastrar:</p>
      <ul className={styles.steps}>
        <li>
          <Wallet size={18} aria-hidden="true" /> Suas receitas e quando elas caem
        </li>
        <li>
          <CalendarClock size={18} aria-hidden="true" /> Despesas fixas e vencimentos
        </li>
        <li>
          <PiggyBank size={18} aria-hidden="true" /> Orçamento por categoria
        </li>
      </ul>
      <Link to="/configurar" className={`${buttonClass({ block: true })} ${styles.cta}`}>
        Começar agora
      </Link>
    </Card>
  );
}

function MonthOverview() {
  const month = monthOf(today());
  const { summary, error } = useMonthSummary(month);
  const { data } = useMonthData(month);
  const { data: fixed } = useFixedExpenses();

  if (error) return <Banner tone="negative">Não foi possível carregar seu mês.</Banner>;
  if (!summary) return <p aria-busy="true">Carregando…</p>;

  const nameOf = new Map((fixed ?? []).map((f) => [f.id, f.name]));
  const upcoming = (data?.planned ?? [])
    .filter((p) => p.source_type === 'fixed_expense' && p.status === 'pending')
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .slice(0, 5);
  const t = today();

  return (
    <>
      <Card className={styles.hero}>
        <span className={styles.heroLabel}>Saldo planejado do mês</span>
        <Money cents={summary.balances.plannedCents} size="display" tone="auto" />
        <IncomeComposition s={summary} />
        <Link to="/fotografia" className={styles.more}>
          Ver fotografia completa <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </Card>

      <Card>
        <div className={styles.sectionHeader}>
          <h2>Próximas contas</h2>
          <Link to="/planejamento?aba=fixas" className={styles.more}>
            Ver todas
          </Link>
        </div>
        {upcoming.length === 0 ? (
          <p className={styles.muted}>Nenhuma conta fixa pendente neste mês.</p>
        ) : (
          <ul className={styles.bills}>
            {upcoming.map((p) => {
              const overdue = p.due_date < t;
              return (
                <li key={p.id}>
                  <span className={styles.billMain}>
                    {nameOf.get(p.fixed_expense_id ?? '') ?? 'Despesa fixa'}
                    <small style={overdue ? { color: 'var(--c-negative)' } : undefined}>
                      {overdue ? 'Venceu em ' : 'Vence em '}
                      {formatDateBR(p.due_date)}
                    </small>
                  </span>
                  <Money cents={p.amount_cents} />
                  <StatusToggle item={p} kind="expense" />
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
