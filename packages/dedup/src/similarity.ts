/**
 * Similaridade por trigramas, compatível com `similarity()` do pg_trgm,
 * para que a interface e o banco concordem sobre "estabelecimentos compatíveis".
 */

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of wordsOf(text)) {
    const padded = `  ${word} `;
    const chars = Array.from(padded);
    for (let i = 0; i + 3 <= chars.length; i++) out.add(chars.slice(i, i + 3).join(''));
  }
  return out;
}

/** 0..1 — igual a `similarity(a, b)` do PostgreSQL (pg_trgm). */
export function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}
