import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { PiggyBank, Plus } from 'lucide-react';
import { goalsFitPlan, type GoalStatus } from '@contai/finance-engine';
import { formatBRL, formatDateBR, formatMonthBR, monthOf, today } from '@contai/shared';
import {
  AmountInput,
  Banner,
  Button,
  Card,
  EmptyState,
  Money,
  ProgressBar,
  Sheet,
  TextField,
  useToast,
} from '../../design-system';
import { useMonthSummary } from '../planning/api';
import {
  useAddContribution,
  useDeleteContribution,
  useDeleteGoal,
  useGoals,
  useSaveGoal,
  type GoalWithProgress,
} from './api';
import styles from './Projections.module.css';

const STATUS_TEXT: Record<GoalStatus, string> = {
  done: 'Meta alcançada',
  no_deadline: 'Sem prazo',
  on_track: 'No ritmo',
  behind: 'Abaixo do ritmo',
  overdue: 'Prazo vencido',
};

const STATUS_CLASS: Record<GoalStatus, string> = {
  done: styles.statusPositive!,
  no_deadline: '',
  on_track: styles.statusPositive!,
  behind: styles.statusWarning!,
  overdue: styles.statusNegative!,
};

const ERROR_TEXT = 'Não foi possível salvar. Verifique a conexão e tente de novo.';

export function GoalsPage() {
  const goals = useGoals();
  const { summary } = useMonthSummary(monthOf(today()));
  const [editing, setEditing] = useState<GoalWithProgress | 'new' | null>(null);
  const [depositing, setDepositing] = useState<{
    goal: GoalWithProgress;
    withdraw: boolean;
  } | null>(null);

  const list = goals.data ?? [];
  const fit = summary
    ? goalsFitPlan(
        list.map((g) => g.progress),
        summary.balances.plannedCents,
      )
    : null;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1>Metas de economia</h1>
        <Button size="small" icon={<Plus size={16} />} onClick={() => setEditing('new')}>
          Meta
        </Button>
      </header>

      {goals.error ? <Banner tone="negative">Não foi possível carregar as metas.</Banner> : null}
      {goals.isLoading ? <p aria-busy="true">Carregando…</p> : null}

      {goals.data && list.length === 0 ? (
        <Card>
          <EmptyState title="Nenhuma meta ainda">
            Crie uma meta (reserva de emergência, viagem, troca do carro) e registre o que for
            guardando. O app calcula quanto falta e quanto guardar por mês.
          </EmptyState>
        </Card>
      ) : null}

      {fit && fit.monthlyNeededCents > 0 ? (
        <Banner tone={fit.fits ? 'positive' : 'warning'}>
          Suas metas com prazo pedem {formatBRL(fit.monthlyNeededCents)} por mês.{' '}
          {fit.fits
            ? `Cabe na sobra planejada de ${formatMonthBR(summary!.month)} (${formatBRL(fit.plannedBalanceCents)}).`
            : `A sobra planejada de ${formatMonthBR(summary!.month)} é ${formatBRL(fit.plannedBalanceCents)}: faltam ${formatBRL(fit.shortfallCents)}. Reveja prazos ou o `}
          {fit.fits ? null : <Link to="/planejamento">planejamento</Link>}
          {fit.fits ? null : '.'}
        </Banner>
      ) : null}

      {list.map((g) => (
        <GoalCard
          key={g.id}
          goal={g}
          onEdit={() => setEditing(g)}
          onDeposit={(withdraw) => setDepositing({ goal: g, withdraw })}
        />
      ))}

      <p className={styles.muted}>
        Os valores guardados são os que você registra aqui; o app não move dinheiro nem lê saldos de
        banco. Depósitos em metas não entram como gasto no mês.
      </p>

      <GoalSheet value={editing} onClose={() => setEditing(null)} />
      <ContributionSheet value={depositing} onClose={() => setDepositing(null)} />
    </div>
  );
}

function GoalCard({
  goal,
  onEdit,
  onDeposit,
}: {
  goal: GoalWithProgress;
  onEdit: () => void;
  onDeposit: (withdraw: boolean) => void;
}) {
  const p = goal.progress;
  const removeContribution = useDeleteContribution();
  const [showHistory, setShowHistory] = useState(false);
  return (
    <Card className={styles.goal}>
      <div className={styles.goalHead}>
        <h2>
          <PiggyBank size={18} aria-hidden="true" style={{ verticalAlign: '-3px' }} /> {goal.name}
        </h2>
        <span className={`${styles.status} ${STATUS_CLASS[p.status]}`}>
          {STATUS_TEXT[p.status]}
        </span>
      </div>
      <ProgressBar
        ratio={p.ratio}
        tone={p.status === 'behind' ? 'warning' : p.status === 'overdue' ? 'danger' : 'ok'}
        marker={
          p.expectedByNowCents !== null && goal.target_cents > 0
            ? p.expectedByNowCents / goal.target_cents
            : undefined
        }
        label={`Progresso da meta ${goal.name}`}
      />
      <div className={styles.goalNumbers}>
        <span>
          Guardado <Money cents={p.savedCents} /> de <Money cents={goal.target_cents} />
        </span>
        <span>
          Falta <Money cents={p.remainingCents} />
        </span>
      </div>
      {goal.target_date && p.status !== 'done' ? (
        <p className={styles.muted}>
          Prazo {formatDateBR(goal.target_date)}
          {p.monthlyNeededCents !== null && p.monthsLeft
            ? ` · guarde ${formatBRL(p.monthlyNeededCents)} por mês (${p.monthsLeft} ${p.monthsLeft === 1 ? 'mês' : 'meses'}, contando este)`
            : p.status === 'overdue'
              ? ' · o prazo passou; edite a meta para definir um novo'
              : ''}
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button size="small" onClick={() => onDeposit(false)}>
          Guardar
        </Button>
        <Button
          size="small"
          variant="secondary"
          onClick={() => onDeposit(true)}
          disabled={p.savedCents === 0}
        >
          Retirar
        </Button>
        <Button size="small" variant="secondary" onClick={onEdit}>
          Editar
        </Button>
        {goal.contributions.length > 0 ? (
          <Button size="small" variant="secondary" onClick={() => setShowHistory((v) => !v)}>
            {showHistory ? 'Ocultar histórico' : `Histórico (${goal.contributions.length})`}
          </Button>
        ) : null}
      </div>
      {showHistory ? (
        <ul className={styles.history} aria-label={`Histórico de ${goal.name}`}>
          {goal.contributions.map((c) => (
            <li key={c.id}>
              <span>{formatDateBR(c.occurred_on)}</span>
              <span className="tabular">
                {c.amount_cents > 0 ? '+' : '−'}
                {formatBRL(Math.abs(c.amount_cents))}
              </span>
              <button
                type="button"
                className={styles.linkButton}
                aria-label={`Apagar registro de ${formatDateBR(c.occurred_on)}`}
                onClick={() => {
                  if (window.confirm('Apagar este registro?')) removeContribution.mutate(c.id);
                }}
              >
                Apagar
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function GoalSheet({
  value,
  onClose,
}: {
  value: GoalWithProgress | 'new' | null;
  onClose: () => void;
}) {
  const save = useSaveGoal();
  const remove = useDeleteGoal();
  const [form, setForm] = useState<{ name: string; target: number; date: string } | null>(null);
  const [last, setLast] = useState<typeof value>(null);
  if (value !== last) {
    setLast(value);
    setForm(
      value === 'new'
        ? { name: '', target: 0, date: '' }
        : value
          ? { name: value.name, target: value.target_cents, date: value.target_date ?? '' }
          : null,
    );
  }
  const minDate = value && value !== 'new' ? value.started_on : today();
  const valid = form && form.name.trim() && form.target > 0 && (!form.date || form.date >= minDate);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form || !valid) return;
    await save.mutateAsync({
      id: value && value !== 'new' ? value.id : undefined,
      name: form.name.trim(),
      target_cents: form.target,
      target_date: form.date || null,
    });
    onClose();
  }

  async function del() {
    if (
      value &&
      value !== 'new' &&
      window.confirm(`Excluir a meta "${value.name}" e o histórico dela?`)
    ) {
      await remove.mutateAsync(value.id);
      onClose();
    }
  }

  return (
    <Sheet
      open={value !== null}
      onClose={onClose}
      title={value === 'new' ? 'Nova meta' : 'Editar meta'}
    >
      {form ? (
        <form className={styles.form} onSubmit={submit}>
          <TextField
            label="Nome"
            placeholder="Ex.: Reserva de emergência"
            value={form.name}
            maxLength={60}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <div className={styles.grid2}>
            <AmountInput
              label="Valor da meta"
              value={form.target}
              onChange={(v) => setForm({ ...form, target: v })}
            />
            <TextField
              label="Prazo (opcional)"
              type="date"
              min={minDate}
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </div>
          {save.isError || remove.isError ? <Banner tone="negative">{ERROR_TEXT}</Banner> : null}
          <div className={styles.formActions}>
            {value !== 'new' ? (
              <Button variant="danger" onClick={() => void del()} loading={remove.isPending}>
                Excluir
              </Button>
            ) : (
              <Button variant="secondary" onClick={onClose}>
                Cancelar
              </Button>
            )}
            <Button type="submit" disabled={!valid} loading={save.isPending}>
              Salvar
            </Button>
          </div>
        </form>
      ) : null}
    </Sheet>
  );
}

function ContributionSheet({
  value,
  onClose,
}: {
  value: { goal: GoalWithProgress; withdraw: boolean } | null;
  onClose: () => void;
}) {
  const add = useAddContribution();
  const toast = useToast();
  const [amount, setAmount] = useState(0);
  const [date, setDate] = useState(today());
  const [last, setLast] = useState<typeof value>(null);
  if (value !== last) {
    setLast(value);
    setAmount(0);
    setDate(today());
  }
  const max = value?.withdraw ? value.goal.progress.savedCents : Infinity;
  const valid = amount > 0 && amount <= max && date <= today();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!value || !valid) return;
    await add.mutateAsync({
      goal_id: value.goal.id,
      amount_cents: value.withdraw ? -amount : amount,
      occurred_on: date,
    });
    toast({ message: value.withdraw ? 'Retirada registrada.' : 'Valor guardado registrado.' });
    onClose();
  }

  return (
    <Sheet
      open={value !== null}
      onClose={onClose}
      title={value ? `${value.withdraw ? 'Retirar de' : 'Guardar em'} ${value.goal.name}` : ''}
    >
      {value ? (
        <form className={styles.form} onSubmit={submit}>
          <div className={styles.grid2}>
            <AmountInput
              label="Valor"
              value={amount}
              onChange={setAmount}
              error={amount > max ? `Máximo ${formatBRL(max)}` : null}
            />
            <TextField
              label="Data"
              type="date"
              max={today()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          {add.isError ? <Banner tone="negative">{ERROR_TEXT}</Banner> : null}
          <div className={styles.formActions}>
            <Button variant="secondary" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!valid} loading={add.isPending}>
              Registrar
            </Button>
          </div>
        </form>
      ) : null}
    </Sheet>
  );
}
