import { describe, expect, it } from 'vitest';
import type { TransactionRow } from '../../lib/db-types';
import { buildSave, type TransactionInput } from './api';

const base: TransactionRow = {
  id: 't1',
  type: 'expense',
  amount_cents: 5000,
  category_id: 'c1',
  occurred_on: '2026-12-10',
  occurred_at: '2026-12-10T13:42:00.000Z',
  occurred_at_precision: 'exact',
  confirmation_status: 'confirmed',
  deleted_at: null,
  planned_item_id: null,
  institution_id: null,
  merchant_raw: 'Padaria',
  merchant_normalized: 'PADARIA',
  description: null,
  payment_method: 'pix',
  person_id: null,
  source: 'manual',
  source_app: null,
  categorization_status: 'user_confirmed',
  categorization_confidence: 1,
  possible_duplicate_of: null,
  notes: null,
  import_batch_id: null,
  created_at: '2026-12-10T13:42:00.000Z',
  updated_at: '2026-12-10T13:42:00.000Z',
};

const input = (p: Partial<TransactionInput>): TransactionInput => ({
  id: 't1',
  clientId: 'c',
  type: 'expense',
  amountCents: 5000,
  date: '2026-12-10',
  merchant: 'Padaria',
  notes: '',
  categoryId: 'c1',
  paymentMethod: 'pix',
  personId: null,
  plannedItemId: null,
  ...p,
});

const NOW = new Date('2026-12-18T15:00:00Z');

describe('buildSave', () => {
  it('na edição envia só o que mudou e mantém o horário original', () => {
    expect(buildSave(input({ amountCents: 6500 }), base, 'h1', NOW)).toEqual({
      kind: 'update',
      id: 't1',
      patch: { amount_cents: 6500 },
    });
  });

  it('trocar a data recalcula o horário (meio-dia, só data)', () => {
    const r = buildSave(input({ date: '2026-12-11' }), base, 'h1', NOW);
    expect(r).toEqual({
      kind: 'update',
      id: 't1',
      patch: { occurred_at: '2026-12-11T15:00:00.000Z', occurred_at_precision: 'date_only' },
    });
  });

  it('sem mudanças não envia campos', () => {
    expect(buildSave(input({}), base, 'h1', NOW)).toMatchObject({ patch: {} });
  });

  it('lançamento novo leva client_id, origem manual e família', () => {
    const r = buildSave(input({ id: undefined, categoryId: null }), null, 'h1', NOW);
    expect(r).toMatchObject({
      kind: 'create',
      row: {
        client_id: 'c',
        household_id: 'h1',
        source: 'manual',
        confirmation_status: 'pending_review',
        categorization_status: 'uncategorized',
      },
    });
  });

  it('com proteção, grava só o texto cifrado e apaga o texto claro', () => {
    const r = buildSave(
      input({ id: undefined, notes: 'segredo', notesEnc: 'v1.abc' }),
      null,
      'h1',
      NOW,
    );
    expect(r).toMatchObject({ kind: 'create', row: { notes: null, notes_enc: 'v1.abc' } });
  });

  it('com proteção e observação igual, não reenvia nada', () => {
    const r = buildSave(input({ notesEnc: 'v1.old' }), { ...base, notes_enc: 'v1.old' }, 'h1', NOW);
    expect(r).toMatchObject({ patch: {} });
  });

  it('sem proteção não mexe em notes_enc', () => {
    const r = buildSave(input({ notes: 'oi' }), base, 'h1', NOW);
    expect(r).toEqual({ kind: 'update', id: 't1', patch: { notes: 'oi' } });
  });
});
