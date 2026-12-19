/**
 * Exportação dos dados (LGPD, art. 18): JSON completo vindo do banco e um CSV de lançamentos pensado
 * para planilhas em pt-BR (separador `;`, vírgula decimal, datas DD/MM/AAAA). Funções puras.
 */
import { formatDateBR, PAYMENT_METHOD_LABELS, type PaymentMethod } from '@contai/shared';

export interface ExportTransaction {
  id: string;
  occurred_at: string;
  type: 'income' | 'expense' | 'transfer';
  amount_cents: number | null;
  merchant_raw: string | null;
  merchant_normalized: string | null;
  description: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  payment_method: PaymentMethod | null;
  account_id: string | null;
  person_id: string | null;
  source: 'manual' | 'import' | 'capture' | 'planned';
  confirmation_status: 'pending_review' | 'confirmed' | 'ignored';
  notes: string | null;
  notes_enc: string | null;
  deleted_at: string | null;
}

export interface ExportData {
  formato: string;
  gerado_em: string;
  lancamentos: ExportTransaction[];
  categorias: { id: string; name: string }[];
  subcategorias: { id: string; name: string }[];
  contas: { id: string; nickname: string }[];
  pessoas: { id: string; name: string }[];
  [key: string]: unknown;
}

const TYPE_LABELS = { income: 'Receita', expense: 'Despesa', transfer: 'Transferência' } as const;
const SOURCE_LABELS = {
  manual: 'Manual',
  import: 'Extrato importado',
  capture: 'Notificação',
  planned: 'Previsto',
} as const;
const STATUS_LABELS = {
  pending_review: 'Para revisar',
  confirmed: 'Confirmado',
  ignored: 'Ignorado',
} as const;

export const CSV_HEADER = [
  'Data',
  'Tipo',
  'Valor (R$)',
  'Estabelecimento',
  'Descrição',
  'Categoria',
  'Subcategoria',
  'Forma de pagamento',
  'Conta',
  'Pessoa',
  'Origem',
  'Situação',
  'Observações',
];

/** Centavos como `1234,56` (sem milhar nem R$, para a planilha reconhecer como número). */
export function centsToCsvNumber(cents: number | null): string {
  if (cents === null) return '';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

/**
 * Escapa um campo de texto. Textos que começam com `= + - @` ou tabulação recebem um apóstrofo, para
 * que a planilha não os execute como fórmula (injeção de CSV).
 */
export function csvField(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  let v = value;
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  if (/[;"\r\n]/.test(v)) v = `"${v.replace(/"/g, '""')}"`;
  return v;
}

/**
 * CSV dos lançamentos ativos, em ordem de data. Observações protegidas só aparecem se estiverem em
 * `openedNotes` (já decifradas neste aparelho); senão a coluna diz que estão protegidas — o texto
 * cifrado continua no JSON.
 */
export function transactionsCsv(
  data: ExportData,
  openedNotes: ReadonlyMap<string, string> = new Map(),
): string {
  const byId = <T extends { id: string }>(rows: T[] | undefined) =>
    new Map((rows ?? []).map((r) => [r.id, r]));
  const categories = byId(data.categorias);
  const subcategories = byId(data.subcategorias);
  const accounts = byId(data.contas);
  const people = byId(data.pessoas);

  const rows = data.lancamentos
    .filter((t) => t.deleted_at === null)
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id.localeCompare(b.id));

  const lines = [CSV_HEADER.map(csvField).join(';')];
  for (const t of rows) {
    const note = t.notes ?? (t.notes_enc ? (openedNotes.get(t.id) ?? '[protegida]') : null);
    lines.push(
      [
        formatDateBR(new Date(t.occurred_at)),
        TYPE_LABELS[t.type],
        centsToCsvNumber(t.amount_cents),
        csvField(t.merchant_normalized ?? t.merchant_raw),
        csvField(t.description),
        csvField(t.category_id ? categories.get(t.category_id)?.name : null),
        csvField(t.subcategory_id ? subcategories.get(t.subcategory_id)?.name : null),
        t.payment_method ? PAYMENT_METHOD_LABELS[t.payment_method] : '',
        csvField(t.account_id ? accounts.get(t.account_id)?.nickname : null),
        csvField(t.person_id ? people.get(t.person_id)?.name : null),
        SOURCE_LABELS[t.source],
        STATUS_LABELS[t.confirmation_status],
        csvField(note),
      ].join(';'),
    );
  }
  // BOM para o Excel abrir com acentos corretos; CRLF como manda a RFC 4180.
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/** `contai-dados-2026-12-19.json` — a data é a de São Paulo. */
export function exportFileName(generatedAt: Date, ext: 'json' | 'csv'): string {
  const [d, m, y] = formatDateBR(generatedAt).split('/');
  const what = ext === 'csv' ? 'lancamentos' : 'dados';
  return `contai-${what}-${y}-${m}-${d}.${ext}`;
}

/** Frase que a pessoa digita para confirmar a exclusão da conta. */
export const DELETE_CONFIRMATION = 'EXCLUIR MINHA CONTA';

export function deleteConfirmationMatches(typed: string): boolean {
  return typed.trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR') === DELETE_CONFIRMATION;
}
