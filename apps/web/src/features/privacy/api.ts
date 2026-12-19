import { useMutation } from '@tanstack/react-query';
import { hardNavigate } from '../../lib/hardNavigate';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { readNote, useNotesKey } from '../household/api';
import { exportFileName, transactionsCsv, type ExportData } from './export';

async function fetchExport(): Promise<ExportData> {
  const { data, error } = await supabase.rpc('export_my_data');
  if (error) throw error;
  return data as ExportData;
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Baixa os dados do domicílio. Observações protegidas são abertas só se a chave estiver neste aparelho. */
export function useExportData() {
  const notesKey = useNotesKey();
  const key = notesKey.status === 'unlocked' ? notesKey.key : null;
  return useMutation({
    mutationFn: async (format: 'json' | 'csv') => {
      const data = await fetchExport();
      const opened = new Map<string, string>();
      if (key) {
        for (const t of data.lancamentos) {
          const plain = await readNote(key, t.notes_enc);
          if (plain !== null) opened.set(t.id, plain);
        }
      }
      const now = new Date();
      if (format === 'csv') {
        download(
          exportFileName(now, 'csv'),
          transactionsCsv(data, opened),
          'text/csv;charset=utf-8',
        );
      } else {
        const withNotes = {
          ...data,
          lancamentos: data.lancamentos.map((t) =>
            opened.has(t.id) ? { ...t, observacao_aberta: opened.get(t.id) } : t,
          ),
        };
        download(
          exportFileName(now, 'json'),
          JSON.stringify(withNotes, null, 2),
          'application/json',
        );
      }
      return {
        lancamentos: data.lancamentos.length,
        notasProtegidas: Boolean(!key && data.lancamentos.some((t) => t.notes_enc)),
      };
    },
  });
}

/** Exclui a conta no servidor e depois limpa este aparelho, como no “Sair”. */
export function useDeleteAccount() {
  const { signOut } = useAuth();
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc('delete_my_account');
      if (error) throw error;
      await signOut();
      hardNavigate('/entrar?conta=excluida');
    },
  });
}

export function deleteAccountErrorMessage(error: unknown): string {
  const message = (error as { message?: string } | null)?.message ?? '';
  if (message.startsWith('last_owner:')) {
    return 'Você é a única pessoa dona deste domicílio. Torne outra pessoa dona em Domicílio antes de excluir a conta.';
  }
  return 'Não foi possível excluir a conta agora. Verifique a conexão e tente de novo.';
}
