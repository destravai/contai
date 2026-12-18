import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Inbox,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  addMonths,
  formatBRL,
  formatDayLabelBR,
  formatMonthBR,
  monthOf,
  PAYMENT_METHOD_LABELS,
  today,
  type PaymentMethod,
  type TransactionType,
} from '@contai/shared';
import {
  Banner,
  Button,
  buttonClass,
  Card,
  EmptyState,
  SelectField,
  Sheet,
} from '../../design-system';
import type {
  CategoryRow,
  InstitutionRow,
  PersonRow,
  TransactionRow,
  TransactionSourceRow,
} from '../../lib/db-types';
import { CategoryIcon } from '../planning/CategoryIcon';
import { useCategories, useInstitutions, usePeople } from '../planning/api';
import { usePendingCount, useTransactions, type TransactionFilters } from './api';
import { groupByDay, listTotals, transactionTitle } from './model';
import { TransactionSheet } from './TransactionSheet';
import { useSyncState } from '../../sync/SyncProvider';
import styles from './Transactions.module.css';

export const SOURCE_LABEL: Record<TransactionSourceRow, string> = {
  manual: 'Manual',
  import: 'Extrato',
  capture: 'Notificação',
  planned: 'Planejamento',
};

const TYPE_LABEL: Record<TransactionType, string> = {
  expense: 'Despesas',
  income: 'Receitas',
  transfer: 'Transferências',
};

const STATUS_LABEL = {
  pending_review: 'Aguardando revisão',
  confirmed: 'Confirmados',
  ignored: 'Ignorados',
};

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function useFilters() {
  const [params, setParams] = useSearchParams();
  const mesParam = params.get('mes') ?? '';
  const filters: TransactionFilters = {
    month: MONTH_RE.test(mesParam) ? mesParam : monthOf(today()),
    search: params.get('q') ?? '',
    type: (params.get('tipo') as TransactionType) ?? '',
    categoryId: params.get('cat') ?? '',
    paymentMethod: (params.get('pag') as PaymentMethod) ?? '',
    personId: params.get('pessoa') ?? '',
    institutionId: params.get('inst') ?? '',
    source: (params.get('origem') as TransactionSourceRow) ?? '',
    status: (params.get('sit') as TransactionFilters['status']) ?? '',
  };
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  return { filters, set };
}

export function TransactionsPage() {
  const { filters, set } = useFilters();
  const categories = useCategories();
  const people = usePeople();
  const institutions = useInstitutions();
  const pending = usePendingCount();
  const queued = useSyncState();
  const list = useTransactions(filters);
  const [editing, setEditing] = useState<TransactionRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState(filters.search ?? '');

  // Busca com pequena espera para não consultar a cada tecla.
  useEffect(() => {
    const id = setTimeout(() => {
      if ((filters.search ?? '') !== search) set({ q: search });
    }, 300);
    return () => clearTimeout(id);
  }, [search]);

  const catById = useMemo(
    () => new Map((categories.data ?? []).map((c) => [c.id, c])),
    [categories.data],
  );
  const personById = useMemo(
    () => new Map((people.data ?? []).map((p) => [p.id, p])),
    [people.data],
  );
  const groups = useMemo(() => groupByDay(list.data ?? []), [list.data]);
  const totals = useMemo(() => listTotals(list.data ?? []), [list.data]);
  const currentMonth = monthOf(today());

  const institutionName = new Map((institutions.data ?? []).map((i) => [i.id, i.name]));
  const queuedCreates = queued.entries.filter((e) => e.op.kind === 'tx.create').length;
  const activeFilters = activeFilterChips(filters, catById, personById, institutionName);

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <h1>Lançamentos</h1>
        <div className={styles.headerActions}>
          <Link to="/importar" className={buttonClass({ variant: 'secondary', size: 'small' })}>
            <FileUp size={16} aria-hidden="true" /> Importar
          </Link>
          <Button
            size="small"
            icon={<Plus size={16} />}
            onClick={() => setCreating(true)}
            className={styles.desktopOnly}
          >
            Novo
          </Button>
        </div>
      </div>

      {queuedCreates > 0 ? (
        <Banner tone="info">
          {queuedCreates === 1
            ? '1 lançamento feito sem conexão aguarda envio e ainda não aparece na lista.'
            : `${queuedCreates} lançamentos feitos sem conexão aguardam envio e ainda não aparecem na lista.`}{' '}
          <Link to="/sincronizacao">Ver</Link>
        </Banner>
      ) : null}

      {pending.data ? (
        <Link to="/revisao" className={styles.reviewLink}>
          <Inbox size={18} aria-hidden="true" />
          <span>
            <strong>{pending.data}</strong>{' '}
            {pending.data === 1 ? 'lançamento aguarda' : 'lançamentos aguardam'} sua revisão
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      ) : null}

      <div className={styles.monthNav}>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Mês anterior"
          onClick={() => set({ mes: addMonths(filters.month, -1) })}
        >
          <ChevronLeft size={20} />
        </button>
        <span className={styles.monthLabel}>{formatMonthBR(filters.month)}</span>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Próximo mês"
          disabled={filters.month >= addMonths(currentMonth, 1)}
          onClick={() => set({ mes: addMonths(filters.month, 1) })}
        >
          <ChevronRight size={20} />
        </button>
      </div>

      <div className={styles.searchRow}>
        <label className={styles.searchBox}>
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            placeholder="Buscar estabelecimento ou descrição"
            aria-label="Buscar lançamentos"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <button
          type="button"
          className={styles.filterButton}
          aria-label="Filtros"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(true)}
        >
          <SlidersHorizontal size={18} />
          {activeFilters.length ? (
            <span className={styles.badge}>{activeFilters.length}</span>
          ) : null}
        </button>
      </div>

      {activeFilters.length ? (
        <div className={styles.activeFilters}>
          {activeFilters.map((f) => (
            <button
              key={f.key}
              type="button"
              className={styles.activeChip}
              onClick={() => set({ [f.key]: '' })}
            >
              {f.label} <X size={14} aria-label="remover filtro" />
            </button>
          ))}
        </div>
      ) : null}

      <div className={styles.totals}>
        <div>
          <span>Entradas</span>
          <strong className={`tabular ${styles.positive}`}>{formatBRL(totals.incomeCents)}</strong>
        </div>
        <div>
          <span>Saídas</span>
          <strong className="tabular">{formatBRL(totals.expenseCents)}</strong>
        </div>
      </div>

      {list.error ? (
        <Banner tone="negative">Não foi possível carregar os lançamentos.</Banner>
      ) : null}
      {list.isLoading ? <p aria-busy="true">Carregando…</p> : null}

      {!list.isLoading && !list.error && groups.length === 0 ? (
        <Card>
          <EmptyState icon={<Inbox size={32} />} title="Nenhum lançamento aqui">
            {activeFilters.length || filters.search
              ? 'Nada encontrado com esses filtros.'
              : 'Registre um gasto com o botão +, ou importe o extrato do banco (CSV ou OFX).'}
          </EmptyState>
        </Card>
      ) : null}

      {groups.map((g) => (
        <section key={g.date} aria-label={formatDayLabelBR(g.date)}>
          <div className={styles.dayHeader}>
            <span>{formatDayLabelBR(g.date)}</span>
            {g.netCents !== 0 ? (
              <span className="tabular">
                {formatBRL(g.netCents, { signDisplay: 'exceptZero' })}
              </span>
            ) : null}
          </div>
          <Card>
            <ul className={styles.txList}>
              {g.items.map((t) => (
                <li key={t.id}>
                  <TransactionItem
                    t={t}
                    category={t.category_id ? catById.get(t.category_id) : undefined}
                    person={t.person_id ? personById.get(t.person_id) : undefined}
                    onClick={() => setEditing(t)}
                  />
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ))}

      <button
        type="button"
        className={styles.fab}
        aria-label="Novo lançamento"
        onClick={() => setCreating(true)}
      >
        <Plus size={26} />
      </button>

      <TransactionSheet open={creating} onClose={() => setCreating(false)} />
      <TransactionSheet
        open={Boolean(editing)}
        transaction={editing}
        onClose={() => setEditing(null)}
      />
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

export function TransactionItem({
  t,
  category,
  person,
  onClick,
}: {
  t: TransactionRow;
  category?: CategoryRow;
  person?: PersonRow;
  onClick?: () => void;
}) {
  const meta = [
    t.type === 'transfer' ? 'Transferência' : (category?.name ?? 'Sem categoria'),
    t.payment_method ? PAYMENT_METHOD_LABELS[t.payment_method] : null,
    person?.name,
    t.source !== 'manual' ? SOURCE_LABEL[t.source] : null,
  ].filter(Boolean);
  const amount =
    t.amount_cents === null
      ? 'Sem valor'
      : t.type === 'income'
        ? `+${formatBRL(t.amount_cents)}`
        : t.type === 'expense'
          ? `−${formatBRL(t.amount_cents)}`
          : formatBRL(t.amount_cents);
  return (
    <button type="button" className={styles.txItem} onClick={onClick} disabled={!onClick}>
      {t.type === 'transfer' ? (
        <span className={styles.transferIcon} aria-hidden="true">
          <ArrowLeftRight size={16} />
        </span>
      ) : category ? (
        <CategoryIcon icon={category.icon} color={category.color} />
      ) : (
        <span className={styles.transferIcon} aria-hidden="true">
          ?
        </span>
      )}
      <span className={styles.txMain}>
        <span className={styles.txTitle}>{transactionTitle(t)}</span>
        <small>{meta.join(' · ')}</small>
        {t.possible_duplicate_of ? (
          <span className={`${styles.tag} ${styles.tagWarning}`}>Possível duplicidade</span>
        ) : t.confirmation_status === 'pending_review' ? (
          <span className={styles.tag}>Aguardando revisão</span>
        ) : t.confirmation_status === 'ignored' ? (
          <span className={styles.tag}>Ignorado</span>
        ) : null}
      </span>
      <span
        className={`tabular ${styles.txAmount} ${t.type === 'income' ? styles.positive : ''} ${
          t.confirmation_status !== 'confirmed' ? styles.muted : ''
        }`}
      >
        {amount}
      </span>
    </button>
  );
}

function activeFilterChips(
  f: TransactionFilters,
  catById: Map<string, CategoryRow>,
  personById: Map<string, PersonRow>,
  institutionName: Map<string, string>,
): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  if (f.type) out.push({ key: 'tipo', label: TYPE_LABEL[f.type] });
  if (f.categoryId)
    out.push({
      key: 'cat',
      label:
        f.categoryId === 'none'
          ? 'Sem categoria'
          : (catById.get(f.categoryId)?.name ?? 'Categoria'),
    });
  if (f.paymentMethod) out.push({ key: 'pag', label: PAYMENT_METHOD_LABELS[f.paymentMethod] });
  if (f.personId) out.push({ key: 'pessoa', label: personById.get(f.personId)?.name ?? 'Pessoa' });
  if (f.institutionId)
    out.push({ key: 'inst', label: institutionName.get(f.institutionId) ?? 'Instituição' });
  if (f.source) out.push({ key: 'origem', label: SOURCE_LABEL[f.source] });
  if (f.status) out.push({ key: 'sit', label: STATUS_LABEL[f.status] });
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
  filters: TransactionFilters;
  set: (patch: Record<string, string>) => void;
  categories: CategoryRow[];
  people: PersonRow[];
  institutions: InstitutionRow[];
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Filtros">
      <div className={styles.form}>
        <SelectField
          label="Tipo"
          value={filters.type ?? ''}
          onChange={(e) => set({ tipo: e.target.value })}
          options={[
            { value: '', label: 'Todos' },
            ...Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label })),
          ]}
        />
        <SelectField
          label="Categoria"
          value={filters.categoryId ?? ''}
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
            label="Pessoa"
            value={filters.personId ?? ''}
            onChange={(e) => set({ pessoa: e.target.value })}
            options={[
              { value: '', label: 'Todas' },
              ...people.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        ) : null}
        <SelectField
          label="Banco ou instituição"
          value={filters.institutionId ?? ''}
          onChange={(e) => set({ inst: e.target.value })}
          options={[
            { value: '', label: 'Todas' },
            ...institutions.map((i) => ({ value: i.id, label: i.name })),
          ]}
        />
        <SelectField
          label="Origem"
          value={filters.source ?? ''}
          onChange={(e) => set({ origem: e.target.value })}
          options={[
            { value: '', label: 'Todas' },
            ...Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label })),
          ]}
        />
        <SelectField
          label="Situação"
          value={filters.status ?? ''}
          onChange={(e) => set({ sit: e.target.value })}
          options={[
            { value: '', label: 'Todas' },
            ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label })),
          ]}
        />
        <div className={styles.formActions}>
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              set({ tipo: '', cat: '', pag: '', pessoa: '', inst: '', origem: '', sit: '' })
            }
          >
            Limpar
          </Button>
          <Button type="button" onClick={onClose}>
            Ver resultados
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
