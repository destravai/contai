import { isValidLocalDate, type Cents, type LocalDate } from '@contai/shared';

/**
 * Conversões tolerantes de valores e datas de extratos brasileiros.
 * Nunca "adivinham": se o texto não é claramente um valor/data, retornam null.
 */

/** Valor com sinal em centavos. Aceita "1.234,56", "-1234.56", "R$ -12,30", "(12,30)", "12,30 D", "12,30-". */
export function parseSignedAmount(raw: string | null | undefined): Cents | null {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim().toUpperCase();
  if (!s) return null;

  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  const dc = /\s*([DC])$/.exec(s);
  if (dc) {
    negative = dc[1] === 'D';
    s = s.slice(0, dc.index);
  }
  s = s.replace(/R\$/g, '').replace(/\s+/g, '');
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let intPart: string;
  let fracPart = '';
  if (lastComma === -1 && lastDot === -1) {
    intPart = s;
  } else {
    // O último separador é decimal se tiver 1 ou 2 dígitos depois; senão é de milhar.
    const sepIdx = Math.max(lastComma, lastDot);
    const after = s.slice(sepIdx + 1);
    if (after.length >= 1 && after.length <= 2) {
      intPart = s.slice(0, sepIdx);
      fracPart = after;
    } else if (after.length === 3) {
      intPart = s;
    } else {
      return null;
    }
    intPart = intPart.replace(/[.,]/g, '');
  }
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracPart)) return null;
  const cents = Number(intPart || '0') * 100 + Number(fracPart.padEnd(2, '0') || '0');
  if (!Number.isSafeInteger(cents)) return null;
  return negative && cents !== 0 ? -cents : cents;
}

/** Data de extrato → LocalDate. Aceita DD/MM/AAAA, DD/MM/AA, DD-MM-AAAA, AAAA-MM-DD e AAAAMMDD(hhmmss…). */
export function parseStatementDate(raw: string | null | undefined): LocalDate | null {
  if (!raw) return null;
  const s = String(raw).trim();
  let y: string, m: string, d: string;
  let match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s.*)?$/.exec(s);
  if (match) {
    d = match[1]!;
    m = match[2]!;
    y = match[3]!.length === 2 ? `20${match[3]}` : match[3]!;
  } else if ((match = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(s))) {
    y = match[1]!;
    m = match[2]!;
    d = match[3]!;
  } else if ((match = /^(\d{4})(\d{2})(\d{2})(?:\d{0,6})?(?:\.\d+)?(?:\[.*\])?$/.exec(s))) {
    y = match[1]!;
    m = match[2]!;
    d = match[3]!;
  } else {
    return null;
  }
  const date = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return isValidLocalDate(date) ? date : null;
}

/**
 * Decodifica o arquivo: UTF-8 quando válido; senão Windows-1252 (comum em bancos brasileiros).
 */
export function decodeStatement(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(view).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(view);
  }
}
