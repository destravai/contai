import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICY } from '@contai/categorization';
import type { CategoryRow, TransactionRow } from '../../lib/db-types';
import {
  buildCategorizeContext,
  buildImportRows,
  groupByDay,
  listTotals,
  policyFromRow,
  reviewSentence,
  searchTerm,
  sortForPicking,
  summarizeImport,
  toPayload,
  transactionTitle,
} from './model';

const cat = (id: string, slug: string | null, kind: CategoryRow['kind']): CategoryRow => ({
  id,
  household_id: null,
  slug,
  name: id,
  kind,
  icon: 'tag',
  color: '#000',
  sort_order: 0,
});
const categories = [
  cat('fora', 'alimentacao-fora', 'variable'),
  cat('mercado', 'mercado', 'variable'),
  cat('salario', 'salario', 'income'),
];

function tx(p: Partial<TransactionRow>): TransactionRow {
  return {
    id: 'x',
    type: 'expense',
    amount_cents: 100,
    category_id: null,
    occurred_on: '2026-12-10',
    occurred_at: '2026-12-10T15:00:00Z',
    occurred_at_precision: 'exact',
    confirmation_status: 'confirmed',
    deleted_at: null,
    planned_item_id: null,
    institution_id: null,
    merchant_raw: null,
    merchant_normalized: null,
    description: null,
    payment_method: null,
    person_id: null,
    source: 'manual',
    source_app: null,
    categorization_status: 'user_confirmed',
    categorization_confidence: 1,
    possible_duplicate_of: null,
    notes: null,
    import_batch_id: null,
    created_at: '2026-12-10T15:00:00Z',
    ...p,
  };
}

describe('groupByDay / listTotals', () => {
  const rows = [
    tx({ id: 'a', occurred_on: '2026-12-09', amount_cents: 500 }),
    tx({
      id: 'b',
      occurred_on: '2026-12-10',
      amount_cents: 1000,
      occurred_at: '2026-12-10T10:00:00Z',
    }),
    tx({
      id: 'c',
      occurred_on: '2026-12-10',
      type: 'income',
      amount_cents: 3000,
      occurred_at: '2026-12-10T20:00:00Z',
    }),
    tx({
      id: 'd',
      occurred_on: '2026-12-10',
      amount_cents: 9999,
      confirmation_status: 'pending_review',
    }),
    tx({ id: 'e', occurred_on: '2026-12-10', type: 'transfer', amount_cents: 7777 }),
  ];

  it('agrupa por dia (mais recente primeiro) e soma só confirmados, sem transferências', () => {
    const groups = groupByDay(rows);
    expect(groups.map((g) => g.date)).toEqual(['2026-12-10', '2026-12-09']);
    expect(groups[0]!.netCents).toBe(2000);
    expect(groups[0]!.items[0]!.id).toBe('c');
    expect(groups[1]!.netCents).toBe(-500);
  });

  it('totais da lista', () => {
    expect(listTotals(rows)).toEqual({ incomeCents: 3000, expenseCents: 1500, pending: 1 });
  });
});

describe('textos', () => {
  it('título do lançamento', () => {
    expect(transactionTitle({ merchant_raw: ' iFood ', description: 'x', type: 'expense' })).toBe(
      'iFood',
    );
    expect(transactionTitle({ merchant_raw: null, description: 'Aluguel', type: 'expense' })).toBe(
      'Aluguel',
    );
    expect(transactionTitle({ merchant_raw: null, description: null, type: 'income' })).toBe(
      'Receita',
    );
  });

  it('frase da revisão não inventa dados ausentes', () => {
    expect(
      reviewSentence(
        { type: 'expense', merchant_raw: 'IFOOD', description: null },
        'R$ 52,90',
        '10/12/2026',
      ),
    ).toBe('Identifiquei uma despesa de R$ 52,90 em IFOOD em 10/12/2026.');
    expect(
      reviewSentence({ type: 'income', merchant_raw: null, description: null }, null, '10/12/2026'),
    ).toBe('Identifiquei uma receita sem valor informado em 10/12/2026.');
  });

  it('termo de busca seguro para o filtro or= do PostgREST', () => {
    expect(searchTerm('  ifood, (rest) ')).toBe('ifood rest');
    expect(searchTerm('a')).toBeNull();
    expect(searchTerm('%*')).toBeNull();
  });
});

describe('policyFromRow', () => {
  it('usa o padrão quando não há linha', () => {
    expect(policyFromRow(null)).toEqual(DEFAULT_POLICY);
    expect(
      policyFromRow({
        id: 'h',
        auto_confirm_min_confidence: 0.9,
        review_all: true,
        review_above_cents: 5000,
      }),
    ).toEqual({ autoConfirmMinConfidence: 0.9, reviewAll: true, reviewAboveCents: 5000 });
  });
});

describe('buildImportRows', () => {
  const ctx = buildCategorizeContext(
    categories,
    [
      {
        id: 'r1',
        match_type: 'merchant_exact',
        pattern: 'PADARIA DO ZE',
        source_app: null,
        category_id: 'mercado',
        hits: 3,
        active: true,
        created_at: '',
      },
    ],
    [],
  );
  const rows = [
    {
      line: 1,
      occurredOn: '2026-12-01',
      signedAmountCents: -800,
      description: 'PADARIA DO ZE',
      bankId: null,
    },
    {
      line: 2,
      occurredOn: '2026-12-01',
      signedAmountCents: -800,
      description: 'PADARIA DO ZE',
      bankId: null,
    },
    {
      line: 3,
      occurredOn: '2026-12-02',
      signedAmountCents: -5290,
      description: 'IFD*IFOOD',
      bankId: null,
    },
    {
      line: 4,
      occurredOn: '2026-12-05',
      signedAmountCents: 620000,
      description: 'SALARIO EMPRESA',
      bankId: 'F1',
    },
    {
      line: 5,
      occurredOn: '2026-12-06',
      signedAmountCents: -150000,
      description: 'PAGAMENTO DE FATURA',
      bankId: null,
    },
    {
      line: 6,
      occurredOn: '2026-12-07',
      signedAmountCents: -1234,
      description: 'LOJA DESCONHECIDA',
      bankId: null,
    },
  ];
  const opts = { accountKey: 'nubank', paymentMethod: 'debit' as const, personId: null };

  it('tipo pelo sinal, transferência por padrão de texto, valores sem sinal', async () => {
    const out = await buildImportRows(rows, ctx, DEFAULT_POLICY, opts);
    expect(out.map((r) => r.type)).toEqual([
      'expense',
      'expense',
      'expense',
      'income',
      'transfer',
      'expense',
    ]);
    expect(out.map((r) => r.amount_cents)).toEqual([800, 800, 5290, 620000, 150000, 1234]);
    expect(out[2]!.merchant_normalized).toBe('IFOOD');
    expect(out[2]!.merchant_raw).toBe('IFD*IFOOD');
  });

  it('categoriza e aplica a política: regra → confirmado; padrão do sistema → revisão com sugestão', async () => {
    const out = await buildImportRows(rows, ctx, DEFAULT_POLICY, opts);
    expect(out[0]).toMatchObject({
      category_id: 'mercado',
      confirmation_status: 'confirmed',
      categorization_rule_id: 'r1',
    });
    expect(out[2]).toMatchObject({
      category_id: 'fora',
      confirmation_status: 'pending_review',
      categorization_status: 'suggested',
    });
    expect(out[3]).toMatchObject({ category_id: 'salario', confirmation_status: 'pending_review' });
    expect(out[4]).toMatchObject({ category_id: null, confirmation_status: 'confirmed' });
    expect(out[5]).toMatchObject({
      category_id: null,
      confirmation_status: 'pending_review',
      reviewReason: 'no_category',
    });
  });

  it('chaves idempotentes: linhas iguais distintas, FITID usa o banco, reimportar repete', async () => {
    const a = await buildImportRows(rows, ctx, DEFAULT_POLICY, opts);
    const b = await buildImportRows(rows, ctx, DEFAULT_POLICY, opts);
    expect(a[0]!.external_id).not.toBe(a[1]!.external_id);
    expect(a[3]!.external_id).toBe('ofx:nubank:F1');
    expect(a.map((r) => r.external_id)).toEqual(b.map((r) => r.external_id));
  });

  it('opções da importação valem para todas as linhas', async () => {
    const out = await buildImportRows(rows, ctx, DEFAULT_POLICY, { ...opts, personId: 'p1' });
    expect(out.every((r) => r.payment_method === 'debit' && r.person_id === 'p1')).toBe(true);
  });

  it('resumo e payload', async () => {
    const out = await buildImportRows(rows, ctx, DEFAULT_POLICY, opts);
    expect(summarizeImport(out)).toEqual({
      count: 6,
      incomeCents: 620000,
      expenseCents: 800 + 800 + 5290 + 1234,
      transfers: 1,
      autoConfirmed: 3,
      toReview: 3,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-07',
    });
    const payload = toPayload(out)[0]!;
    expect(payload).not.toHaveProperty('line');
    expect(payload).not.toHaveProperty('reason');
    expect(payload).toHaveProperty('external_id');
  });
});

describe('sortForPicking', () => {
  it('variáveis antes das fixas, mantendo a ordem de cada grupo', () => {
    const list = [
      { id: 'f', kind: 'fixed' as const, sort_order: 1 },
      { id: 'v2', kind: 'variable' as const, sort_order: 2 },
      { id: 'v1', kind: 'variable' as const, sort_order: 1 },
    ];
    expect(sortForPicking(list).map((c) => c.id)).toEqual(['v1', 'v2', 'f']);
  });
});
