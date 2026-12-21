import type Anthropic from '@anthropic-ai/sdk';
import { addMonths, monthOf } from '@contai/shared';
import {
  categoryFacts,
  comparisonFacts,
  MAX_RANGE_MONTHS,
  monthSummaryFacts,
  parseMonth,
  plannedFacts,
  purchaseFacts,
  ToolInputError,
  transactionFacts,
  type AgentData,
} from './facts';

// Ferramentas que o assistente pode chamar. Todas só leem dados do próprio domicílio (RLS) e
// devolvem fatos calculados pelo motor. Esquemas estritos: todo campo é obrigatório e aceita
// null quando opcional.

const month = (description: string) => ({
  type: ['string', 'null'],
  description: `${description} Formato AAAA-MM. null = mês atual.`,
});

export const AGENT_TOOLS = [
  {
    name: 'resumo_do_mes',
    description:
      'Resumo financeiro de um mês: renda prevista e recebida, despesas fixas pagas e a pagar, ' +
      'gastos variáveis × orçamento, saldo disponível, limite diário sugerido e projeção do fim do mês.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { mes: month('Mês do resumo.') },
      required: ['mes'],
      additionalProperties: false,
    },
  },
  {
    name: 'gastos_por_categoria',
    description:
      'Quanto foi gasto em cada categoria no mês, a participação de cada uma e a situação do orçamento.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { mes: month('Mês da consulta.') },
      required: ['mes'],
      additionalProperties: false,
    },
  },
  {
    name: 'buscar_lancamentos',
    description:
      'Lista lançamentos (gastos e entradas) com filtros, do mais recente para o mais antigo, e as ' +
      'somas de tudo o que foi encontrado (não só dos itens mostrados). Período de até 12 meses.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        mes_inicio: month('Primeiro mês do período.'),
        mes_fim: month('Último mês do período.'),
        texto: {
          type: ['string', 'null'],
          description: 'Trecho do nome do estabelecimento (sem diferenciar acentos/maiúsculas).',
        },
        categoria: { type: ['string', 'null'], description: 'Trecho do nome da categoria.' },
        tipo: { anyOf: [{ type: 'string', enum: ['gasto', 'entrada'] }, { type: 'null' }] },
        sem_categoria: {
          type: ['boolean', 'null'],
          description: 'true para só lançamentos sem categoria.',
        },
        limite: {
          type: ['integer', 'null'],
          description: 'Quantos lançamentos mostrar (1 a 50; padrão 20).',
        },
      },
      required: ['mes_inicio', 'mes_fim', 'texto', 'categoria', 'tipo', 'sem_categoria', 'limite'],
      additionalProperties: false,
    },
  },
  {
    name: 'contas_previstas',
    description:
      'Receitas e despesas fixas previstas no mês, com vencimento, valor e situação (pendente, paga, ' +
      'recebida, atrasada).',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { mes: month('Mês das contas.') },
      required: ['mes'],
      additionalProperties: false,
    },
  },
  {
    name: 'comparar_meses',
    description: 'Entradas, despesas e resultado de vários meses seguidos, até o mês informado.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        mes_fim: month('Último mês da comparação.'),
        quantidade: { type: ['integer', 'null'], description: 'Quantos meses (2 a 6; padrão 3).' },
      },
      required: ['mes_fim', 'quantidade'],
      additionalProperties: false,
    },
  },
  {
    name: 'simular_compra',
    description:
      'Simula uma compra que a pessoa está pensando em fazer (nada é registrado): efeito no ' +
      'disponível e no limite diário do mês atual, no orçamento da categoria e, se parcelada, ' +
      'na sobra planejada dos meses seguintes. Use só com o valor que a pessoa informou.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        valor_centavos: {
          type: 'integer',
          description:
            'Valor total da compra em centavos, exatamente como a pessoa disse (R$ 1.234,50 = 123450).',
        },
        parcelas: {
          type: ['integer', 'null'],
          description: 'Número de parcelas (1 a 24; null = à vista).',
        },
        categoria: {
          type: ['string', 'null'],
          description: 'Trecho do nome da categoria do gasto, se a pessoa disse.',
        },
        primeira_parcela_no_mes_seguinte: {
          type: ['boolean', 'null'],
          description:
            'true se a primeira parcela só cai no mês que vem (ex.: fatura do cartão já fechada).',
        },
      },
      required: ['valor_centavos', 'parcelas', 'categoria', 'primeira_parcela_no_mes_seguinte'],
      additionalProperties: false,
    },
  },
] satisfies Anthropic.Beta.BetaTool[];

export type AgentToolName = (typeof AGENT_TOOLS)[number]['name'];

/** Rótulo mostrado ao usuário em "Dados consultados". */
export function sourceLabel(name: string, input: Record<string, unknown>, today: string): string {
  const m = (v: unknown) => {
    try {
      return parseMonth(v, today);
    } catch {
      return monthOf(today);
    }
  };
  const fmt = (v: unknown) => {
    const [y, mm] = m(v).split('-');
    return `${mm}/${y}`;
  };
  switch (name) {
    case 'resumo_do_mes':
      return `Resumo de ${fmt(input.mes)}`;
    case 'gastos_por_categoria':
      return `Gastos por categoria de ${fmt(input.mes)}`;
    case 'buscar_lancamentos':
      return `Lançamentos de ${fmt(input.mes_inicio)}${
        m(input.mes_fim ?? input.mes_inicio) !== m(input.mes_inicio)
          ? ` a ${fmt(input.mes_fim)}`
          : ''
      }`;
    case 'contas_previstas':
      return `Contas previstas de ${fmt(input.mes)}`;
    case 'comparar_meses':
      return `Comparação de meses até ${fmt(input.mes_fim)}`;
    case 'simular_compra':
      return 'Simulação de compra';
    default:
      return name;
  }
}

const intIn = (v: unknown, min: number, max: number, dflt: number) => {
  if (v === null || v === undefined) return dflt;
  if (typeof v !== 'number' || !Number.isInteger(v))
    throw new ToolInputError('número inteiro esperado');
  return Math.min(max, Math.max(min, v));
};
const textOrNull = (v: unknown, max = 60) => {
  if (v === null || v === undefined || v === '') return undefined;
  if (typeof v !== 'string') throw new ToolInputError('texto esperado');
  return v.slice(0, max);
};

/** Executa uma ferramenta. Entrada inválida vira ToolInputError (devolvido à IA como erro). */
export async function runTool(
  name: string,
  raw: unknown,
  ctx: AgentData,
): Promise<Record<string, unknown>> {
  if (typeof raw !== 'object' || raw === null) throw new ToolInputError('entrada inválida');
  const input = raw as Record<string, unknown>;
  switch (name) {
    case 'resumo_do_mes':
      return monthSummaryFacts(ctx, parseMonth(input.mes, ctx.today));
    case 'gastos_por_categoria':
      return categoryFacts(ctx, parseMonth(input.mes, ctx.today));
    case 'contas_previstas':
      return plannedFacts(ctx, parseMonth(input.mes, ctx.today));
    case 'comparar_meses':
      return comparisonFacts(
        ctx,
        parseMonth(input.mes_fim, ctx.today, 'mes_fim'),
        intIn(input.quantidade, 2, 6, 3),
      );
    case 'simular_compra': {
      const v = input.valor_centavos;
      if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0 || v > 100_000_000_00)
        throw new ToolInputError('valor_centavos deve ser um inteiro positivo');
      const n = input.parcelas ?? 1;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 24)
        throw new ToolInputError('parcelas deve ir de 1 a 24');
      return purchaseFacts(ctx, {
        amountCents: v,
        installments: n,
        category: textOrNull(input.categoria),
        firstInNextMonth: input.primeira_parcela_no_mes_seguinte === true,
      });
    }
    case 'buscar_lancamentos': {
      const from = parseMonth(input.mes_inicio, ctx.today, 'mes_inicio');
      const to =
        input.mes_fim === null || input.mes_fim === undefined
          ? from
          : parseMonth(input.mes_fim, ctx.today, 'mes_fim');
      if (to < from) throw new ToolInputError('mes_fim antes de mes_inicio');
      if (addMonths(from, MAX_RANGE_MONTHS - 1) < to)
        throw new ToolInputError('período maior que 12 meses');
      const tipo = input.tipo;
      if (tipo !== null && tipo !== undefined && tipo !== 'gasto' && tipo !== 'entrada')
        throw new ToolInputError('tipo deve ser gasto ou entrada');
      return transactionFacts(ctx, {
        from,
        to,
        text: textOrNull(input.texto),
        category: textOrNull(input.categoria),
        type: tipo === 'gasto' ? 'expense' : tipo === 'entrada' ? 'income' : undefined,
        uncategorized: input.sem_categoria === true,
        limit: intIn(input.limite, 1, 50, 20),
      });
    }
    default:
      throw new ToolInputError(`ferramenta desconhecida: ${name}`);
  }
}
