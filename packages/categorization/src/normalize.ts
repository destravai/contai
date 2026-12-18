/**
 * Normalização de estabelecimento (doc 04 §4.5).
 *
 * Objetivo: o mesmo estabelecimento gerar sempre a mesma chave, venha de
 * notificação, extrato CSV/OFX ou digitação. Nunca inventa texto: só remove
 * ruído (acentos, prefixos de adquirentes, CNPJ, números de loja, cidade/UF).
 */

/** Prefixos de adquirentes/subadquirentes e de meios de pagamento. */
const ACQUIRER_PREFIXES = [
  'MERCADOPAGO',
  'MERCPAGO',
  'PAGSEGURO',
  'PAGSEG',
  'SUMUP',
  'STONE',
  'CIELO',
  'GETNET',
  'REDE',
  'PAG',
  'MP',
  'EC',
  'IFD',
  'PP',
];

/** Palavras que antecedem o nome real em descrições de extrato. */
const LEADING_NOISE = [
  'COMPRA CARTAO DEB',
  'COMPRA CARTAO CRED',
  'COMPRA CARTAO',
  'COMPRA NO DEBITO',
  'COMPRA NO CREDITO',
  'COMPRA DEBITO',
  'COMPRA CREDITO',
  'COMPRA',
  'PAGAMENTO EFETUADO',
  'PAGTO',
  'PIX ENVIADO',
  'PIX RECEBIDO',
  'PIX',
  'DEB AUT',
  'DEBITO AUTOMATICO',
];

const UFS = new Set([
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
]);

const CITIES = [
  'SAO PAULO',
  'RIO DE JANEIRO',
  'BELO HORIZONTE',
  'PORTO ALEGRE',
  'CURITIBA',
  'BRASILIA',
  'SALVADOR',
  'RECIFE',
  'FORTALEZA',
  'CAMPINAS',
  'OSASCO',
  'BARUERI',
  'GOIANIA',
  'FLORIANOPOLIS',
  'MANAUS',
  'BELEM',
  'SANTOS',
  'GUARULHOS',
  'NITEROI',
];

const MAX_LENGTH = 120;

/** Remove acentos e coloca em maiúsculas. */
export function foldText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function stripPrefixes(value: string): string {
  let out = value;
  let changed = true;
  while (changed) {
    changed = false;
    for (const noise of LEADING_NOISE) {
      if (out.startsWith(noise + ' ') && out.length > noise.length + 1) {
        out = out.slice(noise.length + 1).trimStart();
        changed = true;
      }
    }
    // Prefixo de adquirente só é removido quando vem marcado por * (ex.: "PAG*LOJA", "MP *LOJA").
    const m = /^([A-Z]+)\s*\*\s*(.+)$/.exec(out);
    if (m && ACQUIRER_PREFIXES.includes(m[1]!)) {
      out = m[2]!;
      changed = true;
    }
  }
  return out;
}

function stripSuffixes(tokens: string[]): string[] {
  const out = [...tokens];
  let changed = true;
  while (changed && out.length > 1) {
    changed = false;
    const last = out[out.length - 1]!;
    if (last === 'BR' || last === 'BRA' || last === 'BRASIL' || UFS.has(last)) {
      out.pop();
      changed = true;
      continue;
    }
    const joined = out.join(' ');
    for (const city of CITIES) {
      if (joined.endsWith(' ' + city) && joined.length > city.length + 1) {
        out.splice(out.length - city.split(' ').length);
        changed = true;
        break;
      }
    }
  }
  return out;
}

/**
 * Normaliza o nome do estabelecimento.
 * Retorna `null` quando não sobra nada identificável (ex.: só números).
 */
export function normalizeMerchant(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = foldText(raw).replace(/\s+/g, ' ').trim();
  if (!value) return null;

  // CNPJ / CPF (com ou sem máscara) e datas/horas embutidas.
  value = value
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, ' ')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, ' ')
    .replace(/\b\d{2}\/\d{2}(\/\d{2,4})?\b/g, ' ')
    .replace(/\b\d{2}:\d{2}(:\d{2})?\b/g, ' ');

  value = stripPrefixes(value.trim());

  // Tudo que não é letra/dígito vira espaço; asteriscos internos (UBER *TRIP) também.
  value = value.replace(/[^A-Z0-9]+/g, ' ').trim();

  let tokens = value.split(' ').filter(Boolean);
  // Números de loja/terminal: tokens só numéricos (ou "N123", "LJ12") após o primeiro token.
  tokens = tokens.filter((t, i) => i === 0 || !/^(?:N|NO|LJ|LOJA)?\d+$/.test(t));
  tokens = stripSuffixes(tokens);

  const result = tokens.join(' ').slice(0, MAX_LENGTH).trim();
  if (!result || /^\d+$/.test(result)) return null;
  return result;
}

/** Normalização leve para descrições (busca e regras `description_contains`). */
export function normalizeText(raw: string | null | undefined): string {
  if (!raw) return '';
  return foldText(raw)
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}
