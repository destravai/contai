import { describe, expect, it } from 'vitest';
import {
  categorize,
  containsWord,
  kindMatchesType,
  looksLikeTransfer,
  type CategorizationRule,
  type CategoryRef,
  type CategorizeContext,
} from './categorize';
import { decideConfirmation, DEFAULT_POLICY } from './policy';

const categories: CategoryRef[] = [
  { id: 'c-mercado', kind: 'variable', slug: 'mercado' },
  { id: 'c-fora', kind: 'variable', slug: 'alimentacao-fora' },
  { id: 'c-lazer', kind: 'variable', slug: 'lazer' },
  { id: 'c-transp', kind: 'fixed', slug: 'transporte' },
  { id: 'c-salario', kind: 'income', slug: 'salario' },
  { id: 'c-custom', kind: 'variable', slug: null },
  { id: 'c-arch', kind: 'variable', slug: null, archived: true },
];

function ctx(partial: Partial<CategorizeContext> = {}): CategorizeContext {
  return { rules: [], history: [], categories, ...partial };
}

const rule = (
  r: Partial<CategorizationRule> & Pick<CategorizationRule, 'id' | 'pattern' | 'categoryId'>,
): CategorizationRule => ({
  matchType: 'merchant_exact',
  active: true,
  sourceApp: null,
  ...r,
});

describe('categorize — ordem de decisão', () => {
  it('1. regra exata do usuário vence tudo (0,99)', () => {
    const r = categorize(
      { type: 'expense', merchantNormalized: 'IFOOD' },
      ctx({
        rules: [rule({ id: 'r1', pattern: 'IFOOD', categoryId: 'c-lazer' })],
        history: [{ merchantNormalized: 'IFOOD', categoryId: 'c-fora', count: 10 }],
      }),
    );
    expect(r).toMatchObject({
      categoryId: 'c-lazer',
      confidence: 0.99,
      source: 'rule_exact',
      ruleId: 'r1',
    });
  });

  it('regra exata com app de origem só vale para aquele app e vence a genérica', () => {
    const rules = [
      rule({ id: 'gen', pattern: 'LOJA X', categoryId: 'c-mercado' }),
      rule({ id: 'app', pattern: 'LOJA X', categoryId: 'c-lazer', sourceApp: 'com.nu.production' }),
    ];
    expect(
      categorize(
        { type: 'expense', merchantNormalized: 'LOJA X', sourceApp: 'com.nu.production' },
        ctx({ rules }),
      ).ruleId,
    ).toBe('app');
    expect(
      categorize(
        { type: 'expense', merchantNormalized: 'LOJA X', sourceApp: 'com.bradesco' },
        ctx({ rules }),
      ).ruleId,
    ).toBe('gen');
  });

  it('2. regra "contém" (0,90), padrão mais longo vence', () => {
    const rules = [
      rule({ id: 'a', matchType: 'merchant_contains', pattern: 'POSTO', categoryId: 'c-transp' }),
      rule({
        id: 'b',
        matchType: 'merchant_contains',
        pattern: 'POSTO SHELL',
        categoryId: 'c-lazer',
      }),
    ];
    const r = categorize(
      { type: 'expense', merchantNormalized: 'AUTO POSTO SHELL CENTRO' },
      ctx({ rules }),
    );
    expect(r).toMatchObject({ ruleId: 'b', confidence: 0.9, source: 'rule_contains' });
  });

  it('regra de descrição usa texto normalizado e palavra inteira', () => {
    const rules = [
      rule({
        id: 'd',
        matchType: 'description_contains',
        pattern: 'ALUGUEL',
        categoryId: 'c-custom',
      }),
    ];
    expect(
      categorize(
        { type: 'expense', merchantNormalized: null, description: 'Aluguel dezembro' },
        ctx({ rules }),
      ).categoryId,
    ).toBe('c-custom');
    expect(
      categorize(
        { type: 'expense', merchantNormalized: null, description: 'Alugueleiro' },
        ctx({ rules }),
      ).categoryId,
    ).toBeNull();
  });

  it('3. histórico ≥ 2 confirmações sem conflito → 0,85', () => {
    const r = categorize(
      { type: 'expense', merchantNormalized: 'PADARIA DO ZE' },
      ctx({
        history: [{ merchantNormalized: 'PADARIA DO ZE', categoryId: 'c-mercado', count: 2 }],
      }),
    );
    expect(r).toMatchObject({ categoryId: 'c-mercado', confidence: 0.85, source: 'history' });
  });

  it('histórico com 1 confirmação só não basta', () => {
    const r = categorize(
      { type: 'expense', merchantNormalized: 'PADARIA DO ZE' },
      ctx({
        history: [{ merchantNormalized: 'PADARIA DO ZE', categoryId: 'c-mercado', count: 1 }],
      }),
    );
    // cai no dicionário do sistema ("PADARIA" → alimentação fora)
    expect(r).toMatchObject({ categoryId: 'c-fora', source: 'system_pattern' });
  });

  it('histórico com conflito: maioria → 0,70; empate → não decide', () => {
    const conflict = categorize(
      { type: 'expense', merchantNormalized: 'LOJA Y' },
      ctx({
        history: [
          { merchantNormalized: 'LOJA Y', categoryId: 'c-mercado', count: 3 },
          { merchantNormalized: 'LOJA Y', categoryId: 'c-lazer', count: 1 },
        ],
      }),
    );
    expect(conflict).toMatchObject({ categoryId: 'c-mercado', confidence: 0.7 });

    const tie = categorize(
      { type: 'expense', merchantNormalized: 'LOJA Y' },
      ctx({
        history: [
          { merchantNormalized: 'LOJA Y', categoryId: 'c-mercado', count: 2 },
          { merchantNormalized: 'LOJA Y', categoryId: 'c-lazer', count: 2 },
        ],
      }),
    );
    expect(tie.source).toBe('none');
  });

  it('4. dicionário do sistema por palavra inteira', () => {
    expect(categorize({ type: 'expense', merchantNormalized: 'IFOOD' }, ctx())).toMatchObject({
      categoryId: 'c-fora',
      confidence: 0.75,
      source: 'system_pattern',
    });
    expect(categorize({ type: 'expense', merchantNormalized: 'UBER TRIP' }, ctx()).categoryId).toBe(
      'c-transp',
    );
    // "UBERLANDIA" não é Uber
    expect(
      categorize({ type: 'expense', merchantNormalized: 'LOJA UBERLANDIA' }, ctx()).source,
    ).toBe('none');
  });

  it('padrão de maior confiança vence (marca > termo genérico)', () => {
    const r = categorize({ type: 'expense', merchantNormalized: 'CARREFOUR POSTO' }, ctx());
    expect(r.categoryId).toBe('c-mercado');
  });

  it('respeita o tipo: receita só recebe categoria de receita', () => {
    expect(
      categorize({ type: 'income', merchantNormalized: 'SALARIO EMPRESA X' }, ctx()).categoryId,
    ).toBe('c-salario');
    expect(categorize({ type: 'income', merchantNormalized: 'IFOOD' }, ctx()).source).toBe('none');
    const rules = [rule({ id: 'r', pattern: 'IFOOD', categoryId: 'c-salario' })];
    expect(
      categorize({ type: 'expense', merchantNormalized: 'IFOOD' }, ctx({ rules })).source,
    ).toBe('system_pattern');
  });

  it('transferência nunca é categorizada', () => {
    expect(categorize({ type: 'transfer', merchantNormalized: 'IFOOD' }, ctx()).source).toBe(
      'none',
    );
  });

  it('ignora regras inativas e categorias arquivadas', () => {
    const rules = [
      rule({ id: 'off', pattern: 'LOJA Z', categoryId: 'c-mercado', active: false }),
      rule({ id: 'arch', pattern: 'LOJA Z', categoryId: 'c-arch' }),
    ];
    expect(
      categorize({ type: 'expense', merchantNormalized: 'LOJA Z' }, ctx({ rules })).source,
    ).toBe('none');
  });

  it('sem estabelecimento nem descrição → nenhuma', () => {
    expect(categorize({ type: 'expense', merchantNormalized: null }, ctx())).toMatchObject({
      categoryId: null,
      confidence: 0,
    });
  });

  it('nunca altera os dados da transação', () => {
    const input = Object.freeze({
      type: 'expense' as const,
      merchantNormalized: 'IFOOD',
      description: 'x',
    });
    expect(() => categorize(input, ctx())).not.toThrow();
  });
});

describe('auxiliares', () => {
  it('kindMatchesType', () => {
    expect(kindMatchesType('variable', 'expense')).toBe(true);
    expect(kindMatchesType('fixed', 'expense')).toBe(true);
    expect(kindMatchesType('income', 'expense')).toBe(false);
    expect(kindMatchesType('income', 'income')).toBe(true);
    expect(kindMatchesType('variable', 'transfer')).toBe(false);
  });
  it('containsWord', () => {
    expect(containsWord('AUTO POSTO SHELL', 'POSTO SHELL')).toBe(true);
    expect(containsWord('POSTOS', 'POSTO')).toBe(false);
    expect(containsWord('X', '')).toBe(false);
  });
  it('looksLikeTransfer', () => {
    expect(looksLikeTransfer('Pagamento de fatura')).toBe(true);
    expect(looksLikeTransfer('PGTO FATURA NUBANK')).toBe(true);
    expect(looksLikeTransfer('Resgate CDB')).toBe(true);
    expect(looksLikeTransfer('Supermercado')).toBe(false);
  });
});

describe('decideConfirmation', () => {
  const hi = {
    categoryId: 'c',
    confidence: 0.99,
    source: 'rule_exact' as const,
    ruleId: 'r',
    reason: '',
  };
  const mid = { ...hi, confidence: 0.7, source: 'history' as const };
  const low = { ...hi, confidence: 0.3 };
  const none = {
    categoryId: null,
    confidence: 0,
    source: 'none' as const,
    ruleId: null,
    reason: '',
  };
  const tx = { type: 'expense' as const, amountCents: 5000 };

  it('confiança ≥ 0,85 → confirmado automaticamente', () => {
    expect(decideConfirmation(hi, tx)).toMatchObject({
      confirmationStatus: 'confirmed',
      categorizationStatus: 'auto',
      categoryId: 'c',
    });
  });
  it('0,85 exato também confirma', () => {
    expect(decideConfirmation({ ...hi, confidence: 0.85 }, tx).confirmationStatus).toBe(
      'confirmed',
    );
  });
  it('entre 0,50 e 0,85 → revisão com sugestão', () => {
    expect(decideConfirmation(mid, tx)).toMatchObject({
      confirmationStatus: 'pending_review',
      categorizationStatus: 'suggested',
      categoryId: 'c',
      reviewReason: 'low_confidence',
    });
  });
  it('abaixo de 0,50 → revisão sem sugestão', () => {
    expect(decideConfirmation(low, tx)).toMatchObject({
      categoryId: null,
      categorizationStatus: 'uncategorized',
      reviewReason: 'no_category',
    });
    expect(decideConfirmation(none, tx).confirmationStatus).toBe('pending_review');
  });
  it('revisar tudo', () => {
    expect(decideConfirmation(hi, tx, { ...DEFAULT_POLICY, reviewAll: true })).toMatchObject({
      confirmationStatus: 'pending_review',
      categorizationStatus: 'suggested',
      reviewReason: 'review_all',
    });
  });
  it('revisar acima de R$ X (estritamente acima)', () => {
    const policy = { ...DEFAULT_POLICY, reviewAboveCents: 5000 };
    expect(decideConfirmation(hi, tx, policy).confirmationStatus).toBe('confirmed');
    expect(decideConfirmation(hi, { ...tx, amountCents: 5001 }, policy).reviewReason).toBe(
      'above_limit',
    );
  });
  it('sem valor sempre vai para revisão', () => {
    expect(decideConfirmation(hi, { type: 'expense', amountCents: null }).reviewReason).toBe(
      'missing_amount',
    );
  });
  it('limiar configurável', () => {
    expect(
      decideConfirmation(mid, tx, { ...DEFAULT_POLICY, autoConfirmMinConfidence: 0.7 })
        .confirmationStatus,
    ).toBe('confirmed');
  });
  it('transferência: sem categoria, confirmada salvo política', () => {
    expect(decideConfirmation(none, { type: 'transfer', amountCents: 100 })).toMatchObject({
      confirmationStatus: 'confirmed',
      categoryId: null,
    });
    expect(
      decideConfirmation(
        none,
        { type: 'transfer', amountCents: 100 },
        { ...DEFAULT_POLICY, reviewAll: true },
      ).confirmationStatus,
    ).toBe('pending_review');
  });
});
