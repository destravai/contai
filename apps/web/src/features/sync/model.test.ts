import { describe, expect, it } from 'vitest';
import { formatWhen, statusLine } from './model';

const NOW = new Date('2026-12-18T17:30:00Z'); // 14:30 em São Paulo

describe('formatWhen', () => {
  it('usa hoje/ontem e o fuso de São Paulo', () => {
    expect(formatWhen(new Date('2026-12-18T12:05:00Z'), NOW)).toBe('hoje às 09:05');
    expect(formatWhen(new Date('2026-12-18T02:00:00Z'), NOW)).toBe('ontem às 23:00');
    expect(formatWhen(new Date('2026-12-10T21:00:00Z'), NOW)).toBe('10/12 às 18:00');
    expect(formatWhen(new Date('2025-12-10T21:00:00Z'), NOW)).toBe('10/12/2025 às 18:00');
  });
});

describe('statusLine', () => {
  const dataAt = new Date('2026-12-18T17:02:00Z');
  it('sem conexão mostra a idade dos dados e as pendências', () => {
    expect(
      statusLine({
        online: false,
        counts: { pending: 2, failed: 0 },
        flushing: false,
        dataAt,
        now: NOW,
      }),
    ).toEqual({
      tone: 'offline',
      text: 'Sem conexão · dados de hoje às 14:02 · 2 alterações aguardando envio',
    });
    expect(
      statusLine({
        online: false,
        counts: { pending: 0, failed: 0 },
        flushing: false,
        dataAt: null,
      }),
    ).toEqual({ tone: 'offline', text: 'Sem conexão' });
  });

  it('com conexão: recusas primeiro, depois envio; nada quando está em dia', () => {
    expect(
      statusLine({ online: true, counts: { pending: 1, failed: 1 }, flushing: false, dataAt }),
    ).toEqual({ tone: 'failed', text: '1 alteração não foi aceita' });
    expect(
      statusLine({ online: true, counts: { pending: 3, failed: 0 }, flushing: true, dataAt }),
    ).toEqual({ tone: 'sending', text: 'Enviando 3 alterações…' });
    expect(
      statusLine({ online: true, counts: { pending: 0, failed: 0 }, flushing: false, dataAt }),
    ).toBeNull();
  });
});
