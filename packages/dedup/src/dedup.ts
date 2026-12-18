import type { Cents, LocalDate, TransactionSource, TransactionType } from '@contai/shared';
import { trigramSimilarity } from './similarity';

/**
 * Deduplicação (doc 04 §4.4). Funções puras.
 * A mesma regra de candidata a duplicidade roda no banco (gatilho `flag_possible_duplicate`);
 * os testes daqui e os testes pgTAP cobrem os mesmos casos.
 */

export const DUPLICATE_WINDOW_HOURS = 48;
export const MERCHANT_SIMILARITY_MIN = 0.6;

/** SHA-256 em hexadecimal (Web Crypto: navegador, Node 20+ e Deno). */
export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface FingerprintInput {
  householdId: string;
  type: TransactionType;
  amountCents: Cents | null;
  merchantNormalized: string | null;
  localDate: LocalDate;
  sourceApp: string | null;
}

/** Fingerprint financeiro: mesmo valor, estabelecimento, dia e app → mesma chave. */
export function fingerprint(input: FingerprintInput): Promise<string> {
  return sha256Hex(
    [
      input.householdId,
      input.type,
      input.amountCents ?? '',
      input.merchantNormalized ?? '',
      input.localDate,
      input.sourceApp ?? '',
    ].join('|'),
  );
}

export interface DedupCandidate {
  id: string;
  type: TransactionType;
  amountCents: Cents | null;
  merchantNormalized: string | null;
  /** Instante ISO. */
  occurredAt: string;
  /** Data local (America/Sao_Paulo). */
  occurredOn: LocalDate;
  precision: 'exact' | 'date_only' | 'capture_time';
  source: TransactionSource;
  deleted?: boolean;
}

/** Todas as palavras de um estão no outro? ("IFOOD" ⊂ "IFOOD RESTAURANTE") */
function wordSubset(a: string, b: string): boolean {
  const wa = a.split(' ').filter(Boolean);
  const wb = new Set(b.split(' ').filter(Boolean));
  return wa.length > 0 && wa.every((w) => wb.has(w));
}

/**
 * Estabelecimentos compatíveis: um deles vazio, similares (≥ 0,6) ou as palavras de um contidas
 * no outro (notificação "IFOOD" × extrato "IFOOD RESTAURANTE"). Ambos já normalizados.
 */
export function merchantsCompatible(a: string | null, b: string | null): boolean {
  if (!a || !b) return true;
  if (a === b) return true;
  return wordSubset(a, b) || wordSubset(b, a) || trigramSimilarity(a, b) >= MERCHANT_SIMILARITY_MIN;
}

/** Dentro da janela de tempo? Se algum lado só tem a data, exige o mesmo dia. */
export function withinWindow(a: DedupCandidate, b: DedupCandidate): boolean {
  if (a.precision === 'date_only' || b.precision === 'date_only')
    return a.occurredOn === b.occurredOn;
  const diffMs = Math.abs(new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());
  return diffMs <= DUPLICATE_WINDOW_HOURS * 3600 * 1000;
}

/**
 * `b` parece o mesmo lançamento que `a`, vindo de outra origem?
 * Mesma origem não conta: lá a idempotência é por `external_id`/`client_id`, e duas compras
 * iguais no mesmo lugar podem ser legítimas (dois cafés).
 */
export function isDuplicateCandidate(a: DedupCandidate, b: DedupCandidate): boolean {
  if (a.id === b.id || a.deleted || b.deleted) return false;
  if (a.source === b.source) return false;
  if (a.type !== b.type) return false;
  if (a.amountCents === null || b.amountCents === null || a.amountCents !== b.amountCents)
    return false;
  return withinWindow(a, b) && merchantsCompatible(a.merchantNormalized, b.merchantNormalized);
}

/** Primeira transação existente que parece ser a mesma que `incoming` (a mais próxima no tempo). */
export function findDuplicateOf(
  incoming: DedupCandidate,
  existing: readonly DedupCandidate[],
): DedupCandidate | null {
  const t = new Date(incoming.occurredAt).getTime();
  return (
    existing
      .filter((e) => isDuplicateCandidate(e, incoming))
      .sort(
        (x, y) =>
          Math.abs(new Date(x.occurredAt).getTime() - t) -
          Math.abs(new Date(y.occurredAt).getTime() - t),
      )[0] ?? null
  );
}

/**
 * Chaves de idempotência de linhas de extrato sem identificador próprio (CSV).
 * Linhas idênticas no mesmo arquivo são compras distintas: recebem o número da ocorrência,
 * e reimportar o mesmo arquivo gera as mesmas chaves (nada é duplicado).
 */
export async function statementRowIds(
  rows: readonly { occurredOn: LocalDate; signedAmountCents: Cents; description: string }[],
  accountKey = '',
): Promise<string[]> {
  const seen = new Map<string, number>();
  const out: string[] = [];
  for (const r of rows) {
    const base = [
      accountKey,
      r.occurredOn,
      r.signedAmountCents,
      r.description.trim().toUpperCase().replace(/\s+/g, ' '),
    ].join('|');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push('csv:' + (await sha256Hex(`${base}|${n}`)));
  }
  return out;
}

/** Campos que a mescla preenche no registro mantido quando ele não tem o dado. */
export const MERGEABLE_FIELDS = [
  'merchant_raw',
  'merchant_normalized',
  'description',
  'category_id',
  'payment_method',
  'account_id',
  'institution_id',
  'person_id',
  'notes',
] as const;

/** Resultado da mescla "São a mesma": mantém `keep`, completa campos vazios com `drop`. */
export function mergeRecords<T extends Partial<Record<(typeof MERGEABLE_FIELDS)[number], unknown>>>(
  keep: T,
  drop: T,
): T {
  const out = { ...keep };
  for (const f of MERGEABLE_FIELDS) {
    if (
      (out[f] === null || out[f] === undefined || out[f] === '') &&
      drop[f] !== null &&
      drop[f] !== undefined &&
      drop[f] !== ''
    ) {
      (out as Record<string, unknown>)[f] = drop[f];
    }
  }
  return out;
}
