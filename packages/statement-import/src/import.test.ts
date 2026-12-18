import { describe, expect, it } from 'vitest';
import {
  decodeStatement,
  detectDelimiter,
  detectMapping,
  parseCsv,
  parseCsvRecords,
  parseOfx,
  parseSignedAmount,
  parseStatement,
  parseStatementDate,
} from './index';

describe('parseSignedAmount', () => {
  it.each([
    ['1.234,56', 123456],
    ['-1.234,56', -123456],
    ['1234.56', 123456],
    ['-12.3', -1230],
    ['R$ -12,30', -1230],
    ['R$ 1.000', 100000],
    ['(12,30)', -1230],
    ['12,30 D', -1230],
    ['12,30 C', 1230],
    ['12,30-', -1230],
    ['+5', 500],
    ['1,234.56', 123456],
    ['0,00', 0],
  ])('%s → %i', (raw, cents) => {
    expect(parseSignedAmount(raw)).toBe(cents);
  });

  it.each(['', 'abc', '12,3456', '1.2.3,4,5x', null])('inválido: %s', (raw) => {
    expect(parseSignedAmount(raw as string | null)).toBeNull();
  });
});

describe('parseStatementDate', () => {
  it.each([
    ['10/12/2026', '2026-12-10'],
    ['1/2/26', '2026-02-01'],
    ['10-12-2026', '2026-12-10'],
    ['2026-12-10', '2026-12-10'],
    ['2026-12-10T10:00:00', '2026-12-10'],
    ['20261210', '2026-12-10'],
    ['20261210120000[-3:BRT]', '2026-12-10'],
    ['20261210120000.000', '2026-12-10'],
  ])('%s → %s', (raw, date) => {
    expect(parseStatementDate(raw)).toBe(date);
  });

  it.each(['31/02/2026', '2026-13-01', 'ontem', '', '10/12'])('inválida: %s', (raw) => {
    expect(parseStatementDate(raw)).toBeNull();
  });
});

describe('decodeStatement', () => {
  it('UTF-8 (com BOM) e Windows-1252', () => {
    const utf8 = new TextEncoder().encode('\uFEFFAçúcar');
    expect(decodeStatement(utf8)).toBe('Açúcar');
    const latin1 = new Uint8Array([0x41, 0xe7, 0xfa, 0x63, 0x61, 0x72]);
    expect(decodeStatement(latin1)).toBe('Açúcar');
  });
});

const OFX_SGML = `OFXHEADER:100
DATA:OFXSGML
<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>0237<ACCTID>12345-6</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261210120000[-3:BRT]
<TRNAMT>-52.90
<FITID>ABC001
<MEMO>IFD*IFOOD RESTAURANTE
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261205
<TRNAMT>6200.00
<FITID>ABC002
<NAME>SALARIO EMPRESA X
<MEMO>SALARIO EMPRESA X
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>xx
<TRNAMT>-1.00
<FITID>ABC003
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

describe('parseOfx', () => {
  it('lê transações SGML, FITID e dica de conta', () => {
    const r = parseOfx(OFX_SGML);
    expect(r.format).toBe('ofx');
    expect(r.accountHint).toBe('3456');
    expect(r.rows).toEqual([
      {
        line: 1,
        occurredOn: '2026-12-10',
        signedAmountCents: -5290,
        description: 'IFD*IFOOD RESTAURANTE',
        bankId: 'ABC001',
      },
      {
        line: 2,
        occurredOn: '2026-12-05',
        signedAmountCents: 620000,
        description: 'SALARIO EMPRESA X',
        bankId: 'ABC002',
      },
    ]);
    expect(r.errors).toEqual([{ line: 3, message: 'Data ausente ou inválida.' }]);
  });

  it('lê OFX 2 (XML) com entidades', () => {
    const xml = `<?xml version="1.0"?><OFX><STMTTRN><DTPOSTED>20261201</DTPOSTED><TRNAMT>-10,00</TRNAMT><FITID>X</FITID><MEMO>A &amp; B</MEMO></STMTTRN></OFX>`;
    expect(parseOfx(xml).rows[0]).toMatchObject({
      signedAmountCents: -1000,
      description: 'A & B',
      bankId: 'X',
    });
  });

  it('parseStatement detecta OFX pelo conteúdo', () => {
    expect(parseStatement(OFX_SGML).format).toBe('ofx');
  });
});

describe('CSV', () => {
  it('detecta separador', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t');
    expect(detectDelimiter('Data;Descrição;Valor\n10/12/2026;"Loja, Centro";-1,50')).toBe(';');
  });

  it('respeita aspas, aspas escapadas e quebras de linha', () => {
    expect(parseCsvRecords('a,"b,c","d ""e"""\n"x\ny",z', ',')).toEqual([
      ['a', 'b,c', 'd "e"'],
      ['x\ny', 'z'],
    ]);
  });

  it('mapeia cabeçalhos comuns', () => {
    expect(detectMapping(['Data', 'Histórico', 'Valor (R$)', 'Saldo'])).toEqual({
      date: 0,
      description: 1,
      amount: 2,
      debit: null,
      credit: null,
    });
    expect(detectMapping(['Data Lançamento', 'Descrição', 'Débito', 'Crédito'])).toEqual({
      date: 0,
      description: 1,
      amount: null,
      debit: 2,
      credit: 3,
    });
    expect(detectMapping(['foo', 'bar'])).toBeNull();
  });

  it('extrato com ; e valores BR, pulando saldos e linhas de título', () => {
    const csv = [
      'Extrato conta corrente',
      'Agência 1234 Conta 99999-9',
      'Data;Histórico;Valor;Saldo',
      '01/12/2026;SALDO ANTERIOR;;1.000,00',
      '02/12/2026;COMPRA CARTAO DEB SUPERMERCADO DIA;-123,45;876,55',
      '05/12/2026;PIX RECEBIDO MARIA;1.500,00;2.376,55',
      '06/12/2026;TARIFA;0,00;2.376,55',
      'xx/12/2026;LINHA QUEBRADA;-1,00;',
      ';SALDO DO DIA;;2.376,55',
    ].join('\n');
    const r = parseCsv(csv);
    expect(r.needsMapping).toBe(false);
    expect(r.headerRow).toBe(2);
    expect(r.rows.map((x) => [x.line, x.occurredOn, x.signedAmountCents, x.description])).toEqual([
      [5, '2026-12-02', -12345, 'COMPRA CARTAO DEB SUPERMERCADO DIA'],
      [6, '2026-12-05', 150000, 'PIX RECEBIDO MARIA'],
    ]);
    expect(r.errors).toEqual([{ line: 8, message: 'Data inválida: "xx/12/2026".' }]);
  });

  it('colunas separadas de débito e crédito', () => {
    const csv =
      'Data,Descrição,Débito,Crédito\n02/12/2026,Padaria,"8,50",\n03/12/2026,Estorno,,"8,50"';
    const r = parseCsv(csv);
    expect(r.rows.map((x) => x.signedAmountCents)).toEqual([-850, 850]);
  });

  it('fatura no formato do Nubank sugere inverter sinais (compras positivas)', () => {
    const csv = 'date,title,amount\n2026-12-01,Ifood,52.90\n2026-12-03,Pagamento recebido,-500.00';
    const r = parseCsv(csv);
    expect(r.suggestInvert).toBe(true);
    expect(r.rows.map((x) => x.signedAmountCents)).toEqual([-5290, 50000]);
    expect(parseCsv(csv, { invertSigns: false }).rows[0]!.signedAmountCents).toBe(5290);
  });

  it('sem cabeçalho reconhecível pede mapeamento; com mapeamento, lê desde a 1ª linha', () => {
    const csv = '10/12/2026;Loja A;-10,00\n11/12/2026;Loja B;-20,00';
    const first = parseCsv(csv);
    expect(first.needsMapping).toBe(true);
    expect(first.sample).toHaveLength(2);
    const mapped = parseCsv(csv, {
      mapping: { date: 0, description: 1, amount: 2, debit: null, credit: null },
    });
    expect(mapped.rows.map((x) => x.signedAmountCents)).toEqual([-1000, -2000]);
  });
});
