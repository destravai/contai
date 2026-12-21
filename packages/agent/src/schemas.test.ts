import { describe, expect, it } from 'vitest';
import { categorizeSchema } from './categorize';
import { AGENT_TOOLS } from './tools';

/**
 * A API da Anthropic recusa o pedido inteiro (400) quando um valor de `enum` não bate com o `type`
 * declarado no mesmo nó, por exemplo `type: ['string', 'null']` com `null` na lista. O formato
 * aceito é `anyOf: [{ type: 'string', enum: [...] }, { type: 'null' }]`.
 */
function enumProblems(node: unknown, path: string, out: string[]): string[] {
  if (Array.isArray(node)) {
    node.forEach((n, i) => enumProblems(n, `${path}[${i}]`, out));
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  const o = node as Record<string, unknown>;
  if (Array.isArray(o.enum)) {
    if (typeof o.type !== 'string') out.push(`${path}: enum precisa de um único type`);
    else {
      for (const v of o.enum) {
        const t = v === null ? 'null' : Number.isInteger(v) ? 'integer' : typeof v;
        const ok = t === o.type || (o.type === 'number' && t === 'integer');
        if (!ok) out.push(`${path}: ${JSON.stringify(v)} não é ${o.type}`);
      }
    }
  }
  for (const [k, v] of Object.entries(o)) enumProblems(v, `${path}.${k}`, out);
  return out;
}

describe('esquemas enviados à API', () => {
  it('ferramentas do assistente: enum sempre do mesmo tipo declarado', () => {
    expect(enumProblems(AGENT_TOOLS, 'tools', [])).toEqual([]);
  });

  it('sugestão de categorias: enum sempre do mesmo tipo declarado', () => {
    const schema = categorizeSchema(
      [{ id: 't1', merchant: 'MERCADO', type: 'expense' }],
      [{ id: 'c1', name: 'Mercado', kind: 'variable' }],
    );
    expect(enumProblems(schema, 'schema', [])).toEqual([]);
  });

  it('o verificador pega o formato recusado pela API', () => {
    expect(enumProblems({ type: ['string', 'null'], enum: ['gasto', null] }, 'x', [])).toHaveLength(
      1,
    );
  });
});
