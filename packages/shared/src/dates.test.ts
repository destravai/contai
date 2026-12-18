import { describe, expect, it } from 'vitest';
import {
  addMonths,
  compareLocalDate,
  daysInMonth,
  dayOfMonth,
  formatDateBR,
  formatMonthBR,
  isValidLocalDate,
  localDateOf,
  monthBounds,
  monthOf,
  monthOfInstant,
  timeContext,
  noonInstant,
  formatDayLabelBR,
} from './dates';

describe('localDateOf / monthOfInstant', () => {
  it('usa o fuso de São Paulo e não o UTC', () => {
    // 01/01/2027 01:30 UTC ainda é 31/12/2026 22:30 em São Paulo
    const instant = new Date('2027-01-01T01:30:00Z');
    expect(localDateOf(instant)).toBe('2026-12-31');
    expect(monthOfInstant(instant)).toBe('2026-12');
  });

  it('meia-noite local já pertence ao novo dia', () => {
    expect(localDateOf(new Date('2026-12-01T03:00:00Z'))).toBe('2026-12-01');
  });
});

describe('monthBounds', () => {
  it('retorna os instantes de início e fim do mês em São Paulo', () => {
    const { start, endExclusive } = monthBounds('2026-12');
    expect(start.toISOString()).toBe('2026-12-01T03:00:00.000Z');
    expect(endExclusive.toISOString()).toBe('2027-01-01T03:00:00.000Z');
  });
});

describe('aritmética de meses', () => {
  it('daysInMonth considera ano bissexto', () => {
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('2027-02')).toBe(28);
    expect(daysInMonth('2026-12')).toBe(31);
  });

  it('addMonths cruza o ano', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-05', -17)).toBe('2024-12');
  });

  it('monthOf e dayOfMonth de uma data local', () => {
    expect(monthOf('2026-12-19')).toBe('2026-12');
    expect(dayOfMonth('2026-12-19')).toBe(19);
  });

  it('compara datas locais', () => {
    expect(compareLocalDate('2026-12-01', '2026-12-02')).toBeLessThan(0);
    expect(compareLocalDate('2026-12-02', '2026-12-02')).toBe(0);
  });

  it('valida datas locais', () => {
    expect(isValidLocalDate('2026-02-29')).toBe(false);
    expect(isValidLocalDate('2028-02-29')).toBe(true);
    expect(isValidLocalDate('2026-13-01')).toBe(false);
    expect(isValidLocalDate('19/12/2026')).toBe(false);
  });
});

describe('timeContext', () => {
  it('meio do mês: dias decorridos e restantes incluem hoje', () => {
    expect(timeContext('2026-12', '2026-12-19')).toEqual({
      phase: 'current',
      daysInMonth: 31,
      daysElapsed: 19,
      daysRemaining: 13,
    });
  });

  it('último dia do mês', () => {
    expect(timeContext('2026-12', '2026-12-31')).toMatchObject({
      daysElapsed: 31,
      daysRemaining: 1,
    });
  });

  it('mês passado', () => {
    expect(timeContext('2026-11', '2026-12-19')).toEqual({
      phase: 'past',
      daysInMonth: 30,
      daysElapsed: 30,
      daysRemaining: 0,
    });
  });

  it('mês futuro', () => {
    expect(timeContext('2027-01', '2026-12-19')).toEqual({
      phase: 'future',
      daysInMonth: 31,
      daysElapsed: 0,
      daysRemaining: 31,
    });
  });
});

describe('formatação pt-BR', () => {
  it('DD/MM/AAAA', () => {
    expect(formatDateBR('2026-12-05')).toBe('05/12/2026');
    expect(formatDateBR(new Date('2027-01-01T01:30:00Z'))).toBe('31/12/2026');
  });

  it('nome do mês', () => {
    expect(formatMonthBR('2026-12')).toBe('dezembro de 2026');
  });
});

describe('noonInstant / formatDayLabelBR', () => {
  it('meio-dia em São Paulo', () => {
    expect(noonInstant('2026-12-10')).toBe('2026-12-10T15:00:00.000Z');
    expect(localDateOf(new Date(noonInstant('2026-01-01')))).toBe('2026-01-01');
  });
  it('rótulos de dia', () => {
    expect(formatDayLabelBR('2026-12-18', '2026-12-18')).toBe('Hoje');
    expect(formatDayLabelBR('2026-12-17', '2026-12-18')).toBe('Ontem');
    expect(formatDayLabelBR('2026-12-16', '2026-12-18')).toBe('Quarta, 16/12');
    expect(formatDayLabelBR('2025-12-31', '2026-01-02')).toBe('Quarta, 31/12/2025');
    expect(formatDayLabelBR('2026-01-01', '2026-01-02')).toBe('Ontem');
  });
});
