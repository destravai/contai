import { describe, expect, it } from 'vitest';
import { assertCents, centsFromDigits, formatBRL, parseBRL, ratio, sumCents } from './money';

const NBSP = '\u00a0';

describe('formatBRL', () => {
  it('formata centavos em reais pt-BR', () => {
    expect(formatBRL(123456)).toBe(`R$${NBSP}1.234,56`);
    expect(formatBRL(0)).toBe(`R$${NBSP}0,00`);
    expect(formatBRL(5)).toBe(`R$${NBSP}0,05`);
  });

  it('formata negativos com sinal', () => {
    expect(formatBRL(-2500)).toBe(`-R$${NBSP}25,00`);
  });

  it('pode exibir sinal positivo explícito', () => {
    expect(formatBRL(2500, { signDisplay: 'always' })).toBe(`+R$${NBSP}25,00`);
  });

  it('formato compacto sem centavos', () => {
    expect(formatBRL(123456, { withCents: false })).toBe(`R$${NBSP}1.235`);
  });
});

describe('parseBRL', () => {
  it.each([
    ['1.234,56', 123456],
    ['R$ 1.234,56', 123456],
    ['12,5', 1250],
    ['12', 1200],
    ['0,99', 99],
    ['  7,00 ', 700],
    ['-3,40', -340],
    ['1234.56', 123456],
  ])('interpreta %s', (input, expected) => {
    expect(parseBRL(input)).toBe(expected);
  });

  it.each(['', 'abc', '1,2,3', '12,345', 'R$'])('rejeita %s', (input) => {
    expect(parseBRL(input)).toBeNull();
  });
});

describe('centsFromDigits', () => {
  it('constrói o valor da direita para a esquerda', () => {
    expect(centsFromDigits('')).toBe(0);
    expect(centsFromDigits('5')).toBe(5);
    expect(centsFromDigits('1234')).toBe(1234);
    expect(centsFromDigits('00012')).toBe(12);
  });

  it('ignora não dígitos', () => {
    expect(centsFromDigits('R$ 1.2a3')).toBe(123);
  });
});

describe('helpers', () => {
  it('sumCents soma inteiros', () => {
    expect(sumCents([10, 20, 30])).toBe(60);
    expect(sumCents([])).toBe(0);
  });

  it('assertCents rejeita frações', () => {
    expect(() => assertCents(1.5)).toThrow();
    expect(() => assertCents(Number.NaN)).toThrow();
    expect(assertCents(10)).toBe(10);
  });

  it('ratio retorna null quando o denominador é zero', () => {
    expect(ratio(50, 0)).toBeNull();
    expect(ratio(75, 100)).toBe(0.75);
  });
});
