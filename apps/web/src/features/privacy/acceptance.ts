import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { POLICY_VERSION } from './policy';

export const termsKey = ['terms', 'accepted'] as const;

/** Última versão dos Termos e da Política que a pessoa aceitou (null = nunca aceitou). */
export function useTermsAcceptance() {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...termsKey, user?.id],
    enabled: Boolean(user),
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('terms_accepted_version');
      if (error) throw error;
      return (data as string | null) ?? null;
    },
  });
}

// Um pedido por pessoa e versão de cada vez. O TermsGate pode ser desmontado e montado de novo
// enquanto o aceite automático do primeiro acesso ainda está a caminho (a sessão muda ao confirmar
// o e-mail); sem isso, o mesmo aceite era gravado duas vezes.
const inflight = new Map<string, Promise<void>>();

export function acceptTermsOnce(userId: string, version: string): Promise<void> {
  const key = `${userId}:${version}`;
  const running = inflight.get(key);
  if (running) return running;
  const p = (async () => {
    const { error } = await supabase.rpc('accept_terms', { p_version: version });
    if (error) throw error;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export function useAcceptTerms() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => acceptTermsOnce(user?.id ?? '', POLICY_VERSION),
    onSuccess: () => qc.setQueryData([...termsKey, user?.id], POLICY_VERSION),
  });
}
