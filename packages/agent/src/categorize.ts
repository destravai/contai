import type Anthropic from '@anthropic-ai/sdk';
import type { CategoryKind } from '@contai/shared';
import { AGENT_MODEL, FALLBACK_BETA, type Client } from './chat';

// Sugestão de categoria por IA: último recurso, depois de regras, histórico e padrões.
// Só o nome normalizado do estabelecimento e o tipo (gasto/entrada) saem do app — nenhum
// valor, data ou identificação. A sugestão nunca é aplicada sozinha: o usuário confirma.

export const MAX_CATEGORIZE_ITEMS = 25;

export interface CategorizeItem {
  id: string;
  merchant: string;
  type: 'expense' | 'income';
}

export interface CategoryOption {
  id: string;
  name: string;
  kind: CategoryKind;
}

export interface CategorySuggestion {
  id: string;
  categoryId: string;
}

const kindFits = (kind: CategoryKind, type: CategorizeItem['type']) =>
  type === 'income' ? kind === 'income' : kind === 'fixed' || kind === 'variable';

export const CATEGORIZE_PROMPT = `Você classifica lançamentos financeiros de um app brasileiro em categorias. Para cada item, escolha a categoria da lista que melhor descreve o estabelecimento. Gastos só recebem categorias de despesa (fixa ou variável) e entradas só categorias de receita. Se o nome do estabelecimento não deixa claro do que se trata, responda null: é melhor não sugerir do que chutar.`;

export function categorizeSchema(items: CategorizeItem[], categories: CategoryOption[]) {
  return {
    type: 'object',
    properties: {
      sugestoes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            item: { type: 'string', enum: items.map((_, i) => `i${i}`) },
            categoria: {
              anyOf: [{ type: 'string', enum: categories.map((c) => c.id) }, { type: 'null' }],
            },
          },
          required: ['item', 'categoria'],
          additionalProperties: false,
        },
      },
    },
    required: ['sugestoes'],
    additionalProperties: false,
  };
}

/** Confere a saída: item conhecido, categoria existente e do tipo certo, um por item. */
export function parseSuggestions(
  raw: unknown,
  items: CategorizeItem[],
  categories: CategoryOption[],
): CategorySuggestion[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const list = (raw as { sugestoes?: unknown } | null)?.sugestoes;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: CategorySuggestion[] = [];
  for (const s of list as { item?: unknown; categoria?: unknown }[]) {
    if (typeof s?.item !== 'string' || !/^i\d+$/.test(s.item)) continue;
    const item = items[Number(s.item.slice(1))];
    const cat = typeof s.categoria === 'string' ? byId.get(s.categoria) : undefined;
    if (!item || !cat || seen.has(item.id) || !kindFits(cat.kind, item.type)) continue;
    seen.add(item.id);
    out.push({ id: item.id, categoryId: cat.id });
  }
  return out;
}

export async function suggestCategories(opts: {
  client: Client;
  items: CategorizeItem[];
  categories: CategoryOption[];
  model?: string;
}): Promise<{ suggestions: CategorySuggestion[]; usage: { input: number; output: number } }> {
  const items = opts.items.slice(0, MAX_CATEGORIZE_ITEMS);
  const usage = { input: 0, output: 0 };
  if (items.length === 0 || opts.categories.length === 0) return { suggestions: [], usage };

  // Identificadores internos não saem: a IA vê "i0, i1…" e os nomes das categorias.
  const list = items
    .map(
      (it, i) =>
        `i${i}: ${it.type === 'income' ? 'entrada' : 'gasto'} — ${it.merchant.slice(0, 80)}`,
    )
    .join('\n');
  const cats = opts.categories
    .map(
      (c) =>
        `${c.id}: ${c.name} (${c.kind === 'income' ? 'receita' : c.kind === 'fixed' ? 'despesa fixa' : 'despesa variável'})`,
    )
    .join('\n');

  const response = await opts.client.beta.messages.create({
    model: opts.model ?? AGENT_MODEL,
    max_tokens: 4000,
    betas: [FALLBACK_BETA],
    fallbacks: 'default',
    output_config: {
      effort: 'low',
      format: { type: 'json_schema', schema: categorizeSchema(items, opts.categories) },
    },
    system: CATEGORIZE_PROMPT,
    messages: [{ role: 'user', content: `Categorias:\n${cats}\n\nItens:\n${list}` }],
  });
  const u: Anthropic.Beta.BetaUsage = response.usage;
  usage.input =
    u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  usage.output = u.output_tokens;
  if (response.stop_reason !== 'end_turn') return { suggestions: [], usage };

  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  try {
    return { suggestions: parseSuggestions(JSON.parse(text), items, opts.categories), usage };
  } catch {
    return { suggestions: [], usage };
  }
}
