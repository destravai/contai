import { describe, expect, it } from 'vitest';
import type { BudgetProposal } from '@contai/finance-engine';
import {
  deltaRatio,
  initialEdits,
  lastClosableMonth,
  parseClosingMonth,
  proposalTotals,
} from './model';

const proposal: BudgetProposal = {
  month: '2027-01',
  lines: [
    { categoryId: 'a', basisCents: 103_333, proposedCents: 104_000, currentLimitCents: 100_000 },
    { categoryId: 'b', basisCents: 20_000, proposedCents: 20_000, currentLimitCents: 0 },
  ],
  totalCents: 124_000,
  plannedIncomeCents: 600_000,
  plannedFixedCents: 300_000,
  plannedBalanceCents: 176_000,
  scaled: false,
};

describe('fechamento: modelo da tela', () => {
  it('mês fechável é sempre anterior ao atual', () => {
    expect(lastClosableMonth('2026-12-18')).toBe('2026-11');
    expect(lastClosableMonth('2027-01-01')).toBe('2026-12');
    expect(parseClosingMonth(null, '2026-12-18')).toBe('2026-11');
    expect(parseClosingMonth('2026-12', '2026-12-18')).toBe('2026-11');
    expect(parseClosingMonth('2026-08', '2026-12-18')).toBe('2026-08');
    expect(parseClosingMonth('2026-13', '2026-12-18')).toBe('2026-11');
  });

  it('saldo planejado acompanha a edição', () => {
    const edits = initialEdits(proposal);
    expect(proposalTotals(proposal, edits)).toEqual({
      totalCents: 124_000,
      plannedBalanceCents: 176_000,
    });
    expect(proposalTotals(proposal, { ...edits, a: 300_000 })).toEqual({
      totalCents: 320_000,
      plannedBalanceCents: -20_000,
    });
  });

  it('variação contra o mês anterior', () => {
    expect(deltaRatio(120, 100)).toBeCloseTo(0.2);
    expect(deltaRatio(-50, -100)).toBeCloseTo(0.5);
    expect(deltaRatio(10, 0)).toBeNull();
    expect(deltaRatio(10, null)).toBeNull();
  });
});
