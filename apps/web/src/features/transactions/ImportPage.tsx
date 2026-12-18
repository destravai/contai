import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { FileUp, ShieldCheck } from 'lucide-react';
import {
  decodeStatement,
  parseStatement,
  type CsvMapping,
  type ParsedCsv,
  type ParsedStatement,
} from '@contai/statement-import';
import { formatBRL, formatDateBR, PAYMENT_METHOD_LABELS, type PaymentMethod } from '@contai/shared';
import { Banner, Button, buttonClass, Card, SelectField, useToast } from '../../design-system';
import { usePeople, useCategories, useInstitutions } from '../planning/api';
import {
  useCategorizer,
  useImportBatches,
  useImportTransactions,
  useUndoImport,
  type ImportResult,
} from './api';
import { buildImportRows, summarizeImport, toPayload, type ImportPreviewRow } from './model';
import styles from './Transactions.module.css';

const MAX_BYTES = 5 * 1024 * 1024;
const PREVIEW_LIMIT = 100;

const PAYMENT_OPTIONS = [
  { value: '', label: 'Não informado' },
  ...(Object.entries(PAYMENT_METHOD_LABELS) as [PaymentMethod, string][]).map(([value, label]) => ({
    value,
    label,
  })),
];

interface LoadedFile {
  text: string;
  name: string;
}

export function ImportPage() {
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<CsvMapping | undefined>(undefined);
  const [invert, setInvert] = useState<boolean | undefined>(undefined);
  const [payment, setPayment] = useState<PaymentMethod | ''>('');
  const [personId, setPersonId] = useState('');
  const [institutionId, setInstitutionId] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);

  const people = usePeople();
  const institutions = useInstitutions();
  const categorizer = useCategorizer();
  const importTx = useImportTransactions();

  const parsed = useMemo<ParsedStatement | ParsedCsv | null>(() => {
    if (!file) return null;
    return parseStatement(file.text, { mapping, invertSigns: invert });
  }, [file, mapping, invert]);
  const csv = parsed && parsed.format === 'csv' ? (parsed as ParsedCsv) : null;

  const [preview, setPreview] = useState<ImportPreviewRow[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    if (!parsed || !categorizer.ctx || (csv && csv.needsMapping)) return;
    buildImportRows(parsed.rows, categorizer.ctx, categorizer.policy, {
      // CSV não identifica a conta; o OFX traz os últimos dígitos.
      accountKey: parsed.accountHint ?? '',
      paymentMethod: payment || null,
      personId: personId || null,
      institutionId: institutionId || null,
    }).then((rows) => {
      if (!cancelled) setPreview(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [parsed, csv, categorizer.ctx, categorizer.policy, payment, personId, institutionId]);

  const summary = preview ? summarizeImport(preview) : null;

  async function onPick(f: File | undefined) {
    setFileError(null);
    setResult(null);
    setMapping(undefined);
    setInvert(undefined);
    if (!f) return;
    if (f.size > MAX_BYTES) {
      setFileError('Arquivo grande demais (máximo 5 MB).');
      return;
    }
    const text = decodeStatement(await f.arrayBuffer());
    setFile({ text, name: f.name });
  }

  async function onImport() {
    if (!preview || !parsed || preview.length === 0) return;
    const r = await importTx.mutateAsync({ format: parsed.format, rows: toPayload(preview) });
    setResult(r);
    setFile(null);
  }

  if (result) return <ImportDone result={result} onAgain={() => setResult(null)} />;

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <h1>Importar extrato</h1>
      </div>

      <Banner tone="info">
        <ShieldCheck size={14} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> O arquivo é
        lido aqui no seu aparelho. Só os lançamentos (data, valor e descrição) são salvos na sua
        conta — o arquivo não é enviado.
      </Banner>

      <label className={styles.dropzone}>
        <FileUp size={28} aria-hidden="true" color="var(--c-brand-500)" />
        <strong>{file ? file.name : 'Escolher arquivo CSV ou OFX'}</strong>
        <span className={styles.hint}>
          Exporte o extrato ou a fatura no app/site do seu banco. Importar o mesmo arquivo de novo
          não duplica nada.
        </span>
        <input
          type="file"
          accept=".csv,.ofx,.txt,text/csv,application/x-ofx"
          onChange={(e) => onPick(e.target.files?.[0])}
        />
      </label>
      {fileError ? <Banner tone="negative">{fileError}</Banner> : null}

      {csv?.needsMapping ? <MappingCard csv={csv} onApply={setMapping} /> : null}

      {parsed && !(csv && csv.needsMapping) ? (
        <Card>
          <div className={styles.form}>
            <h2>Opções</h2>
            {csv ? (
              <label className={styles.checkbox}>
                <input
                  type="checkbox"
                  checked={invert ?? csv.suggestInvert}
                  onChange={(e) => setInvert(e.target.checked)}
                />
                É fatura de cartão (compras aparecem como valores positivos)
              </label>
            ) : null}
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
              <SelectField
                label="Forma de pagamento"
                value={payment}
                options={PAYMENT_OPTIONS}
                onChange={(e) => setPayment(e.target.value as PaymentMethod | '')}
              />
              {(people.data?.length ?? 0) > 0 ? (
                <SelectField
                  label="De quem é a conta"
                  value={personId}
                  options={[
                    { value: '', label: 'Família / não informado' },
                    ...(people.data ?? []).map((p) => ({ value: p.id, label: p.name })),
                  ]}
                  onChange={(e) => setPersonId(e.target.value)}
                />
              ) : null}
            </div>
          </div>
        </Card>
      ) : null}

      {parsed && parsed.rows.length === 0 && !(csv && csv.needsMapping) ? (
        <Banner tone="warning">
          Não encontrei lançamentos neste arquivo. Confira se é um extrato em CSV ou OFX.
        </Banner>
      ) : null}

      {summary && preview && preview.length > 0 ? (
        <PreviewCard
          preview={preview}
          summary={summary}
          errors={parsed?.errors ?? []}
          loading={importTx.isPending}
          failed={importTx.isError}
          onImport={onImport}
        />
      ) : null}

      <RecentImports />
    </div>
  );
}

function MappingCard({ csv, onApply }: { csv: ParsedCsv; onApply: (m: CsvMapping) => void }) {
  const columns = Math.max(...csv.sample.map((r) => r.length), 0);
  const options = Array.from({ length: columns }, (_, i) => ({
    value: String(i),
    label: `Coluna ${i + 1}: ${csv.sample[0]?.[i]?.slice(0, 24) ?? ''}`,
  }));
  const [date, setDate] = useState('0');
  const [desc, setDesc] = useState(String(Math.min(1, columns - 1)));
  const [amount, setAmount] = useState(String(Math.min(2, columns - 1)));
  return (
    <Card>
      <div className={styles.form}>
        <h2>Quais colunas são quais?</h2>
        <p className={styles.hint}>
          Não reconheci o cabeçalho deste arquivo. Indique as colunas uma vez.
        </p>
        <SelectField
          label="Data"
          value={date}
          options={options}
          onChange={(e) => setDate(e.target.value)}
        />
        <SelectField
          label="Descrição"
          value={desc}
          options={options}
          onChange={(e) => setDesc(e.target.value)}
        />
        <SelectField
          label="Valor"
          value={amount}
          options={options}
          onChange={(e) => setAmount(e.target.value)}
        />
        <Button
          onClick={() =>
            onApply({
              date: Number(date),
              description: Number(desc),
              amount: Number(amount),
              debit: null,
              credit: null,
            })
          }
        >
          Continuar
        </Button>
      </div>
    </Card>
  );
}

function PreviewCard({
  preview,
  summary,
  errors,
  loading,
  failed,
  onImport,
}: {
  preview: ImportPreviewRow[];
  summary: ReturnType<typeof summarizeImport>;
  errors: { line: number; message: string }[];
  loading: boolean;
  failed: boolean;
  onImport: () => void;
}) {
  const categories = useCategories();
  const catName = new Map((categories.data ?? []).map((c) => [c.id, c.name]));
  return (
    <Card>
      <div className={styles.form}>
        <h2>Prévia</h2>
        <div className={styles.stats}>
          <div>
            <span>Lançamentos</span>
            <strong>{summary.count}</strong>
          </div>
          <div>
            <span>Período</span>
            <strong>
              {summary.periodStart ? formatDateBR(summary.periodStart) : '—'} a{' '}
              {summary.periodEnd ? formatDateBR(summary.periodEnd) : '—'}
            </strong>
          </div>
          <div>
            <span>Entradas</span>
            <strong className={`tabular ${styles.positive}`}>
              {formatBRL(summary.incomeCents)}
            </strong>
          </div>
          <div>
            <span>Saídas</span>
            <strong className="tabular">{formatBRL(summary.expenseCents)}</strong>
          </div>
          <div>
            <span>Categorizados automaticamente</span>
            <strong>{summary.autoConfirmed}</strong>
          </div>
          <div>
            <span>Para você revisar</span>
            <strong>{summary.toReview}</strong>
          </div>
        </div>
        {summary.transfers > 0 ? (
          <p className={styles.hint}>
            {summary.transfers} {summary.transfers === 1 ? 'parece' : 'parecem'} transferência entre
            contas ou pagamento de fatura — não {summary.transfers === 1 ? 'conta' : 'contam'} como
            gasto.
          </p>
        ) : null}
        {errors.length > 0 ? (
          <Banner tone="warning">
            {errors.length} {errors.length === 1 ? 'linha não foi lida' : 'linhas não foram lidas'}{' '}
            e {errors.length === 1 ? 'ficará' : 'ficarão'} de fora:
            <ul className={styles.errorList}>
              {errors.slice(0, 5).map((e) => (
                <li key={e.line}>
                  Linha {e.line}: {e.message}
                </li>
              ))}
            </ul>
          </Banner>
        ) : null}

        <ul className={styles.preview} aria-label="Lançamentos do arquivo">
          {preview.slice(0, PREVIEW_LIMIT).map((r) => (
            <li key={r.external_id}>
              <span className={styles.previewDate}>{formatDateBR(r.occurred_on).slice(0, 5)}</span>
              <span className={styles.previewMain}>
                <span>{r.merchant_raw ?? '—'}</span>
                <small>
                  {r.type === 'transfer'
                    ? 'Transferência'
                    : r.category_id
                      ? `${catName.get(r.category_id) ?? 'Categoria'}${r.confirmation_status === 'pending_review' ? ' (sugestão — revisar)' : ''}`
                      : 'Sem categoria — revisar'}
                </small>
              </span>
              <span className={`tabular ${r.type === 'income' ? styles.positive : ''}`}>
                {r.type === 'income' ? '+' : r.type === 'expense' ? '−' : ''}
                {formatBRL(r.amount_cents)}
              </span>
            </li>
          ))}
        </ul>
        {preview.length > PREVIEW_LIMIT ? (
          <p className={styles.hint}>E mais {preview.length - PREVIEW_LIMIT} lançamentos.</p>
        ) : null}
        {failed ? (
          <Banner tone="negative">
            Não foi possível importar. Verifique sua conexão e tente de novo.
          </Banner>
        ) : null}
        <Button onClick={onImport} loading={loading} block>
          Importar {summary.count} {summary.count === 1 ? 'lançamento' : 'lançamentos'}
        </Button>
      </div>
    </Card>
  );
}

function ImportDone({ result, onAgain }: { result: ImportResult; onAgain: () => void }) {
  const undo = useUndoImport();
  const toast = useToast();
  const [undone, setUndone] = useState(false);
  return (
    <div className={styles.page}>
      <h1>Importação concluída</h1>
      <Card>
        <div className={styles.form}>
          <div className={styles.stats}>
            <div>
              <span>Novos lançamentos</span>
              <strong>{result.inserted}</strong>
            </div>
            <div>
              <span>Já existiam (ignorados)</span>
              <strong>{result.duplicates}</strong>
            </div>
            <div>
              <span>Para revisar</span>
              <strong>{result.pending_review}</strong>
            </div>
            <div>
              <span>Possíveis duplicidades</span>
              <strong>{result.flagged}</strong>
            </div>
          </div>
          {result.flagged > 0 ? (
            <p className={styles.hint}>
              Alguns lançamentos parecem já ter sido registrados de outra forma. Você decide na
              Revisão — nada é apagado sozinho.
            </p>
          ) : null}
          {undone ? <Banner tone="positive">Importação desfeita.</Banner> : null}
          <div className={styles.actions}>
            {result.pending_review > 0 && !undone ? (
              <Link to="/revisao" className={buttonClass()}>
                Revisar agora
              </Link>
            ) : (
              <Link to="/lancamentos" className={buttonClass()}>
                Ver lançamentos
              </Link>
            )}
            <Button variant="secondary" onClick={onAgain}>
              Importar outro
            </Button>
            {!undone && result.inserted > 0 ? (
              <Button
                variant="ghost"
                loading={undo.isPending}
                onClick={async () => {
                  await undo.mutateAsync(result.batch_id);
                  setUndone(true);
                  toast({ message: 'Importação desfeita.' });
                }}
              >
                Desfazer importação
              </Button>
            ) : null}
          </div>
        </div>
      </Card>
    </div>
  );
}

function RecentImports() {
  const batches = useImportBatches();
  const undo = useUndoImport();
  const active = (batches.data ?? []).filter((b) => !b.undone_at && b.inserted > 0);
  if (active.length === 0) return null;
  return (
    <Card>
      <h2>Importações recentes</h2>
      <ul className={styles.preview}>
        {active.map((b) => (
          <li key={b.id}>
            <span className={styles.previewDate}>{b.format.toUpperCase()}</span>
            <span className={styles.previewMain}>
              <span>
                {b.inserted} lançamentos
                {b.period_start && b.period_end
                  ? ` · ${formatDateBR(b.period_start)} a ${formatDateBR(b.period_end)}`
                  : ''}
              </span>
              <small>Importado em {formatDateBR(new Date(b.created_at))}</small>
            </span>
            <Button
              size="small"
              variant="ghost"
              loading={undo.isPending && undo.variables === b.id}
              onClick={() => {
                if (
                  window.confirm(
                    `Desfazer esta importação? ${b.inserted} lançamentos serão excluídos.`,
                  )
                ) {
                  undo.mutate(b.id);
                }
              }}
            >
              Desfazer
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
