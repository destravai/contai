import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import {
  ArrowRight,
  BarChart3,
  Calculator,
  CalendarCheck,
  CalendarClock,
  Camera,
  FileUp,
  Inbox,
  PiggyBank,
  Plus,
  Sparkles,
  Target,
  Wallet,
} from 'lucide-react';
import { addMonths, formatBRL, formatDateBR, formatMonthBR, monthOf, today } from '@contai/shared';
import { Banner, Button, Card, Money, ProgressBar, buttonClass } from '../../design-system';
import { useProfile } from '../settings/profile';
import { SKIP_KEY } from '../onboarding/OnboardingPage';
import { useFixedExpenses, useMonthData, useMonthSummary } from '../planning/api';
import { StatusToggle } from '../planning/PlanningPage';
import { IncomeComposition } from '../snapshot/SnapshotStats';
import { useCategories } from '../planning/api';
import { usePendingCount, useTransactions } from '../transactions/api';
import { TransactionItem } from '../transactions/TransactionsPage';
import { TransactionSheet } from '../transactions/TransactionSheet';
import { InsightsCard } from '../alerts/AlertsPage';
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
      <Card className={`${styles.hero} ${styles.heroCard}`}>
        <span className={styles.heroLabel}>Saldo planejado do mês</span>
        <Money cents={summary.balances.plannedCents} size="display" tone="auto" />
        {summary.dailyLimitCents > 0 ? (
          <p className={styles.sticker}>
            {formatBRL(summary.dailyLimitCents)} por dia até o fim do mês
          </p>
        ) : null}
        <IncomeComposition s={summary} />
        <nav className={styles.heroLinks} aria-label="Atalhos do mês">
          <Link to="/painel" className={styles.tile}>
            <BarChart3 size={20} aria-hidden="true" />
            <span>Painel do mês</span>
          </Link>
          <Link to="/fotografia" className={styles.tile}>
            <Camera size={20} aria-hidden="true" />
            <span>Fotografia completa</span>
          </Link>
          <Link to="/fechamento" className={styles.tile}>
            <CalendarCheck size={20} aria-hidden="true" />
            <span>Fechamento de {formatMonthBR(addMonths(monthOf(today()), -1))}</span>
          </Link>
          <Link to="/importar" className={styles.tile}>
            <FileUp size={20} aria-hidden="true" />
            <span>Importar extrato</span>
          </Link>
          <Link to="/simular" className={styles.tile}>
            <Calculator size={20} aria-hidden="true" />
            <span>Simular uma compra</span>
          </Link>
          <Link to="/metas" className={styles.tile}>
            <Target size={20} aria-hidden="true" />
            <span>Metas de economia</span>
          </Link>
        </nav>
      </Card>

      <InsightsCard />
      <ReviewBanner />
      <SpendingCard
        spentCents={summary.variable.spentCents}
        budgetCents={summary.variable.budgetCents}
        ratio={summary.variable.consumedRatio}
        dailyLimitCents={summary.dailyLimitCents}
        elapsed={summary.time.daysElapsed / summary.time.daysInMonth}
      />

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

      <Link to="/assistente" className={buttonClass({ block: true })}>
        <Sparkles size={20} aria-hidden="true" />
        Perguntar ao assistente
      </Link>
    </>
  );
}

function ReviewBanner() {
  const pending = usePendingCount();
  if (!pending.data) return null;
  return (
    <Link to="/revisao" className={styles.review}>
      <Inbox size={18} aria-hidden="true" />
      <span>
        <strong>{pending.data}</strong>{' '}
        {pending.data === 1 ? 'lançamento aguarda' : 'lançamentos aguardam'} sua revisão
      </span>
      <ArrowRight size={16} aria-hidden="true" />
    </Link>
  );
}

function SpendingCard({
  spentCents,
  budgetCents,
  ratio,
  dailyLimitCents,
  elapsed,
}: {
  spentCents: number;
  budgetCents: number;
  ratio: number | null;
  dailyLimitCents: number;
  elapsed: number;
}) {
  const month = monthOf(today());
  const recent = useTransactions({ month });
  const categories = useCategories();
  const [creating, setCreating] = useState(false);
  const catById = new Map((categories.data ?? []).map((c) => [c.id, c]));
  const last = (recent.data ?? []).slice(0, 4);
  const tone =
    ratio === null
      ? 'no_budget'
      : ratio > 1
        ? 'over'
        : ratio >= 0.9
          ? 'danger'
          : ratio >= 0.75
            ? 'warning'
            : 'ok';

  return (
    <Card>
      <div className={styles.sectionHeader}>
        <h2>Gastos do dia a dia</h2>
        <Button size="small" icon={<Plus size={16} />} onClick={() => setCreating(true)}>
          Lançar
        </Button>
      </div>
      {budgetCents > 0 ? (
        <div className={styles.hero}>
          <p className={styles.muted} style={{ margin: 0 }}>
            <strong style={{ color: 'var(--c-text)' }}>{formatBRL(spentCents)}</strong> de{' '}
            {formatBRL(budgetCents)} do orçamento variável
          </p>
          <ProgressBar
            ratio={ratio ?? 0}
            tone={tone}
            marker={elapsed}
            label={`${Math.round((ratio ?? 0) * 100)}% do orçamento variável usado`}
          />
          <p className={styles.muted} style={{ margin: 0 }}>
            {dailyLimitCents > 0 ? (
              <>
                Para fechar o mês dentro do planejado: até{' '}
                <strong style={{ color: 'var(--c-text)' }}>{formatBRL(dailyLimitCents)}</strong> por
                dia.
              </>
            ) : (
              'O orçamento variável deste mês já foi usado.'
            )}
          </p>
        </div>
      ) : (
        <p className={styles.muted}>
          Defina um orçamento no <Link to="/planejamento">Planejamento</Link> para acompanhar o
          ritmo.
        </p>
      )}

      {last.length > 0 ? (
        <>
          <div className={styles.sectionHeader} style={{ marginTop: 'var(--sp-4)' }}>
            <h3 className={styles.subTitle}>Últimos lançamentos</h3>
            <Link to="/lancamentos" className={styles.more}>
              Ver todos
            </Link>
          </div>
          <ul className={styles.bills}>
            {last.map((t) => (
              <li key={t.id}>
                <TransactionItem
                  t={t}
                  category={t.category_id ? catById.get(t.category_id) : undefined}
                />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className={styles.muted}>Nenhum lançamento neste mês ainda.</p>
      )}
      <TransactionSheet open={creating} onClose={() => setCreating(false)} />
    </Card>
  );
}
