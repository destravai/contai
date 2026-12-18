import { describe, expect, it } from 'vitest';
import type { CaptureSuggestion } from '@contai/capture-parser';
import type { NativeCapture } from '../../native/notificationCapture';
import { initialForm, parseStatusFor, suggestionFor, toReviewed, validateReview } from './model';

const capture = (text: string, title = 'Bradesco'): NativeCapture => ({
  id: 'f'.repeat(64),
  packageName: 'com.bradesco',
  postedAt: Date.parse('2026-12-18T15:30:00Z'),
  title,
  text,
  capturedAt: Date.parse('2026-12-18T15:30:01Z'),
});

describe('revisão de capturas', () => {
  it('pré-preenche só o valor único em R$ e deixa o estabelecimento em branco', () => {
    const s = suggestionFor(capture('Compra aprovada no cartão final 1234 de R$ 45,90'));
    const f = initialForm(s);
    expect(f.amountCents).toBe(4590);
    expect(f.type).toBe('expense');
    expect(f.merchant).toBe('');
    expect(f.categoryId).toBe('');
  });

  it('com vários valores não escolhe nenhum: o usuário decide', () => {
    const s = suggestionFor(capture('Pix de R$ 100,00 enviado. Saldo R$ 2.300,00'));
    expect(initialForm(s).amountCents).toBe(0);
    expect(s.amountOptions).toEqual([10000, 230000]);
    expect(validateReview(initialForm(s)).amount).toBeTruthy();
  });

  it('exige tipo e valor positivo', () => {
    const e = validateReview({
      type: '',
      amountCents: 0,
      merchant: '',
      paymentMethod: '',
      categoryId: '',
    });
    expect(e.type).toBeTruthy();
    expect(e.amount).toBeTruthy();
  });

  it('marca parsed só quando o padrão calibrado foi mantido', () => {
    const parsed = {
      status: 'parsed',
      amountCents: 1000,
      type: 'expense',
      parserVersion: 2,
    } as CaptureSuggestion;
    const base = { merchant: '', paymentMethod: '', categoryId: '' } as const;
    expect(parseStatusFor(parsed, { ...base, type: 'expense', amountCents: 1000 })).toBe('parsed');
    expect(parseStatusFor(parsed, { ...base, type: 'income', amountCents: 1000 })).toBe('partial');
    expect(parseStatusFor(parsed, { ...base, type: 'expense', amountCents: 999 })).toBe('unparsed');
    const partial = { ...parsed, status: 'partial' } as CaptureSuggestion;
    expect(parseStatusFor(partial, { ...base, type: 'expense', amountCents: 1000 })).toBe(
      'partial',
    );
  });

  it('monta só campos estruturados, com estabelecimento normalizado', () => {
    const c = capture('Compra de R$ 12,00 no débito');
    const s = suggestionFor(c);
    const r = toReviewed(c, s, { ...initialForm(s), merchant: '  Padaria São João ' });
    expect(r).toMatchObject({
      type: 'expense',
      amountCents: 1200,
      merchant: 'Padaria São João',
      merchantNormalized: 'PADARIA SAO JOAO',
      paymentMethod: 'debit',
      categoryId: null,
      parseStatus: 'partial',
    });
  });

  it('recusa montar revisão incompleta', () => {
    const c = capture('Pagamento realizado');
    const s = suggestionFor(c);
    expect(() => toReviewed(c, s, initialForm(s))).toThrow();
  });
});
