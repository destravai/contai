import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Check, CloudOff, Plus } from 'lucide-react';
import type { CategorySummary } from '@contai/finance-engine';
import {
  formatBRL,
  formatDateBR,
  monthOf,
  PAYMENT_METHOD_LABELS,
  today,
  type PaymentMethod,
} from '@contai/shared';
import {
  AmountInput,
  Banner,
  Button,
  Card,
  EmptyState,
  Money,
  ProgressBar,
  SelectField,
  Sheet,
  TextField,
} from '../../design-system';
import type {
  CategoryRow,
  FixedExpenseRow,
  FixedRecurrence,
  IncomeSourceRow,
  PlannedItemRow,
} from '../../lib/db-types';
import { CategoryIcon } from './CategoryIcon';
import {
  useCategories,
  useCreateCategory,
  useDeleteSource,
  useFixedExpenses,
  useIncomeSources,
  useMonthData,
  useMonthSummary,
  usePeople,
  useSaveBudget,
  useSaveFixed,
  useSaveIncome,
  useSettlePlanned,
  type FixedInput,
  type IncomeInput,
} from './api';
import { usePendingFor } from '../../sync/SyncProvider';
import { RecurringSuggestions, type FixedDraft } from '../projections/RecurringSuggestions';
import { useDismissRecurrence } from '../projections/api';
import styles from './Planning.module.css';

const TABS = [
  { id: 'orcamento', label: 'Orçamento' },
  { id: 'receitas', label: 'Receitas' },
  { id: 'fixas', label: 'Fixas' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const DAY_OPTIONS = Array.from({ length: 31 }, (_, i) => ({
  value: String(i + 1),
  label: `Dia ${i + 1}`,
}));
const PAYMENT_OPTIONS = [
  { value: '', label: 'Não informado' },
  ...(Object.entries(PAYMENT_METHOD_LABELS) as [PaymentMethod, string][]).map(([value, label]) => ({
    value,
    label,
  })),
];
const RECURRENCE_LABEL: Record<FixedRecurrence, string> = {
  monthly: 'Todo mês',
  yearly: 'Anual',
  installments: 'Parcelado',
};

const errorText = 'Não foi possível salvar. Verifique os dados e sua conexão.';

export function PlanningPage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get('aba'))?.id ?? 'orcamento') as TabId;

  return (
    <div className={styles.page}>
      <h1>Planejamento</h1>
      <div className={styles.tabs} role="tablist" aria-label="Seções do planejamento">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            className={styles.tab}
            aria-selected={tab === t.id}
            onClick={() => setParams({ aba: t.id }, { replace: true })}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'orcamento' ? <BudgetsTab /> : tab === 'receitas' ? <IncomesTab /> : <FixedTab />}
      </div>
    </div>
  );
}

/** Item previsto do mês atual para cada origem (para mostrar e alternar pago/recebido). */
function usePlannedBySource() {
  const month = monthOf(today());
  const { data } = useMonthData(month);
  const map = new Map<string, PlannedItemRow>();
  for (const p of data?.planned ?? []) {
    const key = p.income_source_id ?? p.fixed_expense_id;
    if (key) map.set(key, p);
  }
  return map;
}

export function StatusToggle({
  item,
  kind,
}: {
  item: PlannedItemRow | undefined;
  kind: 'income' | 'expense';
}) {
  const settle = useSettlePlanned();
  const queued = usePendingFor('planned', item?.id ?? '');
  if (!item) return <small style={{ color: 'var(--c-text-3)' }}>Fora deste mês</small>;
  // Feito sem conexão: mostra o estado escolhido até o envio.
  const queuedOp =
    queued?.status === 'pending' && queued.op.kind === 'planned.settle' ? queued.op : null;
  const done = queuedOp ? queuedOp.settled : item.status === 'paid' || item.status === 'received';
  const doneLabel = kind === 'income' ? 'Recebida' : 'Paga';
  const pendingLabel = kind === 'income' ? 'A receber' : 'Pendente';
  return (
    <button
      type="button"
      className={styles.status}
      aria-pressed={done}
      disabled={settle.isPending}
      title={
        done
          ? 'Toque para voltar a pendente'
          : kind === 'income'
            ? 'Marcar como recebida'
            : 'Marcar como paga'
      }
      onClick={() =>
        settle.mutate({
          id: item.id,
          settled: !done,
          summary: {
            title: kind === 'income' ? 'Receita prevista' : 'Conta prevista',
            detail: `${!done ? (kind === 'income' ? 'Marcada como recebida' : 'Marcada como paga') : 'Voltou a pendente'} · vence ${formatDateBR(item.due_date)}`,
            amountCents: kind === 'income' ? item.amount_cents : -item.amount_cents,
          },
        })
      }
    >
      {queuedOp ? (
        <CloudOff size={14} aria-label="aguardando envio" />
      ) : done ? (
        <Check size={14} aria-hidden="true" />
      ) : null}
      {done ? doneLabel : pendingLabel}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Orçamento
// ---------------------------------------------------------------------------
function BudgetsTab() {
  const month = monthOf(today());
  const { summary, isLoading, error } = useMonthSummary(month);
  const { data: categories } = useCategories();
  const [editing, setEditing] = useState<CategorySummary | null>(null);
  const [creating, setCreating] = useState(false);

  if (error) return <Banner tone="negative">Não foi possível carregar o orçamento.</Banner>;
  if (isLoading || !summary) return <p aria-busy="true">Carregando…</p>;

  const catById = new Map((categories ?? []).map((c) => [c.id, c]));
  const rows = [...summary.categories].sort(
    (a, b) =>
      b.limitCents - a.limitCents ||
      (catById.get(a.categoryId)?.sort_order ?? 0) - (catById.get(b.categoryId)?.sort_order ?? 0),
  );
  const elapsed = summary.time.daysElapsed / summary.time.daysInMonth;

  return (
    <Card>
      <div className={styles.groupTitle}>
        <h2>Gastos variáveis</h2>
        <Button
          size="small"
          variant="secondary"
          icon={<Plus size={16} />}
          onClick={() => setCreating(true)}
        >
          Categoria
        </Button>
      </div>
      <div className={styles.list}>
        {rows.map((c) => {
          const cat = catById.get(c.categoryId);
          return (
            <div key={c.categoryId} className={styles.row}>
              <button type="button" className={styles.rowButton} onClick={() => setEditing(c)}>
                {cat ? <CategoryIcon icon={cat.icon} color={cat.color} /> : null}
                <span className={styles.rowMain}>
                  <span className={styles.rowTitle}>
                    <span>{cat?.name ?? 'Categoria'}</span>
                    <span className="tabular">
                      {c.limitCents > 0 ? (
                        <>
                          {formatBRL(c.spentCents)}{' '}
                          <small style={{ color: 'var(--c-text-3)' }}>
                            de {formatBRL(c.limitCents)}
                          </small>
                        </>
                      ) : (
                        <small style={{ color: 'var(--c-text-3)' }}>Sem limite</small>
                      )}
                    </span>
                  </span>
                  {c.limitCents > 0 ? (
                    <ProgressBar
                      ratio={c.consumedRatio ?? 0}
                      tone={c.status}
                      marker={elapsed}
                      label={`${cat?.name}: ${Math.round((c.consumedRatio ?? 0) * 100)}% do orçamento usado`}
                    />
                  ) : null}
                </span>
              </button>
            </div>
          );
        })}
      </div>
      <div className={styles.totals}>
        <span>Total do orçamento</span>
        <Money cents={summary.variable.budgetCents} />
      </div>

      <BudgetSheet
        summary={editing}
        category={editing ? catById.get(editing.categoryId) : undefined}
        onClose={() => setEditing(null)}
      />
      <NewCategorySheet open={creating} onClose={() => setCreating(false)} />
    </Card>
  );
}

function BudgetSheet({
  summary,
  category,
  onClose,
}: {
  summary: CategorySummary | null;
  category: CategoryRow | undefined;
  onClose: () => void;
}) {
  const save = useSaveBudget(monthOf(today()));
  const [value, setValue] = useState(0);
  const [lastId, setLastId] = useState<string | null>(null);
  if (summary && summary.categoryId !== lastId) {
    setLastId(summary.categoryId);
    setValue(summary.limitCents);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!summary) return;
    await save.mutateAsync({ categoryId: summary.categoryId, limitCents: value });
    onClose();
  }

  return (
    <Sheet open={summary !== null} onClose={onClose} title={`Orçamento de ${category?.name ?? ''}`}>
      <form className={styles.form} onSubmit={submit}>
        <AmountInput
          label="Limite mensal"
          value={value}
          onChange={setValue}
          hint={
            summary
              ? `Gasto até agora: ${formatBRL(summary.spentCents)}. Vale para este mês e os próximos.`
              : undefined
          }
          autoFocus
        />
        {save.isError ? <Banner tone="negative">{errorText}</Banner> : null}
        <div className={styles.formActions}>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={save.isPending}>
            Salvar limite
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function NewCategorySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateCategory();
  const save = useSaveBudget(monthOf(today()));
  const [name, setName] = useState('');
  const [limit, setLimit] = useState(0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const id = await create.mutateAsync({ name, kind: 'variable' });
    if (limit > 0) await save.mutateAsync({ categoryId: id, limitCents: limit });
    setName('');
    setLimit(0);
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Nova categoria">
      <form className={styles.form} onSubmit={submit}>
        <TextField
          label="Nome"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
        <AmountInput label="Limite mensal (opcional)" value={limit} onChange={setLimit} />
        {create.isError ? (
          <Banner tone="negative">
            Não foi possível criar. Já existe uma categoria com esse nome?
          </Banner>
        ) : null}
        <div className={styles.formActions}>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={!name.trim()}
            loading={create.isPending || save.isPending}
          >
            Criar categoria
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Receitas
// ---------------------------------------------------------------------------
function IncomesTab() {
  const { data: incomes, isLoading, error } = useIncomeSources();
  const { data: people } = usePeople();
  const planned = usePlannedBySource();
  const [editing, setEditing] = useState<IncomeSourceRow | 'new' | null>(null);

  if (error) return <Banner tone="negative">Não foi possível carregar as receitas.</Banner>;
  if (isLoading || !incomes) return <p aria-busy="true">Carregando…</p>;

  const personById = new Map((people ?? []).map((p) => [p.id, p.name]));
  const monthlyTotal = incomes
    .filter((i) => i.active && i.recurrence === 'monthly')
    .reduce((s, i) => s + i.amount_cents, 0);

  return (
    <Card>
      <div className={styles.groupTitle}>
        <h2>Receitas</h2>
        <Button
          size="small"
          variant="secondary"
          icon={<Plus size={16} />}
          onClick={() => setEditing('new')}
        >
          Receita
        </Button>
      </div>
      {incomes.length === 0 ? (
        <EmptyState title="Nenhuma receita cadastrada">
          Cadastre o que entra por mês para calcular seu saldo.
        </EmptyState>
      ) : (
        <div className={styles.list}>
          {incomes.map((i) => (
            <div key={i.id} className={styles.row}>
              <button type="button" className={styles.rowButton} onClick={() => setEditing(i)}>
                <span className={styles.rowMain}>
                  <span className={styles.rowTitle}>
                    <span>{i.name}</span>
                    <Money cents={i.amount_cents} />
                  </span>
                  <small>
                    {i.recurrence === 'monthly'
                      ? `Todo mês, dia ${i.expected_day ?? 1}`
                      : `Eventual, ${formatDateBR(i.starts_on)}`}
                    {i.person_id && personById.get(i.person_id)
                      ? ` · ${personById.get(i.person_id)}`
                      : ''}
                    {i.origin ? ` · ${i.origin}` : ''}
                  </small>
                </span>
              </button>
              <StatusToggle item={planned.get(i.id)} kind="income" />
            </div>
          ))}
        </div>
      )}
      <div className={styles.totals}>
        <span>Renda mensal recorrente</span>
        <Money cents={monthlyTotal} />
      </div>
      <IncomeSheet value={editing} onClose={() => setEditing(null)} />
    </Card>
  );
}

function IncomeSheet({
  value,
  onClose,
}: {
  value: IncomeSourceRow | 'new' | null;
  onClose: () => void;
}) {
  const save = useSaveIncome();
  const remove = useDeleteSource('income_sources');
  const { data: people } = usePeople();
  const { data: categories } = useCategories();
  const [form, setForm] = useState<IncomeInput | null>(null);
  const [lastValue, setLastValue] = useState<typeof value>(null);

  if (value !== lastValue) {
    setLastValue(value);
    if (value === 'new') {
      setForm({
        person_id: people?.[0]?.id ?? null,
        category_id: categories?.find((c) => c.slug === 'salario')?.id ?? null,
        name: '',
        origin: null,
        amount_cents: 0,
        recurrence: 'monthly',
        expected_day: 5,
        starts_on: `${monthOf(today())}-01`,
      });
    } else if (value) {
      const { active: _a, ...rest } = value;
      setForm(rest);
    } else setForm(null);
  }

  const incomeCats = (categories ?? []).filter((c) => c.kind === 'income');
  const valid = form && form.name.trim() && form.amount_cents > 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form || !valid) return;
    await save.mutateAsync({
      ...form,
      name: form.name.trim(),
      origin: form.origin?.trim() || null,
    });
    onClose();
  }

  async function del() {
    if (value && value !== 'new' && window.confirm(`Excluir a receita "${value.name}"?`)) {
      await remove.mutateAsync(value.id);
      onClose();
    }
  }

  return (
    <Sheet
      open={value !== null}
      onClose={onClose}
      title={value === 'new' ? 'Nova receita' : 'Editar receita'}
    >
      {form ? (
        <form className={styles.form} onSubmit={submit}>
          <TextField
            label="Nome"
            placeholder="Ex.: Salário, aluguel recebido"
            value={form.name}
            maxLength={60}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <AmountInput
            label="Valor"
            value={form.amount_cents}
            onChange={(v) => setForm({ ...form, amount_cents: v })}
          />
          <div className={styles.grid2}>
            <SelectField
              label="Recorrência"
              options={[
                { value: 'monthly', label: 'Todo mês' },
                { value: 'none', label: 'Eventual' },
              ]}
              value={form.recurrence}
              onChange={(e) =>
                setForm({ ...form, recurrence: e.target.value as IncomeInput['recurrence'] })
              }
            />
            {form.recurrence === 'monthly' ? (
              <SelectField
                label="Cai no"
                options={DAY_OPTIONS}
                value={String(form.expected_day ?? 1)}
                onChange={(e) => setForm({ ...form, expected_day: Number(e.target.value) })}
              />
            ) : (
              <TextField
                label="Data prevista"
                type="date"
                value={form.starts_on}
                onChange={(e) => setForm({ ...form, starts_on: e.target.value })}
              />
            )}
          </div>
          <div className={styles.grid2}>
            <SelectField
              label="Pessoa"
              options={[
                { value: '', label: 'Ninguém em específico' },
                ...(people ?? []).map((p) => ({ value: p.id, label: p.name })),
              ]}
              value={form.person_id ?? ''}
              onChange={(e) => setForm({ ...form, person_id: e.target.value || null })}
            />
            <SelectField
              label="Categoria"
              options={incomeCats.map((c) => ({ value: c.id, label: c.name }))}
              value={form.category_id ?? ''}
              onChange={(e) => setForm({ ...form, category_id: e.target.value || null })}
            />
          </div>
          <TextField
            label="Origem (opcional)"
            placeholder="Ex.: empresa, cliente"
            value={form.origin ?? ''}
            maxLength={60}
            onChange={(e) => setForm({ ...form, origin: e.target.value })}
          />
          {save.isError || remove.isError ? <Banner tone="negative">{errorText}</Banner> : null}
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

// ---------------------------------------------------------------------------
// Despesas fixas
// ---------------------------------------------------------------------------
function FixedTab() {
  const { data: fixed, isLoading, error } = useFixedExpenses();
  const { data: categories } = useCategories();
  const planned = usePlannedBySource();
  const [editing, setEditing] = useState<FixedExpenseRow | 'new' | FixedDraft | null>(null);
  const dismiss = useDismissRecurrence();

  if (error) return <Banner tone="negative">Não foi possível carregar as despesas fixas.</Banner>;
  if (isLoading || !fixed || !categories) return <p aria-busy="true">Carregando…</p>;

  const fixedCats = categories.filter((c) => c.kind === 'fixed');
  const groups = fixedCats
    .map((c) => ({ category: c, items: fixed.filter((f) => f.category_id === c.id) }))
    .filter((g) => g.items.length > 0);
  const monthTotal = [...planned.values()]
    .filter((p) => p.source_type === 'fixed_expense')
    .reduce((s, p) => s + p.amount_cents, 0);

  return (
    <Card>
      <div className={styles.groupTitle}>
        <h2>Despesas fixas</h2>
        <Button
          size="small"
          variant="secondary"
          icon={<Plus size={16} />}
          onClick={() => setEditing('new')}
        >
          Despesa
        </Button>
      </div>
      {groups.length === 0 ? (
        <EmptyState title="Nenhuma despesa fixa">
          Cadastre aluguel, escola, plano de saúde e outras contas do mês.
        </EmptyState>
      ) : (
        groups.map(({ category, items }) => (
          <section
            key={category.id}
            aria-label={category.name}
            style={{ marginTop: 'var(--sp-4)' }}
          >
            <h3
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                fontSize: 'var(--fs-small)',
                color: 'var(--c-text-2)',
              }}
            >
              <CategoryIcon icon={category.icon} color={category.color} size={14} />
              {category.name}
            </h3>
            <div className={styles.list}>
              {items.map((f) => (
                <div key={f.id} className={styles.row}>
                  <button type="button" className={styles.rowButton} onClick={() => setEditing(f)}>
                    <span className={styles.rowMain}>
                      <span className={styles.rowTitle}>
                        <span>{f.name}</span>
                        <Money cents={f.amount_cents} />
                      </span>
                      <small>
                        Vence dia {f.due_day} · {RECURRENCE_LABEL[f.recurrence]}
                        {f.recurrence === 'installments' ? ` (${f.installments_total}x)` : ''}
                        {f.payment_method ? ` · ${PAYMENT_METHOD_LABELS[f.payment_method]}` : ''}
                      </small>
                    </span>
                  </button>
                  <StatusToggle item={planned.get(f.id)} kind="expense" />
                </div>
              ))}
            </div>
          </section>
        ))
      )}
      <div className={styles.totals}>
        <span>Fixas previstas neste mês</span>
        <Money cents={monthTotal} />
      </div>
      <RecurringSuggestions fixedCategories={fixedCats} onUse={setEditing} />
      <FixedSheet
        value={editing}
        categories={fixedCats}
        onClose={() => setEditing(null)}
        onSaved={(v) => {
          // Salva a partir de uma sugestão: não sugerir o mesmo estabelecimento de novo.
          if (v && typeof v === 'object' && 'draft' in v) dismiss.mutate(v.merchant);
        }}
      />
    </Card>
  );
}

function FixedSheet({
  value,
  categories,
  onClose,
  onSaved,
}: {
  value: FixedExpenseRow | 'new' | FixedDraft | null;
  categories: CategoryRow[];
  onClose: () => void;
  onSaved?: (value: FixedExpenseRow | 'new' | FixedDraft | null) => void;
}) {
  const save = useSaveFixed();
  const remove = useDeleteSource('fixed_expenses');
  const [form, setForm] = useState<FixedInput | null>(null);
  const [lastValue, setLastValue] = useState<typeof value>(null);

  if (value !== lastValue) {
    setLastValue(value);
    if (value === 'new') {
      setForm({
        category_id: categories[0]?.id ?? '',
        person_id: null,
        name: '',
        amount_cents: 0,
        due_day: 10,
        recurrence: 'monthly',
        installments_total: null,
        payment_method: null,
        starts_on: `${monthOf(today())}-01`,
      });
    } else if (value && 'draft' in value) {
      setForm(value.draft);
    } else if (value) {
      const { active: _a, ...rest } = value;
      setForm(rest);
    } else setForm(null);
  }

  const valid =
    form &&
    form.name.trim() &&
    form.amount_cents > 0 &&
    (form.recurrence !== 'installments' || form.installments_total);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form || !valid) return;
    await save.mutateAsync({ ...form, name: form.name.trim() });
    onSaved?.(value);
    onClose();
  }

  const isNew = value === 'new' || (value !== null && 'draft' in value);

  async function del() {
    if (
      value &&
      value !== 'new' &&
      !('draft' in value) &&
      window.confirm(`Excluir a despesa "${value.name}"?`)
    ) {
      await remove.mutateAsync(value.id);
      onClose();
    }
  }

  return (
    <Sheet
      open={value !== null}
      onClose={onClose}
      title={isNew ? 'Nova despesa fixa' : 'Editar despesa fixa'}
    >
      {form ? (
        <form className={styles.form} onSubmit={submit}>
          {value && typeof value === 'object' && 'draft' in value ? (
            <Banner tone="info">
              Preenchido com base em {value.merchant}. Confira os dados antes de salvar.
              {value.note ? ` ${value.note}` : ''}
            </Banner>
          ) : null}
          <TextField
            label="Nome"
            placeholder="Ex.: Aluguel, escola"
            value={form.name}
            maxLength={60}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <SelectField
            label="Categoria"
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
            value={form.category_id}
            onChange={(e) => setForm({ ...form, category_id: e.target.value })}
          />
          <div className={styles.grid2}>
            <AmountInput
              label="Valor"
              value={form.amount_cents}
              onChange={(v) => setForm({ ...form, amount_cents: v })}
            />
            <SelectField
              label="Vence no"
              options={DAY_OPTIONS}
              value={String(form.due_day)}
              onChange={(e) => setForm({ ...form, due_day: Number(e.target.value) })}
            />
          </div>
          <div className={styles.grid2}>
            <SelectField
              label="Recorrência"
              options={Object.entries(RECURRENCE_LABEL).map(([v, l]) => ({ value: v, label: l }))}
              value={form.recurrence}
              onChange={(e) => {
                const recurrence = e.target.value as FixedRecurrence;
                setForm({
                  ...form,
                  recurrence,
                  installments_total:
                    recurrence === 'installments' ? (form.installments_total ?? 12) : null,
                });
              }}
            />
            <SelectField
              label="Forma de pagamento"
              options={PAYMENT_OPTIONS}
              value={form.payment_method ?? ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  payment_method: (e.target.value || null) as PaymentMethod | null,
                })
              }
            />
          </div>
          {form.recurrence === 'installments' ? (
            <div className={styles.grid2}>
              <TextField
                label="Total de parcelas"
                inputMode="numeric"
                value={form.installments_total ?? ''}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '').slice(0, 3);
                  setForm({
                    ...form,
                    installments_total: v ? Math.min(600, Math.max(1, Number(v))) : null,
                  });
                }}
              />
              <TextField
                label="1ª parcela em"
                type="month"
                value={form.starts_on.slice(0, 7)}
                onChange={(e) =>
                  e.target.value && setForm({ ...form, starts_on: `${e.target.value}-01` })
                }
              />
            </div>
          ) : null}
          {save.isError || remove.isError ? <Banner tone="negative">{errorText}</Banner> : null}
          <div className={styles.formActions}>
            {!isNew ? (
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
