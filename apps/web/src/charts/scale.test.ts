import { describe, expect, it } from 'vitest';
import { barPath, dayTicks, formatAxisBRL, linear, niceStep, niceTicks } from './scale';

describe('escalas', () => {
  it('passos redondos', () => {
    expect(niceStep(1000, 4)).toBe(250);
    expect(niceStep(900, 4)).toBe(250);
    expect(niceStep(7_300_000, 4)).toBe(2_000_000);
    expect(niceStep(0, 4)).toBe(1);
  });

  it('marcas incluem o zero e cobrem o domínio', () => {
    expect(niceTicks(0, 950_000)).toEqual([0, 250_000, 500_000, 750_000, 1_000_000]);
    const t = niceTicks(-120_000, 300_000);
    expect(t).toContain(0);
    expect(t[0]).toBeLessThanOrEqual(-120_000);
    expect(t.at(-1)).toBeGreaterThanOrEqual(300_000);
    expect(niceTicks(0, 0)).toEqual([0, 25, 50, 75, 100]);
  });

  it('escala linear', () => {
    const y = linear([0, 100], [200, 0]);
    expect(y(0)).toBe(200);
    expect(y(50)).toBe(100);
    expect(linear([5, 5], [0, 10])(5)).toBe(0);
  });

  it('rótulos curtos em reais', () => {
    expect(formatAxisBRL(80_000)).toBe('R$ 800');
    expect(formatAxisBRL(150_000)).toBe('R$ 1,5 mil');
    expect(formatAxisBRL(-250_000)).toBe('-R$ 2,5 mil');
    expect(formatAxisBRL(0)).toBe('R$ 0');
  });

  it('marcas de dias do mês', () => {
    expect(dayTicks(31)).toEqual([0, 7, 14, 21, 28]);
    expect(dayTicks(30)).toEqual([0, 7, 14, 21, 28]);
    expect(dayTicks(28)).toEqual([0, 7, 14, 21, 27]);
  });

  it('barra arredondada só na ponta', () => {
    expect(barPath(0, 100, 100, 10)).toBe('');
    const up = barPath(0, 100, 40, 10);
    expect(up.startsWith('M0,100V44')).toBe(true);
    const down = barPath(0, 100, 160, 10);
    expect(down.startsWith('M0,100V156')).toBe(true);
    // barra mais baixa que o raio não estoura
    expect(barPath(0, 100, 98, 10)).toContain('V100');
  });
});
