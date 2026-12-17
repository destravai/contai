/**
 * Valores monetários são sempre centavos inteiros (`Cents`).
 * Nunca use ponto flutuante para guardar ou somar dinheiro.
 */
export type Cents = number;

export function assertCents(value: number): Cents {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`Valor monetário inválido (esperado centavos inteiros): ${value}`);
  }
  return value;
}

export function sumCents(values: Iterable<Cents>): Cents {
  let total = 0;
  for (const v of values) total += v;
  return assertCents(total);
}

/** Divisão segura: retorna `null` quando não há base para comparar. */
export function ratio(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null;
  return numerator / denominator;
}

export interface FormatBRLOptions {
  signDisplay?: 'auto' | 'always' | 'never' | 'exceptZero';
  withCents?: boolean;
}

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(opts: FormatBRLOptions): Intl.NumberFormat {
  const key = `${opts.signDisplay ?? 'auto'}|${opts.withCents ?? true}`;
  let f = formatters.get(key);
  if (!f) {
    const digits = opts.withCents === false ? 0 : 2;
    f = new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      signDisplay: opts.signDisplay ?? 'auto',
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    formatters.set(key, f);
  }
  return f;
}

/** Formata centavos como `R$ 1.234,56` (pt-BR). */
export function formatBRL(cents: Cents, opts: FormatBRLOptions = {}): string {
  assertCents(cents);
  return formatter(opts).format(cents / 100);
}

/**
 * Interpreta um valor digitado pelo usuário em centavos.
 * Aceita `1.234,56`, `R$ 12,5`, `12`, `-3,40` e também `1234.56`.
 * Retorna `null` para entradas ambíguas ou inválidas — nunca adivinha.
 */
export function parseBRL(input: string): Cents | null {
  let s = input
    .trim()
    .replace(/^R\$\s*/i, '')
    .replace(/\s+/g, '');
  if (s === '') return null;

  let negative = false;
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  }

  let intPart: string;
  let fracPart: string;

  if (/^\d{1,3}(\.\d{3})*(,\d{1,2})?$/.test(s) || /^\d+(,\d{1,2})?$/.test(s)) {
    // Formato brasileiro: ponto como milhar, vírgula como decimal.
    const [i = '', f = ''] = s.split(',');
    intPart = i.replace(/\./g, '');
    fracPart = f;
  } else if (/^\d+\.\d{1,2}$/.test(s)) {
    // Ponto decimal (ex.: colado de outro sistema), sem separador de milhar.
    const [i = '', f = ''] = s.split('.');
    intPart = i;
    fracPart = f;
  } else {
    return null;
  }

  const cents = Number(intPart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return null;
  return negative ? -cents : cents;
}

/** Usado pelo campo de valor que digita da direita para a esquerda (centavos). */
export function centsFromDigits(input: string): Cents {
  const digits = input.replace(/\D/g, '');
  if (digits === '') return 0;
  return assertCents(Number(digits));
}
