import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { kindMatchesType } from '@contai/categorization';
import { formatBRL, PAYMENT_METHOD_LABELS, type PaymentMethod } from '@contai/shared';
import {
  AmountInput,
  Banner,
  Button,
  Card,
  Chip,
  ChipGroup,
  EmptyState,
  SelectField,
  TextField,
  useToast,
} from '../../design-system';
import { useOnline } from '../../lib/useOnline';
import { isCaptureAvailable, type NativeCapture } from '../../native/notificationCapture';
import { useCategories } from '../planning/api';
import { formatWhen, plural } from '../sync/model';
import {
  useCaptureEvents,
  useDiscardCapture,
  useNativeCaptures,
  useRegisterDevice,
  useSendCapture,
  useSupportedApps,
  type IngestResult,
} from './api';
import {
  appName,
  DISCARD_REASON,
  initialForm,
  suggestionFor,
  toReviewed,
  validateReview,
  type ReviewErrors,
  type ReviewForm,
} from './model';
import styles from './Capture.module.css';

const PAYMENT_OPTIONS = [
  { value: '', label: 'Não informar' },
  ...(Object.entries(PAYMENT_METHOD_LABELS) as [PaymentMethod, string][]).map(([value, label]) => ({
    value,
    label,
  })),
];

function resultMessage(r: IngestResult): string {
  if (r.status === 'created') return 'Lançamento criado a partir da notificação.';
  if (r.status === 'duplicate')
    return 'Esta notificação já tinha virado lançamento. Removida da fila.';
  if (r.reason === 'not_allowed') {
    return 'O servidor não tem autorização para este app neste aparelho. Ligue o app em Captura de notificações.';
  }
  return 'O servidor recusou os dados. Confira o valor e tente de novo.';
}

function CaptureItem({
  capture,
  deviceId,
  appLabel,
}: {
  capture: NativeCapture;
  deviceId: string | null;
  appLabel: string;
}) {
  const toast = useToast();
  const online = useOnline();
  const suggestion = useMemo(() => suggestionFor(capture), [capture]);
  const [form, setForm] = useState<ReviewForm>(() => initialForm(suggestion));
  const [errors, setErrors] = useState<ReviewErrors>({});
  const [reviewAnyway, setReviewAnyway] = useState(false);
  const categories = useCategories();
  const send = useSendCapture(deviceId);
  const discard = useDiscardCapture();
  const set = (patch: Partial<ReviewForm>) => setForm((f) => ({ ...f, ...patch }));

  const usable = (categories.data ?? []).filter(
    (c) => form.type && kindMatchesType(c.kind, form.type),
  );
  const categoryOptions = [
    { value: '', label: 'Deixar para revisar depois' },
    ...usable.map((c) => ({ value: c.id, label: c.name })),
  ];

  function submit() {
    const e = validateReview(form);
    setErrors(e);
    if (Object.keys(e).length) return;
    send.mutate(toReviewed(capture, suggestion, form), {
      onSuccess: (r) => toast({ message: resultMessage(r) }),
      onError: () =>
        toast({ message: 'Não foi possível enviar. A captura continua guardada no aparelho.' }),
    });
  }

  const header = (
    <>
      <p className="tabular" style={{ margin: 0, fontWeight: 620 }}>
        {appLabel} · {formatWhen(new Date(capture.postedAt))}
      </p>
      <blockquote className={styles.quote} aria-label="Texto da notificação">
        {[capture.title, capture.text].filter(Boolean).join('\n')}
      </blockquote>
    </>
  );

  const discardButton = (
    <Button
      variant="ghost"
      loading={discard.isPending}
      onClick={() =>
        discard.mutate([capture.id], {
          onSuccess: () => toast({ message: 'Captura descartada. Nada foi enviado.' }),
        })
      }
    >
      Descartar
    </Button>
  );

  if (suggestion.discard && !reviewAnyway) {
    return (
      <li className={styles.capture}>
        {header}
        <p className={styles.muted}>{DISCARD_REASON[suggestion.discard]}</p>
        <div className={styles.actions}>
          {discardButton}
          <Button variant="secondary" onClick={() => setReviewAnyway(true)}>
            Revisar mesmo assim
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li className={styles.capture}>
      {header}
      <ChipGroup label="Tipo">
        <Chip
          selected={form.type === 'expense'}
          onToggle={() => set({ type: 'expense', categoryId: '' })}
        >
          Gasto
        </Chip>
        <Chip
          selected={form.type === 'income'}
          onToggle={() => set({ type: 'income', categoryId: '' })}
        >
          Entrada
        </Chip>
      </ChipGroup>
      {errors.type ? <p className={styles.error}>{errors.type}</p> : null}
      <div className={styles.grid}>
        <AmountInput
          label="Valor"
          value={form.amountCents}
          onChange={(amountCents) => set({ amountCents })}
          error={errors.amount ?? null}
          hint={
            suggestion.amountCents === null
              ? 'Digite o valor que aparece na notificação.'
              : undefined
          }
        />
        <TextField
          label="Estabelecimento (opcional)"
          value={form.merchant}
          maxLength={120}
          onChange={(e) => set({ merchant: e.target.value })}
          hint="Como aparece na notificação. O ContAI não adivinha."
        />
      </div>
      {suggestion.amountOptions.length > 1 ? (
        <div className={styles.section}>
          <p className={styles.muted}>Valores encontrados no texto — escolha o do lançamento:</p>
          <ChipGroup label="Valores encontrados">
            {suggestion.amountOptions.map((v) => (
              <Chip
                key={v}
                selected={form.amountCents === v}
                onToggle={() => set({ amountCents: v })}
              >
                {formatBRL(v)}
              </Chip>
            ))}
          </ChipGroup>
        </div>
      ) : null}
      <div className={styles.grid}>
        <SelectField
          label="Forma de pagamento"
          options={PAYMENT_OPTIONS}
          value={form.paymentMethod}
          onChange={(e) => set({ paymentMethod: e.target.value as PaymentMethod | '' })}
        />
        <SelectField
          label="Categoria"
          options={categoryOptions}
          value={form.categoryId}
          disabled={!form.type}
          onChange={(e) => set({ categoryId: e.target.value })}
        />
      </div>
      <p className={styles.muted}>
        Data e hora: as da notificação. Sem categoria, o lançamento entra em “Para revisar”.
      </p>
      <div className={styles.actions}>
        <Button loading={send.isPending} disabled={!online || !deviceId} onClick={submit}>
          Criar lançamento
        </Button>
        {discardButton}
      </div>
      {!online ? (
        <p className={styles.muted}>Sem conexão: a captura fica guardada até você poder enviar.</p>
      ) : null}
    </li>
  );
}

function NativeReview() {
  useCaptureEvents();
  const captures = useNativeCaptures();
  const { deviceId } = useRegisterDevice();
  const catalog = useSupportedApps().data;
  const list = captures.data ?? [];

  if (captures.isPending) return <p className={styles.muted}>Lendo a fila do aparelho…</p>;
  if (captures.error) {
    return <Banner tone="negative">Não foi possível ler as capturas guardadas no aparelho.</Banner>;
  }
  if (list.length === 0) {
    return (
      <EmptyState title="Nenhuma captura para revisar">
        Quando um app autorizado mostrar uma notificação de compra, Pix ou pagamento, ela aparece
        aqui.
      </EmptyState>
    );
  }
  return (
    <>
      <p className={styles.muted}>
        {plural(list.length, 'captura', 'capturas')} guardada{list.length === 1 ? '' : 's'} só neste
        aparelho. O texto não sai daqui; só o que você confirmar vira lançamento. Capturas não
        revisadas são apagadas em 72 horas.
      </p>
      <ul className={styles.list}>
        {list.map((c) => (
          <CaptureItem
            key={c.id}
            capture={c}
            deviceId={deviceId}
            appLabel={appName(c.packageName, catalog)}
          />
        ))}
      </ul>
    </>
  );
}

export function CaptureReviewPage() {
  return (
    <div className={styles.page}>
      <h1 className={styles.header}>Capturas para revisar</h1>
      {isCaptureAvailable() ? (
        <NativeReview />
      ) : (
        <Card className={styles.section}>
          <Banner tone="warning">
            Integração pendente. As capturas de notificações só existem no app Android do ContAI.
            Neste navegador nada é capturado nem simulado.
          </Banner>
          <p className={styles.muted}>
            Veja os apps previstos em <Link to="/captura">Captura de notificações</Link> ou lance
            pelo <Link to="/importar">extrato</Link>.
          </p>
        </Card>
      )}
    </div>
  );
}
