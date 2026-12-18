import { describe, expect, it } from 'vitest';
import {
  findDuplicateOf,
  fingerprint,
  isDuplicateCandidate,
  merchantsCompatible,
  mergeRecords,
  sha256Hex,
  statementRowIds,
  type DedupCandidate,
} from './dedup';
import { trigramSimilarity, trigrams } from './similarity';

describe('trigramSimilarity (compatível com pg_trgm)', () => {
  // Valores obtidos de `select similarity(a, b)` no PostgreSQL com pg_trgm.
  it.each([
    ['IFOOD', 'IFOOD RESTAURANTE', 0.333333],
    ['UBER TRIP', 'UBER', 0.5],
    ['PADARIA SAO JOAO', 'PADARIA S JOAO', 0.823529],
    ['NETFLIX COM', 'NETFLIX', 0.666667],
    ['CARREFOUR', 'EXTRA', 0],
    ['MERCADO LIVRE', 'MERCADOLIVRE', 0.6875],
    ['a', 'a', 1],
  ])('%s × %s = %f', (a, b, expected) => {
    expect(trigramSimilarity(a, b)).toBeCloseTo(expected, 5);
  });

  it('gera os trigramas com o preenchimento do pg_trgm', () => {
    expect([...trigrams('cat')].sort()).toEqual(['  c', ' ca', 'at ', 'cat']);
  });

  it('texto vazio → 0', () => {
    expect(trigramSimilarity('', 'abc')).toBe(0);
  });
});

describe('merchantsCompatible', () => {
  it('um vazio é compatível', () => {
    expect(merchantsCompatible(null, 'IFOOD')).toBe(true);
    expect(merchantsCompatible('IFOOD', '')).toBe(true);
  });
  it('palavras contidas', () => {
    expect(merchantsCompatible('IFOOD', 'IFOOD RESTAURANTE')).toBe(true);
    expect(merchantsCompatible('UBER TRIP', 'UBER')).toBe(true);
  });
  it('similaridade ≥ 0,6', () => {
    expect(merchantsCompatible('MERCADO LIVRE', 'MERCADOLIVRE')).toBe(true);
    expect(merchantsCompatible('PADARIA SAO JOAO', 'PADARIA S JOAO')).toBe(true);
  });
  it('diferentes', () => {
    expect(merchantsCompatible('CARREFOUR', 'EXTRA')).toBe(false);
  });
});

const base: DedupCandidate = {
  id: 'a',
  type: 'expense',
  amountCents: 5290,
  merchantNormalized: 'IFOOD',
  occurredAt: '2026-12-10T15:00:00.000Z',
  occurredOn: '2026-12-10',
  precision: 'exact',
  source: 'capture',
};

describe('isDuplicateCandidate', () => {
  it('mesma compra vinda da notificação e do extrato', () => {
    expect(
      isDuplicateCandidate(base, {
        ...base,
        id: 'b',
        source: 'import',
        merchantNormalized: 'IFOOD RESTAURANTE',
        occurredAt: '2026-12-11T09:00:00.000Z',
        occurredOn: '2026-12-11',
      }),
    ).toBe(true);
  });

  it('mesma origem nunca é candidata (dois cafés iguais)', () => {
    expect(isDuplicateCandidate(base, { ...base, id: 'b' })).toBe(false);
  });

  it('valor, tipo ou estabelecimento diferentes', () => {
    expect(
      isDuplicateCandidate(base, { ...base, id: 'b', source: 'manual', amountCents: 5291 }),
    ).toBe(false);
    expect(isDuplicateCandidate(base, { ...base, id: 'b', source: 'manual', type: 'income' })).toBe(
      false,
    );
    expect(
      isDuplicateCandidate(base, {
        ...base,
        id: 'b',
        source: 'manual',
        merchantNormalized: 'RAPPI',
      }),
    ).toBe(false);
  });

  it('janela de 48 h (inclusive)', () => {
    expect(
      isDuplicateCandidate(base, {
        ...base,
        id: 'b',
        source: 'manual',
        occurredAt: '2026-12-12T15:00:00.000Z',
      }),
    ).toBe(true);
    expect(
      isDuplicateCandidate(base, {
        ...base,
        id: 'b',
        source: 'manual',
        occurredAt: '2026-12-12T15:00:00.001Z',
      }),
    ).toBe(false);
  });

  it('só com data: exige o mesmo dia', () => {
    const b = { ...base, id: 'b', source: 'import' as const, precision: 'date_only' as const };
    expect(isDuplicateCandidate(base, { ...b, occurredOn: '2026-12-10' })).toBe(true);
    expect(
      isDuplicateCandidate(base, {
        ...b,
        occurredOn: '2026-12-11',
        occurredAt: '2026-12-11T15:00:00.000Z',
      }),
    ).toBe(false);
  });

  it('sem valor ou excluída não é candidata', () => {
    expect(
      isDuplicateCandidate(base, { ...base, id: 'b', source: 'manual', amountCents: null }),
    ).toBe(false);
    expect(
      isDuplicateCandidate({ ...base, deleted: true }, { ...base, id: 'b', source: 'manual' }),
    ).toBe(false);
  });

  it('a mesma transação não é duplicata de si', () => {
    expect(isDuplicateCandidate(base, { ...base, source: 'manual' })).toBe(false);
  });
});

describe('findDuplicateOf', () => {
  it('escolhe a mais próxima no tempo', () => {
    const existing = [
      { ...base, id: 'far', source: 'manual' as const, occurredAt: '2026-12-09T00:00:00.000Z' },
      { ...base, id: 'near', source: 'manual' as const, occurredAt: '2026-12-10T14:00:00.000Z' },
    ];
    expect(findDuplicateOf({ ...base, id: 'new' }, existing)?.id).toBe('near');
    expect(findDuplicateOf({ ...base, id: 'new', amountCents: 1 }, existing)).toBeNull();
  });
});

describe('hashes', () => {
  it('sha256Hex', async () => {
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('fingerprint é estável e muda com o valor', async () => {
    const input = {
      householdId: 'h',
      type: 'expense' as const,
      amountCents: 100,
      merchantNormalized: 'IFOOD',
      localDate: '2026-12-10',
      sourceApp: 'com.nu',
    };
    expect(await fingerprint(input)).toBe(await fingerprint({ ...input }));
    expect(await fingerprint(input)).not.toBe(await fingerprint({ ...input, amountCents: 101 }));
  });

  it('linhas idênticas do mesmo arquivo recebem chaves diferentes; reimportar repete as chaves', async () => {
    const rows = [
      { occurredOn: '2026-12-10', signedAmountCents: -800, description: 'CAFE' },
      { occurredOn: '2026-12-10', signedAmountCents: -800, description: 'CAFE' },
      { occurredOn: '2026-12-10', signedAmountCents: -800, description: ' cafe ' },
    ];
    const first = await statementRowIds(rows);
    expect(new Set(first).size).toBe(3);
    expect(await statementRowIds(rows)).toEqual(first);
    expect(first[0]!.startsWith('csv:')).toBe(true);
    expect(await statementRowIds(rows, 'conta-2')).not.toEqual(first);
  });
});

describe('mergeRecords', () => {
  it('mantém o registro e só completa campos vazios', () => {
    const keep = { merchant_raw: 'IFOOD', category_id: null, payment_method: 'credit', notes: '' };
    const drop = {
      merchant_raw: 'IFD*IFOOD',
      category_id: 'c1',
      payment_method: 'debit',
      notes: 'x',
    };
    expect(mergeRecords(keep, drop)).toEqual({
      merchant_raw: 'IFOOD',
      category_id: 'c1',
      payment_method: 'credit',
      notes: 'x',
    });
  });
});
