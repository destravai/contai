import { describe, expect, it } from 'vitest';
import {
  centsToCsvNumber,
  csvField,
  CSV_HEADER,
  deleteConfirmationMatches,
  exportFileName,
  transactionsCsv,
  type ExportData,
  type ExportTransaction,
} from './export';

const tx = (over: Partial<ExportTransaction>): ExportTransaction => ({
  id: 'a',
  occurred_at: '2026-12-18T15:00:00Z',
  type: 'expense',
  amount_cents: 4590,
  merchant_raw: null,
  merchant_normalized: null,
  description: null,
  category_id: null,
  subcategory_id: null,
  payment_method: null,
  account_id: null,
  person_id: null,
  source: 'manual',
  confirmation_status: 'confirmed',
  notes: null,
  notes_enc: null,
  deleted_at: null,
  ...over,
});

const data = (lancamentos: ExportTransaction[]): ExportData => ({
  formato: 'contai-exportacao-v1',
  gerado_em: '2026-12-19T12:00:00Z',
  lancamentos,
  categorias: [{ id: 'c1', name: 'Mercado' }],
  subcategorias: [{ id: 's1', name: 'Feira' }],
  contas: [{ id: 'k1', nickname: 'Nubank' }],
  pessoas: [{ id: 'p1', name: 'Ana' }],
});

const body = (csv: string) =>
  csv
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split('\r\n');

describe('valores no CSV', () => {
  it('usa vírgula decimal, sem milhar e sem R$', () => {
    expect(centsToCsvNumber(4590)).toBe('45,90');
    expect(centsToCsvNumber(123456789)).toBe('1234567,89');
    expect(centsToCsvNumber(5)).toBe('0,05');
    expect(centsToCsvNumber(0)).toBe('0,00');
    expect(centsToCsvNumber(-1050)).toBe('-10,50');
    expect(centsToCsvNumber(null)).toBe('');
  });
});

describe('campos de texto no CSV', () => {
  it('protege separador, aspas e quebra de linha', () => {
    expect(csvField('Pão; leite')).toBe('"Pão; leite"');
    expect(csvField('Loja "Boa"')).toBe('"Loja ""Boa"""');
    expect(csvField('linha 1\nlinha 2')).toBe('"linha 1\nlinha 2"');
    expect(csvField(null)).toBe('');
  });

  it('impede que a planilha execute fórmulas', () => {
    expect(csvField('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvField('+55 11')).toBe("'+55 11");
    expect(csvField('-desconto')).toBe("'-desconto");
    expect(csvField('@soma')).toBe("'@soma");
  });
});

describe('CSV de lançamentos', () => {
  it('traz cabeçalho em pt-BR, BOM e nomes no lugar de ids', () => {
    const csv = transactionsCsv(
      data([
        tx({
          merchant_normalized: 'Feira do Bairro',
          category_id: 'c1',
          subcategory_id: 's1',
          payment_method: 'pix',
          account_id: 'k1',
          person_id: 'p1',
          source: 'capture',
          notes: 'para o almoço',
        }),
      ]),
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const [header, line] = body(csv);
    expect(header).toBe(CSV_HEADER.join(';'));
    expect(line).toBe(
      '18/12/2026;Despesa;45,90;Feira do Bairro;;Mercado;Feira;Pix;Nubank;Ana;Notificação;Confirmado;para o almoço',
    );
  });

  it('usa a data de São Paulo, ordena por data e deixa de fora os excluídos', () => {
    const lines = body(
      transactionsCsv(
        data([
          tx({
            id: 'b',
            occurred_at: '2026-12-20T12:00:00Z',
            type: 'income',
            amount_cents: 100000,
          }),
          tx({ id: 'c', deleted_at: '2026-12-19T00:00:00Z' }),
          tx({ id: 'a', occurred_at: '2026-12-01T02:00:00Z' }),
        ]),
      ),
    );
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^30\/11\/2026;Despesa;45,90;/);
    expect(lines[2]).toMatch(/^20\/12\/2026;Receita;1000,00;/);
  });

  it('valor pendente fica vazio, sem inventar', () => {
    const [, line] = body(
      transactionsCsv(data([tx({ amount_cents: null, confirmation_status: 'pending_review' })])),
    );
    expect(line).toBe('18/12/2026;Despesa;;;;;;;;;Manual;Para revisar;');
  });

  it('observação protegida só sai aberta se foi decifrada no aparelho', () => {
    const t = tx({ notes_enc: 'v1.xxxxxxxxxxxxxxxxxxxxxxxx' });
    expect(body(transactionsCsv(data([t])))[1]).toMatch(/;\[protegida\]$/);
    expect(body(transactionsCsv(data([t]), new Map([['a', 'presente; Bia']])))[1]).toMatch(
      /;"presente; Bia"$/,
    );
  });
});

describe('nome do arquivo e confirmação da exclusão', () => {
  it('nome do arquivo usa a data de São Paulo', () => {
    expect(exportFileName(new Date('2026-12-20T02:00:00Z'), 'json')).toBe(
      'contai-dados-2026-12-19.json',
    );
    expect(exportFileName(new Date('2026-12-20T12:00:00Z'), 'csv')).toBe(
      'contai-lancamentos-2026-12-20.csv',
    );
  });

  it('exige a frase exata, tolerando caixa e espaços', () => {
    expect(deleteConfirmationMatches('excluir  minha conta ')).toBe(true);
    expect(deleteConfirmationMatches('EXCLUIR')).toBe(false);
    expect(deleteConfirmationMatches('')).toBe(false);
  });
});
