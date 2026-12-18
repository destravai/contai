import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CheckCircle2, Copy, Sparkles } from 'lucide-react';
import { categorize, kindMatchesType } from '@contai/categorization';
import { formatBRL, formatDateBR } from '@contai/shared';
import { Banner, Button, Card, Chip, ChipGroup, EmptyState, useToast } from '../../design-system';
import type { CategoryRow, TransactionRow } from '../../lib/db-types';
import { CategoryIcon } from '../planning/CategoryIcon';
import { useCategories } from '../planning/api';
import {
  useApplySimilar,
  useCategorizer,
  useConfirmTransaction,
  useIgnoreTransaction,
  usePendingReview,
  useResolveDuplicate,
  useTransactionsByIds,
} from './api';
import { reviewSentence, sortForPicking, transactionTitle } from './model';
import { TransactionItem } from './TransactionsPage';
import { TransactionSheet } from './TransactionSheet';
import styles from './Transactions.module.css';
import { QUEUED_MESSAGE, usePendingFor } from '../../sync/SyncProvider';

/** Fila de revisão: duplicidades primeiro, depois categorização. Nada entra nos totais sem passar por aqui. */
export function ReviewPage() {
  const pending = usePendingReview();
  const categories = useCategories();
  const [editing, setEditing] = useState<TransactionRow | null>(null);
  const [followUp, setFollowUp] = useState<FollowUp | null>(null);

  const rows = pending.data ?? [];
  const duplicates = rows.filter((r) => r.possible_duplicate_of);
  const toCategorize = rows.filter((r) => !r.possible_duplicate_of);
  const originals = useTransactionsByIds(duplicates.map((d) => d.possible_duplicate_of!));
  const originalById = useMemo(
    () => new Map((originals.data ?? []).map((o) => [o.id, o])),
    [originals.data],
  );
  const catById = useMemo(
    () => new Map((categories.data ?? []).map((c) => [c.id, c])),
    [categories.data],
  );

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <h1>Revisão</h1>
        <Link to="/lancamentos" className={styles.suggestion}>
          Ver lançamentos
        </Link>
      </div>

      {pending.error ? <Banner tone="negative">Não foi possível carregar a revisão.</Banner> : null}
      {pending.isLoading ? <p aria-busy="true">Carregando…</p> : null}

      {!pending.isLoading && rows.length === 0 ? (
        <Card>
          <EmptyState icon={<CheckCircle2 size={32} />} title="Tudo revisado">
            Quando um lançamento importado precisar da sua confirmação, ele aparece aqui.
          </EmptyState>
        </Card>
      ) : null}

      {followUp ? (
        <SimilarCard
          followUp={followUp}
          categoryName={categories.data?.find((c) => c.id === followUp.categoryId)?.name ?? ''}
          onDone={() => setFollowUp(null)}
        />
      ) : null}

      {rows.length > 0 ? (
        <p style={{ margin: 0, color: 'var(--c-text-2)' }}>
          Lançamentos aguardando revisão não entram nos totais até você confirmar.
        </p>
      ) : null}

      {duplicates.map((d) => (
        <DuplicateCard
          key={d.id}
          t={d}
          original={originalById.get(d.possible_duplicate_of!)}
          catById={catById}
        />
      ))}

      {toCategorize.map((t) => (
        <ReviewCard
          key={t.id}
          t={t}
          categories={categories.data ?? []}
          onEdit={() => setEditing(t)}
          onSimilar={setFollowUp}
        />
      ))}

      <TransactionSheet
        open={Boolean(editing)}
        transaction={editing}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

function DuplicateCard({
  t,
  original,
  catById,
}: {
  t: TransactionRow;
  original: TransactionRow | undefined;
  catById: Map<string, CategoryRow>;
}) {
  const resolve = useResolveDuplicate();
  const toast = useToast();
  return (
    <Card>
      <div className={styles.reviewCard}>
        <p className={styles.sentence}>
          <Copy size={16} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />
          Estes dois lançamentos parecem ser <strong>o mesmo</strong>. Mesmo valor, data próxima e
          estabelecimento parecido.
        </p>
        <div className={styles.pair}>
          <div className={styles.pairItem}>
            <span className={styles.pairLabel}>Novo</span>
            <TransactionItem
              t={t}
              category={t.category_id ? catById.get(t.category_id) : undefined}
            />
          </div>
          <div className={styles.pairItem}>
            <span className={styles.pairLabel}>Já registrado</span>
            {original ? (
              <TransactionItem
                t={original}
                category={original.category_id ? catById.get(original.category_id) : undefined}
              />
            ) : (
              <p aria-busy="true">Carregando…</p>
            )}
          </div>
        </div>
        {resolve.isError ? (
          <Banner tone="negative">Não foi possível salvar a decisão.</Banner>
        ) : null}
        <div className={styles.actions}>
          <Button
            loading={resolve.isPending && resolve.variables?.same === true}
            onClick={async () => {
              await resolve.mutateAsync({ id: t.id, same: true });
              toast({ message: 'Mantive um só lançamento, com os dados dos dois.' });
            }}
          >
            São o mesmo
          </Button>
          <Button
            variant="secondary"
            loading={resolve.isPending && resolve.variables?.same === false}
            onClick={async () => {
              await resolve.mutateAsync({ id: t.id, same: false });
              toast({
                message: 'Certo, são lançamentos diferentes. Não pergunto de novo sobre este par.',
              });
            }}
          >
            São diferentes
          </Button>
        </div>
      </div>
    </Card>
  );
}

function ReviewCard({
  t,
  categories,
  onEdit,
  onSimilar,
}: {
  t: TransactionRow;
  categories: CategoryRow[];
  onEdit: () => void;
  onSimilar: (f: FollowUp) => void;
}) {
  const toast = useToast();
  const categorizer = useCategorizer();
  const confirm = useConfirmTransaction();
  const ignore = useIgnoreTransaction();
  const [categoryId, setCategoryId] = useState<string | null>(t.category_id);
  const [learn, setLearn] = useState(Boolean(t.merchant_normalized));
  const queued = usePendingFor('tx', t.id);

  const usable = sortForPicking(categories.filter((c) => kindMatchesType(c.kind, t.type)));
  const suggested = t.category_id ? categories.find((c) => c.id === t.category_id) : undefined;
  // Explicação da sugestão recalculada com as mesmas regras (não é armazenada).
  const reason = useMemo(() => {
    if (!categorizer.ctx || !t.category_id) return null;
    const r = categorize(
      { type: t.type, merchantNormalized: t.merchant_normalized, description: t.description },
      categorizer.ctx,
    );
    return r.categoryId === t.category_id ? r.reason : null;
  }, [categorizer.ctx, t]);

  const amountText = t.amount_cents === null ? null : formatBRL(t.amount_cents);
  const name = t.merchant_normalized ?? transactionTitle(t);

  async function onConfirm() {
    const category = categories.find((c) => c.id === categoryId);
    const result = await confirm.mutateAsync({
      id: t.id,
      categoryId,
      learn,
      summary: {
        title: name,
        detail: `Confirmação${category ? ` como ${category.name}` : ''} · ${formatDateBR(t.occurred_on)}`,
        amountCents:
          t.amount_cents === null ? null : t.type === 'expense' ? -t.amount_cents : t.amount_cents,
      },
    });
    if (!result) {
      toast({ message: QUEUED_MESSAGE });
    } else if (result.similar_pending > 0 && categoryId) {
      onSimilar({ txId: t.id, count: result.similar_pending, categoryId, name });
    } else {
      toast({ message: 'Lançamento confirmado.' });
    }
  }

  const canConfirm = t.amount_cents !== null && (t.type === 'transfer' || Boolean(categoryId));

  return (
    <Card>
      <div className={styles.reviewCard}>
        <p className={styles.sentence}>
          {reviewSentence(t, amountText, formatDateBR(t.occurred_on))}{' '}
          {t.type !== 'transfer' ? (
            suggested ? (
              <>
                Parece <strong>{suggested.name}</strong>.
              </>
            ) : (
              'Qual a categoria?'
            )
          ) : (
            'Movimentação entre contas não conta como gasto.'
          )}
        </p>
        {reason ? (
          <p className={styles.suggestion}>
            <Sparkles size={14} aria-hidden="true" /> {reason}
          </p>
        ) : null}

        {t.type !== 'transfer' ? (
          <ChipGroup label="Categoria">
            {usable.map((c) => (
              <Chip
                key={c.id}
                selected={categoryId === c.id}
                icon={<CategoryIcon icon={c.icon} color={c.color} size={14} />}
                onToggle={() => setCategoryId(categoryId === c.id ? null : c.id)}
              >
                {c.name}
              </Chip>
            ))}
          </ChipGroup>
        ) : null}

        {t.merchant_normalized && t.type !== 'transfer' ? (
          <label className={styles.checkbox}>
            <input type="checkbox" checked={learn} onChange={(e) => setLearn(e.target.checked)} />
            Lembrar: sempre classificar {t.merchant_normalized} assim
          </label>
        ) : null}

        {t.amount_cents === null ? (
          <Banner tone="warning">
            Este lançamento veio sem valor. Edite e informe o valor antes de confirmar.
          </Banner>
        ) : null}
        {confirm.isError ? (
          <Banner tone="negative">Não foi possível confirmar. Tente de novo.</Banner>
        ) : null}
        {queued ? (
          <Banner tone="info">
            {queued.status === 'failed'
              ? 'Uma alteração feita sem conexão não foi aceita. Veja na Central de sincronização.'
              : 'Alteração feita sem conexão: aguardando envio.'}{' '}
            <Link to="/sincronizacao">Ver pendências</Link>
          </Banner>
        ) : null}

        <div className={styles.actions}>
          <Button
            onClick={onConfirm}
            disabled={!canConfirm || Boolean(queued)}
            loading={confirm.isPending}
          >
            {t.type === 'transfer' ? 'Confirmar transferência' : 'Confirmar'}
          </Button>
          <Button variant="secondary" onClick={onEdit}>
            Editar
          </Button>
          <Button
            variant="ghost"
            loading={ignore.isPending}
            onClick={async () => {
              await ignore.mutateAsync({ id: t.id, ignored: true });
              toast({
                message: 'Lançamento ignorado (não conta nos totais).',
                action: {
                  label: 'Desfazer',
                  onClick: () => ignore.mutate({ id: t.id, ignored: false }),
                },
              });
            }}
          >
            Ignorar
          </Button>
        </div>
      </div>
    </Card>
  );
}

interface FollowUp {
  txId: string;
  count: number;
  categoryId: string;
  name: string;
}

function SimilarCard({
  followUp,
  categoryName,
  onDone,
}: {
  followUp: FollowUp;
  categoryName: string;
  onDone: () => void;
}) {
  const toast = useToast();
  const applySimilar = useApplySimilar();
  const { count, name } = followUp;
  return (
    <Card>
      <div className={styles.followUp}>
        <p style={{ margin: 0 }}>
          Confirmado. Há mais <strong>{count}</strong> {count === 1 ? 'lançamento' : 'lançamentos'}{' '}
          de {name} aguardando. Classificar {count === 1 ? 'ele' : 'todos'} como{' '}
          <strong>{categoryName}</strong>?
        </p>
        {applySimilar.isError ? <Banner tone="negative">Não foi possível aplicar.</Banner> : null}
        <div className={styles.actions}>
          <Button
            loading={applySimilar.isPending}
            onClick={async () => {
              const n = await applySimilar.mutateAsync(followUp.txId);
              toast({
                message: `${n} ${n === 1 ? 'lançamento confirmado' : 'lançamentos confirmados'}.`,
              });
              onDone();
            }}
          >
            Sim, aplicar
          </Button>
          <Button variant="secondary" onClick={onDone}>
            Agora não
          </Button>
        </div>
      </div>
    </Card>
  );
}
