import { parseSignedAmount, parseStatementDate } from './values';
import type { ParsedStatement, RowError, StatementRow } from './types';

/**
 * Leitor de OFX 1.x (SGML, tags sem fechamento) e 2.x (XML), como exportado por bancos brasileiros.
 * Lê só o necessário: data, valor, FITID e histórico de cada <STMTTRN>.
 */

function tag(block: string, name: string): string | null {
  const re = new RegExp(`<${name}>([^<\\r\\n]*)`, 'i');
  const m = re.exec(block);
  if (!m) return null;
  const v = m[1]!.trim();
  return v ? decodeEntities(v) : null;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function looksLikeOfx(text: string): boolean {
  return /<OFX>/i.test(text) || /^\s*OFXHEADER:/i.test(text);
}

export function parseOfx(text: string): ParsedStatement {
  const rows: StatementRow[] = [];
  const errors: RowError[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);

  blocks.forEach((raw, i) => {
    const block = raw.split(/<\/STMTTRN>/i)[0]!;
    const line = i + 1;
    const occurredOn = parseStatementDate(tag(block, 'DTPOSTED'));
    const amount = parseSignedAmount(tag(block, 'TRNAMT'));
    const memo = tag(block, 'MEMO');
    const name = tag(block, 'NAME');
    const description = [name, memo]
      .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
      .join(' - ');

    if (!occurredOn) return errors.push({ line, message: 'Data ausente ou inválida.' });
    if (amount === null) return errors.push({ line, message: 'Valor ausente ou inválido.' });
    if (amount === 0) return errors.push({ line, message: 'Valor zero ignorado.' });
    rows.push({
      line,
      occurredOn,
      signedAmountCents: amount,
      description: description.replace(/\s+/g, ' ').trim(),
      bankId: tag(block, 'FITID'),
    });
  });

  const acct = tag(text, 'ACCTID');
  const digits = acct?.replace(/\D/g, '') ?? '';
  return { format: 'ofx', rows, errors, accountHint: digits.length >= 4 ? digits.slice(-4) : null };
}
