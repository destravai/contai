import { describe, expect, it, vi } from 'vitest';
import type { HouseholdData } from '@contai/jobs';
import {
  amountsInFacts,
  amountsInText,
  parseSuggestions,
  plannedFacts,
  runChat,
  runTool,
  suggestCategories,
  transactionFacts,
  verifyAnswer,
  AGENT_TOOLS,
  type AgentData,
  type Client,
} from './index';

const tx = (over: Partial<HouseholdData['rows']['transactions'][number]>) => ({
  id: 't',
  type: 'expense' as const,
  amount_cents: 0,
  category_id: null,
  occurred_on: '2026-12-01',
  confirmation_status: 'confirmed' as const,
  deleted_at: null,
  planned_item_id: null,
  payment_method: null,
  merchant_normalized: null,
  ...over,
});

const household: HouseholdData = {
  categories: [
    { id: 'c-mercado', name: 'Mercado', kind: 'variable' },
    { id: 'c-salario', name: 'Salário', kind: 'income' },
    { id: 'c-aluguel', name: 'Aluguel', kind: 'fixed' },
  ],
  incomes: [{ id: 'inc', name: 'Salário da Ana', category_id: 'c-salario', person_id: null }],
  fixed: [
    {
      id: 'fix',
      name: 'Aluguel',
      category_id: 'c-aluguel',
      person_id: null,
      payment_method: 'boleto',
    },
  ],
  rows: {
    planned: [
      {
        id: 'p-inc',
        source_type: 'income',
        income_source_id: 'inc',
        fixed_expense_id: null,
        competence_month: '2026-12-01',
        due_date: '2026-12-05',
        amount_cents: 500000,
        status: 'received',
      },
      {
        id: 'p-fix',
        source_type: 'fixed_expense',
        income_source_id: null,
        fixed_expense_id: 'fix',
        competence_month: '2026-12-01',
        due_date: '2026-12-10',
        amount_cents: 150000,
        status: 'pending',
      },
    ],
    budgets: [{ category_id: 'c-mercado', competence_month: '2026-12-01', limit_cents: 80000 }],
    transactions: [
      tx({
        id: 't1',
        amount_cents: 12345,
        category_id: 'c-mercado',
        occurred_on: '2026-12-05',
        merchant_normalized: 'MERCADO BOM',
        payment_method: 'debit',
      }),
      tx({ id: 't2', amount_cents: 5000, occurred_on: '2026-12-10', merchant_normalized: 'UBER' }),
      tx({
        id: 't3',
        type: 'income',
        amount_cents: 500000,
        category_id: 'c-salario',
        occurred_on: '2026-12-05',
        planned_item_id: 'p-inc',
      }),
      tx({
        id: 't4',
        amount_cents: 999,
        occurred_on: '2026-12-11',
        deleted_at: '2026-12-12T00:00:00Z',
      }),
    ],
  },
  pendingReview: [],
  settings: null,
};

const data: AgentData = { today: '2026-12-18', load: async () => household };

type Resp = { content: unknown[]; stop_reason: string };
function fakeClient(responses: Resp[]) {
  const calls: Record<string, unknown>[] = [];
  const create = vi.fn(async (body: Record<string, unknown>) => {
    calls.push(structuredClone(body));
    const r = responses.shift();
    if (!r) throw new Error('sem mais respostas');
    return { ...r, usage: { input_tokens: 100, output_tokens: 20 } };
  });
  return { client: { beta: { messages: { create } } } as unknown as Client, calls };
}

const toolUse = (name: string, input: Record<string, unknown>, id = 'tu1'): Resp => ({
  stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id, name, input }],
});
const text = (t: string): Resp => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: t }],
});
const search = {
  mes_inicio: '2026-12',
  mes_fim: null,
  texto: 'mercado',
  categoria: null,
  tipo: null,
  sem_categoria: null,
  limite: null,
};

describe('fatos para o assistente', () => {
  it('busca lançamentos com filtros e soma tudo o que achou, ignorando excluídos', async () => {
    const f = await transactionFacts(data, { from: '2026-12', to: '2026-12', limit: 20 });
    expect(f.encontrados).toBe(3);
    expect(f.total_gastos.centavos).toBe(17345);
    const m = await runTool('buscar_lancamentos', search, data);
    expect(m).toMatchObject({ encontrados: 1, total_gastos: { centavos: 12345 } });
    expect((m.lancamentos as { data: string; forma_de_pagamento: string }[])[0]).toMatchObject({
      data: '05/12/2026',
      forma_de_pagamento: 'Débito',
    });
  });

  it('marca conta pendente vencida como atrasada', async () => {
    const f = await plannedFacts(data, '2026-12');
    expect(f.contas_a_pagar_pendentes.centavos).toBe(150000);
    expect(f.itens.find((i) => i.nome === 'Aluguel')).toMatchObject({
      situacao: 'pendente',
      atrasado: true,
      vencimento: '10/12/2026',
    });
  });

  it('recusa mês inválido e período longo demais', async () => {
    await expect(runTool('resumo_do_mes', { mes: '2026-13' }, data)).rejects.toThrow('AAAA-MM');
    await expect(
      runTool('buscar_lancamentos', { ...search, mes_inicio: '2025-01', mes_fim: '2026-12' }, data),
    ).rejects.toThrow('12 meses');
  });

  it('resumo do mês sai do motor, com valores prontos para citar', async () => {
    const f = await runTool('resumo_do_mes', { mes: null }, data);
    expect(f).toMatchObject({
      mes: 'dezembro de 2026',
      renda: { recebida: { centavos: 500000 } },
      despesas_fixas: { a_pagar: { centavos: 150000 } },
    });
  });

  it('simulação de compra usa o motor do mês e devolve o valor informado', async () => {
    const f = await runTool(
      'simular_compra',
      {
        valor_centavos: 30000,
        parcelas: null,
        categoria: 'mercado',
        primeira_parcela_no_mes_seguinte: null,
      },
      data,
    );
    expect(f).toMatchObject({
      valor_da_compra: { centavos: 30000, texto: expect.stringMatching(/R\$\s300,00/) },
      parcelas: 1,
      categoria: 'Mercado',
      resultado: 'cabe no planejamento',
      neste_mes: {
        // dentro do orçamento: o disponível não muda, só o limite diário
        disponivel_antes: { centavos: 265000 },
        disponivel_depois: { centavos: 265000 },
        limite_diario_antes: { centavos: 4832 },
        limite_diario_depois: { centavos: 2689 },
        restante_na_categoria_depois: { centavos: 37655 },
      },
      meses_seguintes: [],
    });
  });

  it('simulação recusa valor ausente, parcelas demais e categoria desconhecida', async () => {
    const base = {
      valor_centavos: 1000,
      parcelas: null,
      categoria: null,
      primeira_parcela_no_mes_seguinte: null,
    };
    await expect(runTool('simular_compra', { ...base, valor_centavos: 0 }, data)).rejects.toThrow(
      /inteiro positivo/,
    );
    await expect(
      runTool('simular_compra', { ...base, valor_centavos: 10.5 }, data),
    ).rejects.toThrow(/inteiro positivo/);
    await expect(runTool('simular_compra', { ...base, parcelas: 30 }, data)).rejects.toThrow(
      /1 a 24/,
    );
    await expect(runTool('simular_compra', { ...base, categoria: 'viagem' }, data)).rejects.toThrow(
      /categoria não encontrada/,
    );
  });

  it('todas as ferramentas usam esquema estrito', () => {
    for (const t of AGENT_TOOLS) {
      expect(t.strict).toBe(true);
      expect(t.input_schema.required.sort()).toEqual(Object.keys(t.input_schema.properties).sort());
    }
  });
});

describe('conferência de valores', () => {
  it('lê valores em reais do texto', () => {
    expect(amountsInText('Gastou R$ 1.234,56 e recebeu -R$ 10,00; sobrou R$ 2 mil e R$ 7')).toEqual(
      [
        { raw: 'R$ 1.234,56', cents: 123456 },
        { raw: 'R$ 10,00', cents: 1000 },
        { raw: 'R$ 2 mil', cents: null },
        { raw: 'R$ 7', cents: 700 },
      ],
    );
  });

  it('aceita só valores devolvidos pelas ferramentas', () => {
    const allowed = amountsInFacts({ a: { centavos: -1000 }, b: [{ centavos: 123456 }] });
    expect(verifyAnswer('Foram R$ 1.234,56 e R$ 10,00.', allowed).ok).toBe(true);
    expect(verifyAnswer('Foram R$ 1.234,57.', allowed)).toEqual({
      ok: false,
      unknown: ['R$ 1.234,57'],
    });
    expect(verifyAnswer('Cerca de R$ 1 mil.', allowed).ok).toBe(false);
  });
});

describe('conversa com o assistente', () => {
  it('consulta a ferramenta e responde com o valor dela', async () => {
    const { client, calls } = fakeClient([
      toolUse('buscar_lancamentos', search),
      text('No mês você gastou R$ 123,45 no MERCADO BOM.'),
    ]);
    const r = await runChat({ client, data, question: 'Quanto gastei no mercado?' });
    expect(r).toMatchObject({ status: 'answered', sources: ['Lançamentos de 12/2026'] });
    expect(r.usage).toEqual({ input: 200, output: 40 });
    expect(calls[0]).toMatchObject({
      model: 'claude-opus-5-5',
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
    });
    const second = calls[1]!.messages as { role: string; content: unknown }[];
    const result = (second.at(-1)!.content as { content: string }[])[0]!;
    expect(JSON.parse(result.content)).toMatchObject({
      total_gastos: { texto: expect.any(String) },
    });
  });

  it('valor inventado: pede correção uma vez e, se insistir, não mostra a resposta', async () => {
    const { client, calls } = fakeClient([
      toolUse('buscar_lancamentos', search),
      text('Você gastou R$ 999,99.'),
      text('Corrigindo: R$ 500,00.'),
    ]);
    const r = await runChat({ client, data, question: 'Quanto gastei no mercado?' });
    expect(r.status).toBe('unverified');
    expect(r.answer).not.toMatch(/999|500/);
    const third = calls[2]!.messages as { role: string; content: unknown }[];
    expect(third.at(-1)).toMatchObject({ role: 'user' });
    expect(String(third.at(-1)!.content)).toContain('R$ 999,99');
  });

  it('aceita a resposta corrigida', async () => {
    const { client } = fakeClient([
      toolUse('buscar_lancamentos', search),
      text('Uns R$ 120 no mercado.'),
      text('Foram R$ 123,45 no MERCADO BOM.'),
    ]);
    expect((await runChat({ client, data, question: 'mercado?' })).status).toBe('answered');
  });

  it('valor de resposta antiga não vale sem nova consulta', async () => {
    const { client } = fakeClient([text('Como eu disse, R$ 123,45.'), text('R$ 123,45.')]);
    const r = await runChat({
      client,
      data,
      question: 'E no mercado?',
      history: [
        { role: 'user', text: 'Quanto gastei no mercado?' },
        { role: 'assistant', text: 'R$ 123,45.' },
      ],
    });
    expect(r.status).toBe('unverified');
  });

  it('responde simulação parcelada citando só valores da ferramenta', async () => {
    const { client } = fakeClient([
      toolUse('simular_compra', {
        valor_centavos: 300000,
        parcelas: 10,
        categoria: null,
        primeira_parcela_no_mes_seguinte: false,
      }),
      text(
        'Uma compra de R$ 3.000,00 em 10x de R$ 300,00 cabe: o disponível do mês vai de R$ 2.650,00 para R$ 2.350,00.',
      ),
    ]);
    const r = await runChat({ client, data, question: 'Posso comprar uma TV de 3 mil em 10x?' });
    expect(r.status).toBe('answered');
    expect(r.sources).toEqual(['Simulação de compra']);
  });

  it('simulação: valor da parcela calculado pela IA é barrado', async () => {
    const { client } = fakeClient([
      toolUse('simular_compra', {
        valor_centavos: 100000,
        parcelas: 3,
        categoria: null,
        primeira_parcela_no_mes_seguinte: false,
      }),
      text('Fica em 3x de R$ 333,33.'),
      text('Fica em 3x de R$ 333,33.'),
    ]);
    const r = await runChat({ client, data, question: 'E mil reais em 3x?' });
    // parcelas reais: 333,34 + 333,33 + 333,33 — "333,33" existe; o total não foi citado
    expect(r.status).toBe('answered');
    const { client: c2 } = fakeClient([
      toolUse('simular_compra', {
        valor_centavos: 100000,
        parcelas: 3,
        categoria: null,
        primeira_parcela_no_mes_seguinte: false,
      }),
      text('Fica em 3x de R$ 333,00.'),
      text('Fica em 3x de R$ 333,00.'),
    ]);
    expect((await runChat({ client: c2, data, question: 'E mil reais em 3x?' })).status).toBe(
      'unverified',
    );
  });

  it('entrada inválida volta para a IA como erro, sem derrubar a conversa', async () => {
    const { client, calls } = fakeClient([
      toolUse('resumo_do_mes', { mes: 'dezembro' }),
      text('Não encontrei dados para esse mês.'),
    ]);
    const r = await runChat({ client, data, question: 'resumo?' });
    expect(r.status).toBe('answered');
    const result = (
      (calls[1]!.messages as { content: unknown }[]).at(-1)!.content as {
        is_error: boolean;
      }[]
    )[0]!;
    expect(result.is_error).toBe(true);
  });

  it('recusa do modelo vira mensagem neutra', async () => {
    const { client } = fakeClient([{ stop_reason: 'refusal', content: [] }]);
    expect((await runChat({ client, data, question: '?' })).status).toBe('refused');
  });
});

describe('sugestão de categoria por IA', () => {
  const categories = household.categories;
  const items = [
    { id: 'uuid-1', merchant: 'MERCADO BOM', type: 'expense' as const },
    { id: 'uuid-2', merchant: 'XPTO 123', type: 'expense' as const },
    { id: 'uuid-3', merchant: 'EMPRESA LTDA', type: 'income' as const },
  ];

  it('só aceita categoria existente, do tipo certo, uma por item', () => {
    expect(
      parseSuggestions(
        {
          sugestoes: [
            { item: 'i0', categoria: 'c-mercado' },
            { item: 'i0', categoria: 'c-aluguel' },
            { item: 'i1', categoria: null },
            { item: 'i2', categoria: 'c-mercado' },
            { item: 'i9', categoria: 'c-mercado' },
            { item: 'i1', categoria: 'inventada' },
          ],
        },
        items,
        categories,
      ),
    ).toEqual([{ id: 'uuid-1', categoryId: 'c-mercado' }]);
  });

  it('envia só nome do estabelecimento e tipo, sem ids internos nem valores', async () => {
    const { client, calls } = fakeClient([
      text(JSON.stringify({ sugestoes: [{ item: 'i2', categoria: 'c-salario' }] })),
    ]);
    const r = await suggestCategories({ client, items, categories });
    expect(r.suggestions).toEqual([{ id: 'uuid-3', categoryId: 'c-salario' }]);
    const body = JSON.stringify(calls[0]!.messages);
    expect(body).toContain('MERCADO BOM');
    expect(body).not.toContain('uuid-1');
    expect(calls[0]).toMatchObject({
      output_config: { effort: 'low', format: { type: 'json_schema' } },
    });
  });
});
