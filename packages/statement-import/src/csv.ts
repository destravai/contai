import { foldTextLite } from './text';
import { parseSignedAmount, parseStatementDate } from './values';
import type { ParsedStatement, RowError, StatementRow } from './types';

/**
 * Leitor de CSV de extratos/faturas. Detecta separador e colunas pelo cabeçalho;
 * quando não reconhece, devolve `needsMapping` para o usuário escolher as colunas.
 */

export interface CsvMapping {
  date: number;
  description: number;
  /** Coluna única de valor com sinal. */
  amount: number | null;
  /** Ou colunas separadas de saída/entrada. */
  debit: number | null;
  credit: number | null;
}

export interface CsvOptions {
  mapping?: CsvMapping;
  /** Inverter sinais (faturas de cartão costumam listar compras como positivas). */
  invertSigns?: boolean;
}

export interface ParsedCsv extends ParsedStatement {
  delimiter: string;
  headers: string[];
  /** Índice da linha de cabeçalho (-1 se não houver). */
  headerRow: number;
  mapping: CsvMapping | null;
  needsMapping: boolean;
  /** Sugestão de inverter sinais (ex.: CSV de fatura do Nubank). */
  suggestInvert: boolean;
  /** Primeiras linhas brutas, para a tela de mapeamento. */
  sample: string[][];
}

export function detectDelimiter(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .slice(0, 15);
  let best = ',';
  let bestScore = -1;
  for (const d of [';', ',', '\t', '|']) {
    const counts = lines.map((l) => splitRecord(l, d).length - 1);
    const nonZero = counts.filter((c) => c > 0);
    if (nonZero.length === 0) continue;
    // Prefere o separador que aparece de forma consistente (mesmo número de colunas).
    const mode = [...nonZero].sort(
      (a, b) => nonZero.filter((x) => x === b).length - nonZero.filter((x) => x === a).length,
    )[0]!;
    const score = nonZero.filter((c) => c === mode).length * 10 + mode;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function splitRecord(line: string, delimiter: string): string[] {
  return parseCsvRecords(line, delimiter)[0] ?? [];
}

/** RFC 4180: aspas duplas, aspas escapadas ("") e quebras de linha dentro de aspas. */
export function parseCsvRecords(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field.trim() === '') {
      field = '';
      inQuotes = true;
    } else if (ch === delimiter) {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      record.push(field);
      if (record.some((f) => f.trim() !== '')) records.push(record.map((f) => f.trim()));
      record = [];
      field = '';
    } else {
      field += ch;
    }
  }
  record.push(field);
  if (record.some((f) => f.trim() !== '')) records.push(record.map((f) => f.trim()));
  return records;
}

const HEADER_PATTERNS = {
  date: /^(DATA|DATE|DT)\b|\bDATA\b/,
  description: /DESCRI|HISTORICO|ESTABELECIMENTO|TITLE|MEMO|DETALHE|IDENTIFICA|LANCAMENTO|NOME/,
  amount: /^(VALOR|AMOUNT|VALUE|QUANTIA)\b|VALOR \(?R\$|^VALOR/,
  debit: /DEBITO|SAIDA/,
  credit: /CREDITO|ENTRADA/,
};

export function detectMapping(headers: string[]): CsvMapping | null {
  const h = headers.map(foldTextLite);
  const find = (re: RegExp, exclude: number[] = []) =>
    h.findIndex((x, i) => !exclude.includes(i) && re.test(x));
  const date = find(HEADER_PATTERNS.date);
  if (date < 0) return null;
  const description = find(HEADER_PATTERNS.description, [date]);
  const amount = find(HEADER_PATTERNS.amount, [date, description]);
  const debit = find(HEADER_PATTERNS.debit, [date, description, amount]);
  const credit = find(HEADER_PATTERNS.credit, [date, description, amount, debit]);
  if (description < 0) return null;
  if (amount >= 0) return { date, description, amount, debit: null, credit: null };
  if (debit >= 0 || credit >= 0) {
    return {
      date,
      description,
      amount: null,
      debit: debit >= 0 ? debit : null,
      credit: credit >= 0 ? credit : null,
    };
  }
  return null;
}

function findHeader(records: string[][]): number {
  for (let i = 0; i < Math.min(records.length, 15); i++) {
    if (detectMapping(records[i]!)) return i;
  }
  return -1;
}

export function parseCsv(text: string, options: CsvOptions = {}): ParsedCsv {
  const delimiter = detectDelimiter(text);
  const records = parseCsvRecords(text, delimiter);
  const headerRow = findHeader(records);
  const headers = headerRow >= 0 ? records[headerRow]! : [];
  const mapping = options.mapping ?? (headerRow >= 0 ? detectMapping(headers) : null);
  const foldedHeaders = headers.map(foldTextLite);
  const suggestInvert =
    foldedHeaders.join(',') === 'DATE,CATEGORY,TITLE,AMOUNT' ||
    foldedHeaders.join(',') === 'DATE,TITLE,AMOUNT';
  const base = {
    format: 'csv' as const,
    delimiter,
    headers,
    headerRow,
    suggestInvert,
    sample: records.slice(0, 8),
    accountHint: null,
  };
  if (!mapping) return { ...base, rows: [], errors: [], mapping: null, needsMapping: true };

  const invert = options.invertSigns ?? suggestInvert;
  const rows: StatementRow[] = [];
  const errors: RowError[] = [];
  const start = options.mapping && headerRow < 0 ? 0 : headerRow + 1;

  for (let i = start; i < records.length; i++) {
    const r = records[i]!;
    const line = i + 1;
    const description = (r[mapping.description] ?? '').replace(/\s+/g, ' ').trim();
    const dateRaw = r[mapping.date] ?? '';
    const occurredOn = parseStatementDate(dateRaw);
    if (!occurredOn) {
      // Linhas de saldo/total não são lançamentos.
      if (/SALDO|TOTAL/.test(foldTextLite(description + ' ' + dateRaw))) continue;
      errors.push({ line, message: `Data inválida: "${dateRaw}".` });
      continue;
    }
    if (/^SALDO\b|SALDO DO DIA|SALDO ANTERIOR/.test(foldTextLite(description))) continue;

    let amount: number | null;
    if (mapping.amount !== null) {
      amount = parseSignedAmount(r[mapping.amount]);
    } else {
      const debitRaw = mapping.debit !== null ? (r[mapping.debit] ?? '') : '';
      const creditRaw = mapping.credit !== null ? (r[mapping.credit] ?? '') : '';
      const debit = debitRaw ? parseSignedAmount(debitRaw) : null;
      const credit = creditRaw ? parseSignedAmount(creditRaw) : null;
      amount =
        debit !== null && debit !== 0
          ? -Math.abs(debit)
          : credit !== null && credit !== 0
            ? Math.abs(credit)
            : (debit ?? credit);
    }
    if (amount === null) {
      errors.push({ line, message: 'Valor ausente ou inválido.' });
      continue;
    }
    if (amount === 0) continue;
    rows.push({
      line,
      occurredOn,
      signedAmountCents: invert ? -amount : amount,
      description,
      bankId: null,
    });
  }
  return { ...base, rows, errors, mapping, needsMapping: false };
}
