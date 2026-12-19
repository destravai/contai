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

export function useAcceptTerms() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('accept_terms', { p_version: POLICY_VERSION });
      if (error) throw error;
    },
    onSuccess: () => qc.setQueryData([...termsKey, user?.id], POLICY_VERSION),
  });
}
