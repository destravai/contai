// Testes do MOTOR de interpretação. Os textos abaixo são exemplos construídos para exercitar as regras
// genéricas (valor em R$, palavras-chave, negadas); não representam o formato de nenhum banco.
// Padrões por banco só entram depois de calibrados com notificações reais (doc 06, §6.5).
import { describe, expect, it } from 'vitest';
import {
  amountsIn,
  CAPTURE_RULES,
  fold,
  looksFinancial,
  paymentHint,
  suggestFromCapture,
  typeHint,
  type CaptureRules,
} from './index';

const MP = 'com.mercadopago.wallet';

describe('regras embarcadas', () => {
  it('os 3 apps do catálogo estão em calibração e sem padrões inventados', () => {
    expect(CAPTURE_RULES.apps.map((a) => [a.package, a.status, a.patterns.length])).toEqual([
      ['com.bradesco', 'calibrating', 0],
      ['com.mercadopago.wallet', 'calibrating', 0],
      ['com.google.android.apps.walletnfcrel', 'calibrating', 0],
    ]);
  });
});

describe('amountsIn', () => {
  it('lê valores no formato brasileiro, sem repetir', () => {
    expect(amountsIn('Total R$ 1.234,56 de R$ 10,00; de novo R$ 10,00')).toEqual([123_456, 1_000]);
    expect(amountsIn('R$12,30')).toEqual([1_230]);
  });
  it('ignora números sem R$ e valores sem centavos ambíguos', () => {
    expect(amountsIn('Cartão final 1234, 3 parcelas')).toEqual([]);
    expect(amountsIn('R$ 0,00')).toEqual([]);
  });
});

describe('palavras-chave', () => {
  it('compara sem acento e sem caixa', () => {
    expect(fold('  TRANSFERÊNCIA   Débito ')).toBe('transferencia debito');
    expect(looksFinancial('Transferencia realizada')).toBe(true);
    expect(looksFinancial('Sua encomenda saiu para entrega')).toBe(false);
  });
  it('tipo só com indicação explícita; ambíguo fica nulo', () => {
    expect(typeHint('Você recebeu um Pix')).toBe('income');
    expect(typeHint('Compra aprovada')).toBe('expense');
    expect(typeHint('Movimentação na conta')).toBeNull();
    expect(typeHint('Você recebeu o reembolso da compra')).toBeNull();
  });
  it('forma de pagamento só quando há uma única palavra explícita', () => {
    expect(paymentHint('Pix enviado')).toBe('pix');
    expect(paymentHint('compra no crédito')).toBe('credit');
    expect(paymentHint('débito ou crédito')).toBeNull();
    expect(paymentHint('compra aprovada')).toBeNull();
  });
});

describe('suggestFromCapture', () => {
  it('app em calibração: valor único vira sugestão "partial", sem estabelecimento inventado', () => {
    const s = suggestFromCapture({
      packageName: MP,
      title: 'Compra aprovada',
      text: 'Valor R$ 45,90',
    });
    expect(s).toMatchObject({
      status: 'partial',
      discard: null,
      type: 'expense',
      amountCents: 4_590,
      amountOptions: [4_590],
      merchant: null,
      patternId: null,
    });
  });

  it('dois valores: nenhum é escolhido, o usuário decide', () => {
    const s = suggestFromCapture({
      packageName: MP,
      title: 'Pagamento',
      text: 'R$ 100,00 pagos; saldo R$ 350,00',
    });
    expect(s).toMatchObject({
      status: 'unparsed',
      amountCents: null,
      amountOptions: [10_000, 35_000],
    });
  });

  it('descarta negadas, não financeiras e apps fora do catálogo', () => {
    expect(
      suggestFromCapture({ packageName: MP, title: 'Compra negada', text: 'R$ 20,00' }).discard,
    ).toBe('declined');
    expect(
      suggestFromCapture({ packageName: MP, title: 'Pagamento não autorizado', text: null })
        .discard,
    ).toBe('declined');
    expect(
      suggestFromCapture({ packageName: MP, title: 'Novidade', text: 'Conheça o app' }).discard,
    ).toBe('not_financial');
    expect(
      suggestFromCapture({ packageName: 'com.whatsapp', title: 'Pix', text: 'R$ 1,00' }).discard,
    ).toBe('unknown_app');
  });

  it('padrão calibrado (exemplo de regra) extrai valor e estabelecimento', () => {
    const rules: CaptureRules = {
      ...CAPTURE_RULES,
      apps: [
        {
          package: 'app.exemplo',
          displayName: 'Exemplo',
          status: 'active',
          parserVersion: 3,
          patterns: [
            {
              id: 'compra',
              type: 'expense',
              paymentMethod: 'credit',
              regex: 'compra de R\\$ ?(?<amount>[\\d.]+,\\d{2}) em (?<merchant>.+?)\\.?$',
            },
          ],
        },
      ],
    };
    const s = suggestFromCapture(
      {
        packageName: 'app.exemplo',
        title: 'Aviso',
        text: 'Exemplo: compra de R$ 1.050,00 em Loja Teste.',
      },
      rules,
    );
    expect(s).toMatchObject({
      status: 'parsed',
      type: 'expense',
      amountCents: 105_000,
      merchant: 'Loja Teste',
      merchantNormalized: 'LOJA TESTE',
      paymentMethod: 'credit',
      patternId: 'compra',
      parserVersion: 3,
    });
  });

  it('regra com expressão inválida é ignorada (não quebra a revisão)', () => {
    const rules: CaptureRules = {
      ...CAPTURE_RULES,
      apps: [
        {
          package: 'app.exemplo',
          displayName: 'Exemplo',
          status: 'active',
          parserVersion: 1,
          patterns: [{ id: 'x', type: 'expense', regex: '(' }],
        },
      ],
    };
    expect(
      suggestFromCapture({ packageName: 'app.exemplo', title: 'Pix', text: 'R$ 5,00' }, rules)
        .status,
    ).toBe('partial');
  });
});
