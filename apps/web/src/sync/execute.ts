// Envio de cada operação da fila ao Supabase (sob RLS, com a sessão do usuário).
import type { SupabaseClient } from '@supabase/supabase-js';
import { SyncConflict, type OutboxExecutor } from './outbox';

const UNIQUE_VIOLATION = '23505';

async function ok(p: PromiseLike<{ error: unknown }>) {
  const { error } = await p;
  if (error) throw error;
}

export function supabaseExecutor(client: SupabaseClient): OutboxExecutor {
  return async (op) => {
    switch (op.kind) {
      case 'tx.create': {
        const { error } = await client.from('transactions').insert(op.row).select('id');
        // Já tinha chegado (a resposta é que se perdeu): `client_id` repetido = sucesso.
        if (error && (error as { code?: string }).code === UNIQUE_VIOLATION) return;
        if (error) throw error;
        return;
      }
      case 'tx.update': {
        const { data, error } = await client
          .from('transactions')
          .select('id, deleted_at, updated_at')
          .eq('id', op.id)
          .maybeSingle();
        if (error) throw error;
        const current = data as { deleted_at: string | null; updated_at: string } | null;
        // Exclusão vence edição.
        if (!current || current.deleted_at) {
          throw new SyncConflict(
            'O lançamento foi excluído (talvez em outro aparelho); a alteração não foi aplicada.',
          );
        }
        if (Object.keys(op.patch).length > 0) {
          await ok(client.from('transactions').update(op.patch).eq('id', op.id).select('id'));
        }
        if (op.baseUpdatedAt && current.updated_at > op.baseUpdatedAt) {
          return 'O lançamento também foi alterado em outro aparelho; os campos que você mudou prevaleceram.';
        }
        return;
      }
      case 'tx.delete':
        await ok(
          client
            .from('transactions')
            .update({ deleted_at: op.deleted ? new Date().toISOString() : null })
            .eq('id', op.id)
            .select('id'),
        );
        return;
      case 'tx.confirm':
        await ok(
          client.rpc('confirm_transaction', {
            p_tx: op.id,
            p_category: op.categoryId,
            p_learn: op.learn,
          }),
        );
        return;
      case 'planned.settle':
        await ok(client.rpc('settle_planned_item', { p_item: op.id, p_settled: op.settled }));
        return;
    }
  };
}
