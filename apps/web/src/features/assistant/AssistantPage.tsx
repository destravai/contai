import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { MessageCircleQuestion, Send } from 'lucide-react';
import { Banner, Button, Card, Chip, ChipGroup, useToast } from '../../design-system';
import { useOnline } from '../../lib/useOnline';
import {
  AgentError,
  agentErrorMessage,
  aiKeys,
  askAgent,
  useAiConsent,
  useAiStatus,
  useSetAiConsent,
  type AgentAnswer,
  type ChatTurn,
} from './api';
import { useQueryClient } from '@tanstack/react-query';
import styles from './Assistant.module.css';

const MAX_CHARS = 1000;

const EXAMPLES = [
  'Quanto ainda posso gastar este mês?',
  'Quais contas estão pendentes?',
  'Em que categoria gastei mais este mês?',
  'Compare meus últimos 3 meses.',
];

interface Turn {
  role: 'user' | 'assistant';
  text: string;
  sources?: string[];
  status?: AgentAnswer['status'];
}

export function AiConsentText() {
  return (
    <ul className={styles.bullets}>
      <li>
        Para responder, o app envia à IA a sua pergunta e os números que ele mesmo calculou: totais
        do mês, gastos por categoria e os lançamentos encontrados (data, valor, estabelecimento,
        categoria e forma de pagamento).
      </li>
      <li>Não vão nome, e-mail, observações nem textos de notificações.</li>
      <li>
        A IA é o Claude, da Anthropic, pela API comercial: esses dados não são usados para treinar
        modelos. O ContAI não guarda as conversas, só a contagem de uso do dia.
      </li>
      <li>
        A IA não faz contas: todo valor vem do app e é conferido antes de aparecer. Se não bater, a
        resposta não é mostrada.
      </li>
      <li>Você pode desligar quando quiser, aqui ou em Ajustes.</li>
    </ul>
  );
}

function ConsentCard() {
  const set = useSetAiConsent();
  return (
    <Card className={styles.section}>
      <h2 style={{ margin: 0 }}>Antes de começar</h2>
      <p className={styles.muted}>
        O assistente responde perguntas sobre o seu dinheiro usando inteligência artificial. É
        opcional: o resto do app funciona sem IA.
      </p>
      <AiConsentText />
      {set.isError ? (
        <Banner tone="negative">Não foi possível salvar. Tente de novo.</Banner>
      ) : null}
      <div>
        <Button loading={set.isPending} onClick={() => set.mutate(true)}>
          Ativar o assistente com IA
        </Button>
      </div>
    </Card>
  );
}

function Chat() {
  const toast = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);

  async function send(question: string) {
    const q = question.trim();
    if (!q || sending) return;
    setError(null);
    setSending(true);
    const history: ChatTurn[] = turns
      .filter((t) => t.status === undefined || t.status === 'answered')
      .map((t) => ({ role: t.role, text: t.text }));
    setTurns((t) => [...t, { role: 'user', text: q }]);
    setDraft('');
    try {
      const r = await askAgent(q, history);
      setRemaining(r.remaining);
      setTurns((t) => [
        ...t,
        { role: 'assistant', text: r.answer, sources: r.sources, status: r.status },
      ]);
    } catch (e) {
      setError(agentErrorMessage(e));
      if (e instanceof AgentError && e.code === 'consent_required') {
        void qc.invalidateQueries({ queryKey: aiKeys.consent });
      }
      // A pergunta volta para a caixa: nada foi respondido.
      setTurns((t) => t.slice(0, -1));
      setDraft(q);
    } finally {
      setSending(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(draft);
  }

  return (
    <>
      {turns.length === 0 ? (
        <Card className={styles.section}>
          <p className={styles.muted}>Experimente perguntar:</p>
          <ChipGroup label="Exemplos de perguntas">
            {EXAMPLES.map((q) => (
              <Chip key={q} selected={false} onToggle={() => void send(q)}>
                {q}
              </Chip>
            ))}
          </ChipGroup>
        </Card>
      ) : (
        <ol className={styles.thread} aria-live="polite">
          {turns.map((t, i) => (
            <li
              key={i}
              className={`${styles.bubble} ${t.role === 'user' ? styles.user : styles.assistant} ${
                t.status && t.status !== 'answered' ? styles.warn : ''
              }`}
            >
              {t.text}
              {t.role === 'assistant' && t.sources?.length ? (
                <p className={styles.sources}>Dados consultados: {t.sources.join(' · ')}</p>
              ) : null}
            </li>
          ))}
          {sending ? (
            <li className={`${styles.bubble} ${styles.assistant}`} aria-busy="true">
              Consultando seus dados…
            </li>
          ) : null}
        </ol>
      )}

      {error ? <Banner tone="warning">{error}</Banner> : null}
      {!online ? (
        <Banner tone="warning">Sem conexão. O assistente precisa de internet.</Banner>
      ) : null}

      <form className={styles.composer} onSubmit={onSubmit}>
        <label htmlFor="assistant-question" className={styles.muted}>
          Sua pergunta
        </label>
        <textarea
          id="assistant-question"
          className={styles.input}
          value={draft}
          maxLength={MAX_CHARS}
          placeholder="Ex.: quanto gastei com mercado em novembro?"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send(draft);
            }
          }}
        />
        <div className={styles.row}>
          <span className={styles.muted}>
            {remaining !== null ? `${remaining} pedidos restantes hoje` : ' '}
          </span>
          <Button
            type="submit"
            icon={<Send size={16} />}
            loading={sending}
            disabled={!online || !draft.trim()}
          >
            Perguntar
          </Button>
        </div>
      </form>
      {turns.length > 0 ? (
        <div className={styles.row}>
          <span className={styles.muted}>A conversa some ao sair desta tela.</span>
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => {
              setTurns([]);
              toast({ message: 'Conversa apagada.' });
            }}
          >
            Nova conversa
          </button>
        </div>
      ) : null}
    </>
  );
}

export function AssistantPage() {
  const consent = useAiConsent();
  const granted = consent.data?.granted === true;
  const status = useAiStatus(granted);
  const set = useSetAiConsent();
  const toast = useToast();

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1>
          <MessageCircleQuestion size={24} aria-hidden="true" style={{ verticalAlign: '-4px' }} />{' '}
          Converse com seu dinheiro
        </h1>
      </div>

      {consent.isPending ? <p aria-busy="true">Carregando…</p> : null}
      {consent.error ? (
        <Banner tone="negative">Não foi possível verificar o consentimento de IA.</Banner>
      ) : null}

      {consent.isSuccess && !granted ? <ConsentCard /> : null}

      {granted && status.isPending ? <p aria-busy="true">Verificando o assistente…</p> : null}
      {granted && status.data?.configured === false ? (
        <Banner tone="warning">
          Integração pendente: a chave da IA ainda não foi configurada no servidor. Nenhuma resposta
          é simulada; enquanto isso, veja seus números no <Link to="/painel">Painel</Link>.
        </Banner>
      ) : null}
      {granted && status.error ? (
        <Banner tone="warning">
          {agentErrorMessage(status.error)} Veja seus números no <Link to="/painel">Painel</Link>.
        </Banner>
      ) : null}

      {granted && status.data?.configured ? <Chat /> : null}

      {granted ? (
        <p className={styles.muted}>
          Respostas escritas por IA a partir dos números do app, conferidos automaticamente.{' '}
          <button
            type="button"
            className={styles.linkButton}
            disabled={set.isPending}
            onClick={() =>
              set.mutate(false, {
                onSuccess: () => toast({ message: 'Assistente com IA desligado.' }),
              })
            }
          >
            Desligar IA
          </button>
        </p>
      ) : null}
    </div>
  );
}
