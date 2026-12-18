import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';

/** Versão do texto de consentimento de IA (gravada em `consents`). */
export const AI_CONSENT_VERSION = 'ia-v1';

export const aiKeys = {
  consent: ['ai-consent'] as const,
  status: ['ai-status'] as const,
};

export interface AiConsent {
  granted: boolean;
  version: string;
  decided_at: string;
}

export type AgentErrorCode =
  | 'not_configured'
  | 'consent_required'
  | 'quota_exceeded'
  | 'ai_unavailable'
  | 'offline'
  | 'unknown';

export class AgentError extends Error {
  constructor(public code: AgentErrorCode) {
    super(code);
  }
}

/** Chama a Edge Function `agent` e traduz os erros dela em códigos. */
export async function invokeAgent<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('agent', { body });
  if (!error) return data as T;
  const ctx = (error as { context?: unknown }).context;
  if (ctx instanceof Response) {
    const payload = (await ctx.json().catch(() => null)) as { error?: string } | null;
    const known: AgentErrorCode[] = [
      'not_configured',
      'consent_required',
      'quota_exceeded',
      'ai_unavailable',
    ];
    const code = payload?.error as AgentErrorCode | undefined;
    throw new AgentError(code && known.includes(code) ? code : 'unknown');
  }
  throw new AgentError(navigator.onLine ? 'unknown' : 'offline');
}

export function useAiConsent() {
  return useQuery({
    queryKey: aiKeys.consent,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('ai_consent_status');
      if (error) throw error;
      return ((data as AiConsent[] | null) ?? [])[0] ?? null;
    },
  });
}

export function useSetAiConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (enabled: boolean) => {
      const { error } = await supabase.rpc('set_ai_consent', {
        p_enabled: enabled,
        p_version: AI_CONSENT_VERSION,
      });
      if (error) throw error;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: aiKeys.consent }),
  });
}

/** Se a IA está configurada no servidor (chave presente). Não consome cota. */
export function useAiStatus(enabled = true) {
  return useQuery({
    queryKey: aiKeys.status,
    queryFn: () => invokeAgent<{ configured: boolean }>({ action: 'status' }),
    enabled,
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/** IA pronta para uso: consentimento vigente e chave configurada. */
export function useAiReady() {
  const consent = useAiConsent();
  const granted = consent.data?.granted === true;
  const status = useAiStatus(granted);
  return { consent, status, ready: granted && status.data?.configured === true };
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AgentAnswer {
  status: 'answered' | 'unverified' | 'refused' | 'incomplete';
  answer: string;
  sources: string[];
  remaining: number;
}

export function askAgent(question: string, history: ChatTurn[]) {
  return invokeAgent<AgentAnswer>({ action: 'chat', question, history });
}

export interface CategorySuggestion {
  id: string;
  categoryId: string;
}

export function useSuggestCategories() {
  return useMutation({
    mutationFn: (ids: string[]) =>
      invokeAgent<{ suggestions: CategorySuggestion[]; remaining: number }>({
        action: 'categorize',
        ids,
      }),
  });
}

export function agentErrorMessage(e: unknown): string {
  const code = e instanceof AgentError ? e.code : 'unknown';
  switch (code) {
    case 'not_configured':
      return 'A IA ainda não foi configurada no servidor. Nada foi enviado.';
    case 'consent_required':
      return 'Ative o uso de IA para continuar.';
    case 'quota_exceeded':
      return 'Você chegou ao limite de pedidos à IA de hoje. Amanhã o limite volta.';
    case 'ai_unavailable':
      return 'A IA não respondeu agora. Tente de novo em instantes.';
    case 'offline':
      return 'Sem conexão. A IA precisa de internet.';
    default:
      return 'Não foi possível falar com a IA. Tente de novo.';
  }
}
