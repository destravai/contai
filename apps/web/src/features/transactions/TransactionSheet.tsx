import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Lock, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { encryptText, TooLongError } from '@contai/crypto';
import { categorize, kindMatchesType, normalizeMerchant } from '@contai/categorization';
import {
  formatBRL,
  formatDateBR,
  isValidLocalDate,
  monthOf,
  PAYMENT_METHOD_LABELS,
  today,
  type PaymentMethod,
  type TransactionType,
} from '@contai/shared';
import {
  AmountInput,
  Banner,
  Button,
  Chip,
  ChipGroup,
  SelectField,
  Sheet,
  TextField,
  useToast,
} from '../../design-system';
import type { TransactionRow } from '../../lib/db-types';
import { CategoryIcon } from '../planning/CategoryIcon';
import {
  useCategories,
  useFixedExpenses,
  useIncomeSources,
  useMonthData,
  useInstitutions,
  usePeople,
} from '../planning/api';
import { useCategorizer, useSaveTransaction, useSetDeleted } from './api';
import { readNote, useNotesKey } from '../household/api';
import { QUEUED_MESSAGE } from '../../sync/SyncProvider';
import { sortForPicking } from './model';
import styles from './Transactions.module.css';

const TYPES: { id: TransactionType; label: string }[] = [
  { id: 'expense', label: 'Despesa' },
  { id: 'income', label: 'Receita' },
  { id: 'transfer', label: 'Transferência' },
];

const PAYMENT_OPTIONS = [
  { value: '', label: 'Não informado' },
  ...(Object.entries(PAYMENT_METHOD_LABELS) as [PaymentMethod, string][]).map(([value, label]) => ({
    value,
    label,
  })),
];

function newClientId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
}

export function TransactionSheet({
  open,
  onClose,
  transaction,
  initialType = 'expense',
}: {
  open: boolean;
  onClose: () => void;
  /** Presente = edição. */
  transaction?: TransactionRow | null;
  initialType?: TransactionType;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={transaction ? 'Editar lançamento' : 'Novo lançamento'}
    >
      {open ? (
        <TransactionForm
          key={transaction?.id ?? 'new'}
          transaction={transaction ?? null}
          initialType={initialType}
          onDone={onClose}
        />
      ) : null}
    </Sheet>
  );
}

function TransactionForm({
  transaction,
  initialType,
  onDone,
}: {
  transaction: TransactionRow | null;
  initialType: TransactionType;
  onDone: () => void;
}) {
  const toast = useToast();
  const categories = useCategories();
  const people = usePeople();
  const institutions = useInstitutions();
  const categorizer = useCategorizer();
  const save = useSaveTransaction();
  const setDeleted = useSetDeleted();

  const [clientId] = useState(newClientId);
  const [type, setType] = useState<TransactionType>(transaction?.type ?? initialType);
  const [amount, setAmount] = useState(transaction?.amount_cents ?? 0);
  const [merchant, setMerchant] = useState(
    transaction?.merchant_raw ?? transaction?.description ?? '',
  );
  const [date, setDate] = useState(transaction?.occurred_on ?? today());
  const [categoryId, setCategoryId] = useState<string | null>(transaction?.category_id ?? null);
  const [categoryTouched, setCategoryTouched] = useState(Boolean(transaction?.category_id));
  const [payment, setPayment] = useState<PaymentMethod | ''>(transaction?.payment_method ?? '');
  const [personId, setPersonId] = useState(transaction?.person_id ?? '');
  const [institutionId, setInstitutionId] = useState(transaction?.institution_id ?? '');
  const [plannedId, setPlannedId] = useState(transaction?.planned_item_id ?? '');
  const [notes, setNotes] = useState(transaction?.notes ?? '');
  const [submitted, setSubmitted] = useState(false);
  const notesKey = useNotesKey();
  const unlockedKey = notesKey.status === 'unlocked' ? notesKey.key : null;
  // Observações cifradas: com a chave, decifra para editar; sem ela, o campo fica trancado e a
  // observação existente é mantida como está.
  const notesProtected = notesKey.status !== 'off';
  const notesLocked = notesProtected && !unlockedKey;
  const [baseNotes, setBaseNotes] = useState<string | null>(transaction?.notes ?? null);
  const [notesError, setNotesError] = useState<string | null>(null);
  const encryptedNote = transaction?.notes_enc ?? null;
  useEffect(() => {
    if (!unlockedKey || !encryptedNote) return;
    let alive = true;
    void readNote(unlockedKey, encryptedNote).then((text) => {
      if (!alive || text === null) return;
      setNotes(text);
      setBaseNotes(text);
    });
    return () => {
      alive = false;
    };
  }, [unlockedKey, encryptedNote]);

  const usable = useMemo(
    () => sortForPicking((categories.data ?? []).filter((c) => kindMatchesType(c.kind, type))),
    [categories.data, type],
  );

  // Sugestão de categoria enquanto digita (regras, histórico e padrões; sem IA).
  const suggestion = useMemo(() => {
    if (!categorizer.ctx || type === 'transfer') return null;
    const r = categorize(
      { type, merchantNormalized: normalizeMerchant(merchant), description: merchant },
      categorizer.ctx,
    );
    return r.categoryId && r.confidence >= 0.5 ? r : null;
  }, [categorizer.ctx, merchant, type]);

  useEffect(() => {
    if (!categoryTouched) setCategoryId(suggestion?.categoryId ?? null);
  }, [suggestion, categoryTouched]);

  // Ao trocar o tipo, a categoria anterior pode não servir mais.
  useEffect(() => {
    if (categoryId && !usable.some((c) => c.id === categoryId)) {
      setCategoryId(null);
      setCategoryTouched(false);
    }
  }, [usable, categoryId]);

  const validDate = isValidLocalDate(date);
  const month = validDate ? monthOf(date) : monthOf(today());
  const monthData = useMonthData(month);
  const incomes = useIncomeSources();
  const fixed = useFixedExpenses();
  const plannedOptions = useMemo(() => {
    if (type === 'transfer') return [];
    const names = new Map<string, string>([
      ...(incomes.data ?? []).map((i) => [i.id, i.name] as [string, string]),
      ...(fixed.data ?? []).map((f) => [f.id, f.name] as [string, string]),
    ]);
    return (monthData.data?.planned ?? [])
      .filter((p) =>
        type === 'income' ? p.source_type === 'income' : p.source_type === 'fixed_expense',
      )
      .filter((p) => p.status === 'pending' || p.id === transaction?.planned_item_id)
      .map((p) => ({
        value: p.id,
        label: `${names.get(p.income_source_id ?? p.fixed_expense_id ?? '') ?? 'Item previsto'} · ${formatBRL(p.amount_cents)} · ${formatDateBR(p.due_date)}`,
      }));
  }, [type, monthData.data, incomes.data, fixed.data, transaction?.planned_item_id]);

  useEffect(() => {
    if (plannedId && !plannedOptions.some((o) => o.value === plannedId)) setPlannedId('');
  }, [plannedOptions, plannedId]);

  const amountError = submitted && amount <= 0 ? 'Informe o valor.' : null;
  const dateError = submitted && !validDate ? 'Data inválida.' : null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (amount <= 0 || !validDate) return;
    setNotesError(null);
    let notesEnc: string | null | undefined;
    if (notesProtected) {
      const text = notes.trim().slice(0, 500);
      if (!unlockedKey || text === (baseNotes ?? '').trim()) {
        notesEnc = encryptedNote;
      } else {
        try {
          notesEnc = text ? await encryptText(unlockedKey, text) : null;
        } catch (err) {
          setNotesError(
            err instanceof TooLongError
              ? 'Observação longa demais para proteger. Encurte o texto.'
              : 'Não foi possível proteger a observação.',
          );
          return;
        }
      }
    }
    try {
      const result = await save.mutateAsync({
        base: transaction,
        id: transaction?.id,
        clientId,
        type,
        amountCents: amount,
        date,
        merchant,
        notes,
        ...(notesEnc !== undefined ? { notesEnc } : {}),
        categoryId: type === 'transfer' ? null : categoryId,
        paymentMethod: payment || null,
        personId: personId || null,
        institutionId: institutionId || null,
        plannedItemId: plannedId || null,
        confirm:
          Boolean(transaction) &&
          transaction!.confirmation_status === 'pending_review' &&
          !transaction!.possible_duplicate_of &&
          (type === 'transfer' || Boolean(categoryId)),
      });
      const saved = result.row;
      if (result.queued) {
        toast({ message: QUEUED_MESSAGE });
      } else if (saved?.possible_duplicate_of) {
        toast({ message: 'Salvo. Parece repetido com outro lançamento — confira em Revisão.' });
      } else if (saved?.confirmation_status === 'pending_review') {
        toast({ message: 'Salvo sem categoria. Ele aparece em Revisão.' });
      } else {
        toast({ message: transaction ? 'Lançamento atualizado.' : 'Lançamento salvo.' });
      }
      onDone();
    } catch {
      // mensagem exibida abaixo
    }
  }

  async function onDelete() {
    if (!transaction) return;
    const summary = {
      title: transaction.merchant_normalized ?? transaction.merchant_raw ?? 'Lançamento',
      detail: `Exclusão · ${formatDateBR(transaction.occurred_on)}`,
      amountCents: transaction.amount_cents,
    };
    const r = await setDeleted.mutateAsync({ id: transaction.id, deleted: true, summary });
    onDone();
    toast({
      message: r.queued ? `Excluído neste aparelho. ${QUEUED_MESSAGE}` : 'Lançamento excluído.',
      action: {
        label: 'Desfazer',
        onClick: () => setDeleted.mutate({ id: transaction.id, deleted: false, summary }),
      },
    });
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      <div className={styles.segmented} role="radiogroup" aria-label="Tipo">
        {TYPES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={type === t.id}
            className={styles.segment}
            onClick={() => setType(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <AmountInput
        label="Valor"
        value={amount}
        onChange={setAmount}
        autoFocus={!transaction}
        error={amountError}
      />

      <TextField
        label={
          type === 'income' ? 'De onde veio' : type === 'transfer' ? 'Descrição' : 'Onde / o quê'
        }
        placeholder={type === 'income' ? 'Ex.: Salário, Pix da Maria' : 'Ex.: Padaria São João'}
        value={merchant}
        maxLength={120}
        onChange={(e) => setMerchant(e.target.value)}
      />

      {type !== 'transfer' ? (
        <div className={styles.fieldBlock}>
          <span className={styles.fieldLabel}>Categoria</span>
          {suggestion && !categoryTouched ? (
            <p className={styles.suggestion}>
              <Sparkles size={14} aria-hidden="true" /> {suggestion.reason}
            </p>
          ) : null}
          <ChipGroup label="Categoria">
            {usable.map((c) => (
              <Chip
                key={c.id}
                selected={categoryId === c.id}
                icon={<CategoryIcon icon={c.icon} color={c.color} size={14} />}
                onToggle={() => {
                  setCategoryTouched(true);
                  setCategoryId(categoryId === c.id ? null : c.id);
                }}
              >
                {c.name}
              </Chip>
            ))}
          </ChipGroup>
          {!categoryId ? (
            <span className={styles.hint}>
              Sem categoria, o lançamento fica em Revisão e não entra nos totais.
            </span>
          ) : null}
        </div>
      ) : (
        <Banner tone="info">
          Transferências entre suas contas não contam como receita nem despesa.
        </Banner>
      )}

      <div className={styles.grid2}>
        <TextField
          label="Data"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          error={dateError}
        />
        <SelectField
          label="Forma de pagamento"
          value={payment}
          options={PAYMENT_OPTIONS}
          onChange={(e) => setPayment(e.target.value as PaymentMethod | '')}
        />
      </div>

      <div className={styles.grid2}>
        <SelectField
          label="Banco ou instituição"
          value={institutionId}
          options={[
            { value: '', label: 'Não informar' },
            ...(institutions.data ?? []).map((i) => ({ value: i.id, label: i.name })),
          ]}
          onChange={(e) => setInstitutionId(e.target.value)}
        />
        {(people.data?.length ?? 0) > 1 ? (
          <SelectField
            label="Pessoa"
            value={personId}
            options={[
              { value: '', label: 'Família / não informado' },
              ...(people.data ?? []).map((p) => ({ value: p.id, label: p.name })),
            ]}
            onChange={(e) => setPersonId(e.target.value)}
          />
        ) : null}
      </div>

      {plannedOptions.length > 0 ? (
        <SelectField
          label={type === 'income' ? 'É uma receita prevista?' : 'É uma conta fixa prevista?'}
          hint="Vincular marca a conta como paga (ou a receita como recebida) sem contar duas vezes."
          value={plannedId}
          options={[{ value: '', label: 'Não' }, ...plannedOptions]}
          onChange={(e) => setPlannedId(e.target.value)}
        />
      ) : null}

      {notesLocked ? (
        <p className={styles.lockedNote}>
          <Lock size={14} aria-hidden="true" />
          <span>
            {encryptedNote ? 'Há uma observação protegida. ' : 'Observações protegidas. '}
            <Link to="/domicilio">Desbloqueie neste aparelho</Link> para ver ou escrever.
          </span>
        </p>
      ) : (
        <TextField
          label="Observação (opcional)"
          hint={
            notesProtected ? 'Protegida: cifrada neste aparelho antes de ser enviada.' : undefined
          }
          error={notesError}
          value={notes}
          maxLength={500}
          onChange={(e) => setNotes(e.target.value)}
        />
      )}

      {save.isError ? (
        <Banner tone="negative">
          Não foi possível salvar. Verifique sua conexão e tente de novo.
        </Banner>
      ) : null}

      <div className={styles.formActions}>
        {transaction ? (
          <Button type="button" variant="danger" onClick={onDelete} loading={setDeleted.isPending}>
            Excluir
          </Button>
        ) : null}
        <Button type="submit" loading={save.isPending}>
          Salvar
        </Button>
      </div>
    </form>
  );
}
