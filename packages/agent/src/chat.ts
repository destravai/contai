import type Anthropic from '@anthropic-ai/sdk';
import { formatDateBR, formatMonthBR, monthOf } from '@contai/shared';
import { ToolInputError, type AgentData } from './facts';
import { AGENT_TOOLS, runTool, sourceLabel } from './tools';
import { amountsInFacts, verifyAnswer } from './verify';

export const AGENT_MODEL = 'claude-opus-5-5';
/** Fallback no servidor quando o modelo recusa por política (mesma chamada, outro modelo). */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export const MAX_QUESTION_CHARS = 1000;
export const MAX_HISTORY_TURNS = 10;
const MAX_TURN_CHARS = 2000;
const MAX_TOOL_ROUNDS = 8;

export type Client = Pick<Anthropic, 'beta'>;

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface ChatResult {
  status: 'answered' | 'unverified' | 'refused' | 'incomplete';
  answer: string;
  /** O que foi consultado para responder (rótulos para o usuário). */
  sources: string[];
  usage: { input: number; output: number };
}

export const SYSTEM_PROMPT = `Você é o assistente do ContAI, um app de finanças pessoais e familiares. Você conversa em português do Brasil com a pessoa dona destes dados.

Como responder:
- Use as ferramentas para buscar os dados antes de responder qualquer pergunta sobre dinheiro, mesmo que algo parecido já tenha aparecido na conversa. Os números vêm prontos das ferramentas, calculados pelo app.
- Ao citar um valor, copie exatamente o campo "texto" que a ferramenta devolveu (ex.: "R$ 1.234,56"). Não some, subtraia, arredonde, abrevie ("mil") nem calcule médias ou porcentagens novas: se a conta que a pessoa quer não vier pronta de uma ferramenta, diga que o app ainda não calcula isso e mostre os valores que existem.
- Nunca invente valor, data, estabelecimento, categoria ou conta. Se os dados não respondem a pergunta, diga isso claramente e sugira onde a pessoa pode registrar ou conferir (Lançamentos, Planejamento, Importar extrato).
- Para "posso comprar...?" ou "se eu parcelar...", use simular_compra com o valor que a pessoa disse. Se ela não disse o valor, pergunte antes; nunca suponha um valor.
- Datas no formato DD/MM/AAAA e meses como "dezembro de 2026".
- Seja direto: 2 a 6 frases ou uma lista curta. Sem tabelas longas.
- Você pode observar padrões que estão nos dados (ex.: a categoria com maior gasto, contas atrasadas), mas não dê recomendação de investimento, crédito ou impostos.
- Não peça nem aceite senhas, números de cartão ou dados bancários.
- Assuntos sem relação com as finanças da pessoa: responda em uma frase que você só ajuda com os dados do ContAI.`;

const REFUSED =
  'Não posso responder a essa pergunta. Tente perguntar sobre seus gastos, orçamento ou contas do mês.';
const UNVERIFIED =
  'Não consegui conferir todos os valores da resposta com os seus dados, então preferi não mostrá-la. ' +
  'Tente perguntar de outro jeito ou consulte o Painel.';
const INCOMPLETE =
  'A resposta ficou longa demais ou precisou de consultas demais. Tente uma pergunta mais específica.';

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export function historyMessages(history: ChatTurn[]): Anthropic.Beta.BetaMessageParam[] {
  const turns = history
    .filter((t) => (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string')
    .filter((t) => t.text.trim().length > 0)
    .slice(-MAX_HISTORY_TURNS);
  // A conversa precisa começar pelo usuário.
  while (turns[0]?.role === 'assistant') turns.shift();
  return turns.map((t) => ({ role: t.role, content: clip(t.text, MAX_TURN_CHARS) }));
}

function addUsage(acc: ChatResult['usage'], u: Anthropic.Beta.BetaUsage) {
  acc.input +=
    u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  acc.output += u.output_tokens;
}

const textOf = (content: Anthropic.Beta.BetaContentBlock[]) =>
  content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();

/**
 * Responde uma pergunta usando só os fatos devolvidos pelas ferramentas. Loop manual (e não o
 * tool runner) porque a resposta final passa por uma conferência dos valores antes de sair.
 */
export async function runChat(opts: {
  client: Client;
  data: AgentData;
  question: string;
  history?: ChatTurn[];
  model?: string;
}): Promise<ChatResult> {
  const { client, data } = opts;
  const usage = { input: 0, output: 0 };
  const sources: string[] = [];
  const allowed = new Set<number>();
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...historyMessages(opts.history ?? []),
    { role: 'user', content: clip(opts.question.trim(), MAX_QUESTION_CHARS) },
  ];
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
    // Fora do trecho em cache: muda todo dia.
    {
      type: 'text',
      text: `Hoje é ${formatDateBR(data.today)}; o mês atual é ${formatMonthBR(monthOf(data.today))}.`,
    },
  ];
  let corrected = false;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const response = await client.beta.messages.create({
      model: opts.model ?? AGENT_MODEL,
      max_tokens: 16000,
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      system,
      tools: AGENT_TOOLS,
      messages,
    });
    addUsage(usage, response.usage);

    if (response.stop_reason === 'refusal') {
      return { status: 'refused', answer: REFUSED, sources, usage };
    }
    if (response.stop_reason === 'max_tokens') {
      return { status: 'incomplete', answer: INCOMPLETE, sources, usage };
    }
    messages.push({ role: 'assistant', content: response.content });
    if (response.stop_reason === 'pause_turn') continue;

    const calls = response.content.filter(
      (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use',
    );
    if (response.stop_reason === 'tool_use' && calls.length > 0) {
      const results = await Promise.all(
        calls.map(async (call): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
          const input = (call.input ?? {}) as Record<string, unknown>;
          try {
            const facts = await runTool(call.name, input, data);
            amountsInFacts(facts, allowed);
            const label = sourceLabel(call.name, input, data.today);
            if (!sources.includes(label)) sources.push(label);
            return { type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(facts) };
          } catch (e) {
            if (!(e instanceof ToolInputError)) throw e;
            return {
              type: 'tool_result',
              tool_use_id: call.id,
              is_error: true,
              content: `Entrada inválida: ${e.message}`,
            };
          }
        }),
      );
      messages.push({ role: 'user', content: results });
      continue;
    }

    const answer = textOf(response.content);
    const check = verifyAnswer(answer, allowed);
    if (check.ok && answer) return { status: 'answered', answer, sources, usage };
    if (corrected) return { status: 'unverified', answer: UNVERIFIED, sources, usage };
    corrected = true;
    messages.push({
      role: 'user',
      content:
        '[Conferência automática do app] ' +
        (answer
          ? `Estes valores da sua resposta não aparecem nos dados consultados: ${check.unknown.join(', ')}. ` +
            'Consulte as ferramentas e reescreva citando só valores copiados delas, sem fazer contas.'
          : 'A resposta veio vazia. Responda à pergunta usando as ferramentas.'),
    });
  }
  return { status: 'incomplete', answer: INCOMPLETE, sources, usage };
}
