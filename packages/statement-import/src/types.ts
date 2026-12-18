import type { Cents, LocalDate } from '@contai/shared';

/** Linha de extrato já interpretada, antes de categorizar. Valores vêm do arquivo, nunca estimados. */
export interface StatementRow {
  /** Posição no arquivo (1 = primeira linha de dados), para mensagens de erro. */
  line: number;
  occurredOn: LocalDate;
  /** Negativo = saída; positivo = entrada (já considerando a opção "inverter sinais"). */
  signedAmountCents: Cents;
  /** Texto do banco (estabelecimento/histórico), sem alterações além de espaços. */
  description: string;
  /** Identificador do banco (FITID do OFX), quando existe. */
  bankId: string | null;
}

export interface RowError {
  line: number;
  message: string;
}

export interface ParsedStatement {
  format: 'ofx' | 'csv';
  rows: StatementRow[];
  errors: RowError[];
  /** Dica de conta (ex.: últimos dígitos do OFX). Não armazenamos o número completo. */
  accountHint: string | null;
}
