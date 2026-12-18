// Verificação da resposta: todo valor em R$ citado pela IA precisa ter saído de uma ferramenta
// nesta mesma pergunta. Se não saiu, a resposta não é mostrada como está.

export interface AmountMention {
  /** Trecho como apareceu no texto. */
  raw: string;
  /** Valor absoluto em centavos; null quando abreviado ("R$ 2 mil") e impossível de conferir. */
  cents: number | null;
}

const AMOUNT =
  /R\$\s*-?\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?(\s*(?:mil|milh[aã]o|milh[oõ]es|mi|bi)\b)?/giu;

export function amountsInText(text: string): AmountMention[] {
  const out: AmountMention[] = [];
  for (const m of text.matchAll(AMOUNT)) {
    const reais = Number(m[1]!.replace(/\./g, ''));
    const dec = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
    out.push({ raw: m[0].trim(), cents: m[3] ? null : reais * 100 + dec });
  }
  return out;
}

/** Todos os valores (em centavos, absolutos) presentes em resultados de ferramentas. */
export function amountsInFacts(facts: unknown, into: Set<number> = new Set()): Set<number> {
  if (Array.isArray(facts)) {
    for (const f of facts) amountsInFacts(f, into);
  } else if (facts && typeof facts === 'object') {
    for (const [k, v] of Object.entries(facts)) {
      if (k === 'centavos' && typeof v === 'number') into.add(Math.abs(v));
      else amountsInFacts(v, into);
    }
  }
  return into;
}

export interface Verification {
  ok: boolean;
  /** Valores citados que não vieram de nenhuma ferramenta. */
  unknown: string[];
}

export function verifyAnswer(text: string, allowed: Set<number>): Verification {
  const unknown = amountsInText(text)
    .filter((a) => a.cents === null || !allowed.has(a.cents))
    .map((a) => a.raw);
  return { ok: unknown.length === 0, unknown: [...new Set(unknown)] };
}
