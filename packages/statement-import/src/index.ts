export * from './types';
export * from './values';
export * from './ofx';
export * from './csv';

import { looksLikeOfx, parseOfx } from './ofx';
import { parseCsv, type CsvOptions, type ParsedCsv } from './csv';
import type { ParsedStatement } from './types';

/** Detecta o formato pelo conteúdo (não pela extensão) e interpreta. */
export function parseStatement(text: string, csvOptions?: CsvOptions): ParsedStatement | ParsedCsv {
  return looksLikeOfx(text) ? parseOfx(text) : parseCsv(text, csvOptions);
}
