import { describe, expect, it } from 'vitest';
import { foldText, normalizeMerchant, normalizeText } from './normalize';

describe('normalizeMerchant', () => {
  it.each([
    ['iFood *Restaurante', 'IFOOD RESTAURANTE'],
    ['IFD*IFOOD', 'IFOOD'],
    ['PAG*PadariaPaoQuente', 'PADARIAPAOQUENTE'],
    ['MP *LOJADOZE', 'LOJADOZE'],
    ['MERCADOPAGO*ACAI DO BAIRRO', 'ACAI DO BAIRRO'],
    ['EC *SORVETERIA', 'SORVETERIA'],
    ['UBER *TRIP SAO PAULO BR', 'UBER TRIP'],
    ['Padaria São João Ltda 12.345.678/0001-90', 'PADARIA SAO JOAO LTDA'],
    ['DROGASIL 1234 SP', 'DROGASIL'],
    ['Compra Cartao Deb Supermercado Dia 12/12', 'SUPERMERCADO DIA'],
    ['PIX ENVIADO Maria Souza', 'MARIA SOUZA'],
    ['  Açougue   Bom-Preço  ', 'ACOUGUE BOM PRECO'],
    ['NETFLIX.COM', 'NETFLIX COM'],
    ['POSTO IPIRANGA RIO DE JANEIRO RJ', 'POSTO IPIRANGA'],
  ])('%s → %s', (raw, expected) => {
    expect(normalizeMerchant(raw)).toBe(expected);
  });

  it('mantém o primeiro token mesmo numérico (ex.: 99APP)', () => {
    expect(normalizeMerchant('99 Taxi')).toBe('99 TAXI');
  });

  it('não remove "PAG" sem asterisco (faz parte do nome)', () => {
    expect(normalizeMerchant('Pague Menos')).toBe('PAGUE MENOS');
  });

  it('não reduz a cidade quando ela é o único nome', () => {
    expect(normalizeMerchant('São Paulo')).toBe('SAO PAULO');
  });

  it('retorna null quando não sobra nada identificável', () => {
    expect(normalizeMerchant('')).toBeNull();
    expect(normalizeMerchant(null)).toBeNull();
    expect(normalizeMerchant('***')).toBeNull();
    expect(normalizeMerchant('123456')).toBeNull();
  });

  it('é idempotente', () => {
    const once = normalizeMerchant('UBER *TRIP SAO PAULO BR')!;
    expect(normalizeMerchant(once)).toBe(once);
  });

  it('limita a 120 caracteres', () => {
    expect(normalizeMerchant('A'.repeat(300))!.length).toBe(120);
  });
});

describe('normalizeText / foldText', () => {
  it('remove acentos e pontuação', () => {
    expect(foldText('Ação')).toBe('ACAO');
    expect(normalizeText('Pagamento de fatura - cartão')).toBe('PAGAMENTO DE FATURA CARTAO');
    expect(normalizeText(null)).toBe('');
  });
});
