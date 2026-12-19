import { useEffect, useSyncExternalStore } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  buildInviteUrl,
  decryptText,
  encryptText,
  generateHouseholdKey,
  makeCheckValue,
  newInviteSecret,
  unwrapFromInvite,
  unwrapWithPassphrase,
  verifyCheckValue,
  wrapForInvite,
  wrapWithPassphrase,
  WrongPassphraseError,
} from '@contai/crypto';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../auth/AuthProvider';
import { useHouseholdId } from '../planning/api';
import { forgetUserCache } from '../../sync/persist';
import { keystore } from './keystore';

async function must<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

export const householdKeys = {
  members: ['household', 'members'] as const,
  invites: ['household', 'invites'] as const,
  protection: ['household', 'protection'] as const,
};

// ---------------------------------------------------------------------------
// Pessoas e papéis
// ---------------------------------------------------------------------------
export interface Member {
  user_id: string;
  display_name: string | null;
  role: 'owner' | 'member';
  joined_at: string;
  is_me: boolean;
  has_key: boolean;
}

export function useMembers() {
  return useQuery({
    queryKey: householdKeys.members,
    queryFn: () => must<Member[]>(supabase.rpc('household_members_list')),
  });
}

export function useMyRole(): Member['role'] | undefined {
  return useMembers().data?.find((m) => m.is_me)?.role;
}

export interface InviteRow {
  id: string;
  with_key: boolean;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
}

export function inviteState(
  i: InviteRow,
  now = new Date(),
): 'open' | 'used' | 'revoked' | 'expired' {
  if (i.revoked_at) return 'revoked';
  if (i.used_at) return 'used';
  if (new Date(i.expires_at) <= now) return 'expired';
  return 'open';
}

export function useInvites(enabled: boolean) {
  return useQuery({
    queryKey: householdKeys.invites,
    enabled,
    queryFn: () =>
      must<InviteRow[]>(
        supabase
          .from('household_invites')
          .select('id, with_key, created_at, expires_at, used_at, revoked_at')
          .order('created_at', { ascending: false })
          .limit(20),
      ),
  });
}

/** Mensagem legível para os erros das funções do domicílio (prefixo antes de ":"). */
export function householdErrorMessage(error: unknown): string {
  const msg = (error as { message?: string } | null)?.message ?? '';
  const code = msg.split(':')[0]?.trim();
  switch (code) {
    case 'not_owner':
      return 'Só quem é dono do domicílio pode fazer isso.';
    case 'too_many_invites':
      return 'Já há 5 convites em aberto. Cancele um antes de criar outro.';
    case 'key_required':
      return 'Desbloqueie as observações neste aparelho antes de convidar.';
    case 'last_owner':
      return 'O domicílio precisa de ao menos uma pessoa dona. Torne outra pessoa dona antes.';
    case 'alone':
      return 'Você é a única pessoa deste domicílio.';
    case 'invite_invalid':
      return 'Este convite não vale mais (usado, cancelado ou vencido).';
    case 'discard_required':
      return 'Confirme que os dados do seu domicílio atual podem ser apagados.';
    case 'already_enabled':
      return 'A proteção das observações já está ligada.';
    default:
      return 'Não foi possível concluir. Verifique a conexão e tente novamente.';
  }
}

export function useCreateInvite() {
  const qc = useQueryClient();
  const key = useNotesKey();
  return useMutation({
    mutationFn: async () => {
      const secret = newInviteSecret();
      let args: { p_key_id: string | null; p_wrapped_key: string | null } = {
        p_key_id: null,
        p_wrapped_key: null,
      };
      if (key.status === 'locked') throw new Error('key_required');
      if (key.status === 'unlocked') {
        args = { p_key_id: key.keyId, p_wrapped_key: await wrapForInvite(key.key, secret) };
      }
      const rows = await must<{ id: string; token: string; expires_at: string }[]>(
        supabase.rpc('create_invite', args),
      );
      const row = rows[0]!;
      return {
        url: buildInviteUrl(window.location.origin, { token: row.token, secret }),
        expiresAt: row.expires_at,
      };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: householdKeys.invites }),
  });
}

export function useRevokeInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => must(supabase.rpc('revoke_invite', { p_id: id })),
    onSuccess: () => qc.invalidateQueries({ queryKey: householdKeys.invites }),
  });
}

export function useSetMemberRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { userId: string; role: Member['role'] }) =>
      must(supabase.rpc('set_member_role', { p_user: v.userId, p_role: v.role })),
    onSuccess: () => qc.invalidateQueries({ queryKey: householdKeys.members }),
  });
}

export function useRemoveMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => must(supabase.rpc('remove_member', { p_user: userId })),
    onSuccess: () => qc.invalidateQueries({ queryKey: householdKeys.members }),
  });
}

/**
 * Depois de trocar de domicílio (aceitar convite, sair, ser removido) nada do domicílio antigo pode
 * ficar no aparelho: apaga a cópia local de leitura e as chaves, e recarrega o app do zero.
 */
export async function afterHouseholdChange(
  userId: string,
  keep?: { householdId: string; keyId: string; key: CryptoKey },
  to = '/',
) {
  await keystore.forgetUser(userId);
  await forgetUserCache(userId);
  if (keep) await keystore.save(userId, keep.householdId, { keyId: keep.keyId, key: keep.key });
  window.location.assign(to);
}

export function useLeaveHousehold() {
  const { user } = useAuth();
  return useMutation({
    mutationFn: () => must(supabase.rpc('leave_household')),
    onSuccess: () => afterHouseholdChange(user!.id),
  });
}

// ---------------------------------------------------------------------------
// Convite: prévia e aceite
// ---------------------------------------------------------------------------
export interface InvitePreview {
  status: 'valid' | 'already_member' | 'not_found' | 'expired' | 'used' | 'revoked';
  household_name?: string;
  invited_by?: string | null;
  members?: number;
  expires_at?: string;
  key?: { key_id: string; wrapped_key: string } | null;
  own?: { alone: boolean; transactions: number | null; last_owner: boolean };
}

export function useInvitePreview(token: string | null) {
  return useQuery({
    queryKey: ['invite-preview', token],
    enabled: Boolean(token),
    staleTime: 0,
    gcTime: 0,
    queryFn: () => must<InvitePreview>(supabase.rpc('invite_preview', { p_token: token })),
  });
}

export async function acceptInvite(token: string, discardOwn: boolean): Promise<string> {
  return must<string>(supabase.rpc('accept_invite', { p_token: token, p_discard_own: discardOwn }));
}

// ---------------------------------------------------------------------------
// Proteção das observações
// ---------------------------------------------------------------------------
export interface Protection {
  key_id: string;
  check_value: string;
}

export function useProtection() {
  return useQuery({
    queryKey: householdKeys.protection,
    queryFn: async () => {
      const rows = await must<Protection[]>(
        supabase.from('household_crypto').select('key_id, check_value').limit(1),
      );
      return rows[0] ?? null;
    },
  });
}

export type NotesKeyState =
  | { status: 'loading' }
  | { status: 'off' }
  | { status: 'locked'; keyId: string }
  | { status: 'unlocked'; keyId: string; key: CryptoKey };

/** Situação da chave das observações neste aparelho. */
export function useNotesKey(): NotesKeyState {
  const { user } = useAuth();
  const household = useHouseholdId();
  const protection = useProtection();
  useSyncExternalStore(keystore.subscribe, keystore.version, keystore.version);
  const userId = user?.id;
  const hid = household.data;

  useEffect(() => {
    if (userId && hid) void keystore.load(userId, hid);
  }, [userId, hid]);

  if (protection.isPending || !userId || !hid) {
    return protection.data === null ? { status: 'off' } : { status: 'loading' };
  }
  if (!protection.data) return { status: 'off' };
  const stored = keystore.peek(userId, hid);
  if (stored && stored.keyId === protection.data.key_id) {
    return { status: 'unlocked', keyId: stored.keyId, key: stored.key };
  }
  return { status: 'locked', keyId: protection.data.key_id };
}

const NOTES_BATCH = 100;

/** Cifra as observações que ainda estão em texto claro (de antes da proteção). Devolve quantas. */
export async function encryptPlainNotes(key: CryptoKey, householdId: string): Promise<number> {
  let done = 0;
  for (;;) {
    const rows = await must<{ id: string; notes: string }[]>(
      supabase
        .from('transactions')
        .select('id, notes')
        .eq('household_id', householdId)
        .not('notes', 'is', null)
        .limit(NOTES_BATCH),
    );
    for (const r of rows) {
      const notesEnc = await encryptText(key, r.notes);
      await must(
        supabase.from('transactions').update({ notes: null, notes_enc: notesEnc }).eq('id', r.id),
      );
      done++;
    }
    if (rows.length < NOTES_BATCH) return done;
  }
}

function useKeyContext() {
  const { user } = useAuth();
  const household = useHouseholdId();
  return { userId: user?.id, householdId: household.data };
}

export function useEnableProtection() {
  const qc = useQueryClient();
  const { userId, householdId } = useKeyContext();
  return useMutation({
    mutationFn: async (passphrase: string) => {
      if (!userId || !householdId) throw new Error('Domicílio não carregado');
      const key = await generateHouseholdKey();
      const keyId = crypto.randomUUID();
      const wrap = await wrapWithPassphrase(key, passphrase);
      await must(
        supabase.rpc('enable_notes_encryption', {
          p_key_id: keyId,
          p_check: await makeCheckValue(key),
          p_wrapped_key: wrap.wrappedKey,
          p_salt: wrap.salt,
          p_iterations: wrap.iterations,
        }),
      );
      await keystore.save(userId, householdId, { keyId, key });
      return encryptPlainNotes(key, householdId);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['household'] }),
  });
}

interface MemberKeyRow {
  key_id: string;
  wrapped_key: string;
  salt: string;
  iterations: number;
}

export class NoKeyCopyError extends Error {
  constructor() {
    super('Sem cópia da chave para esta pessoa');
    this.name = 'NoKeyCopyError';
  }
}

export function useUnlock() {
  const { userId, householdId } = useKeyContext();
  const protection = useProtection();
  return useMutation({
    mutationFn: async (passphrase: string) => {
      const p = protection.data;
      if (!userId || !householdId || !p) throw new Error('Proteção não carregada');
      const rows = await must<MemberKeyRow[]>(
        supabase
          .from('member_keys')
          .select('key_id, wrapped_key, salt, iterations')
          .eq('user_id', userId),
      );
      const row = rows.find((r) => r.key_id === p.key_id);
      if (!row) throw new NoKeyCopyError();
      const key = await unwrapWithPassphrase(
        { wrappedKey: row.wrapped_key, salt: row.salt, iterations: row.iterations },
        passphrase,
      );
      if (!(await verifyCheckValue(key, p.check_value))) throw new WrongPassphraseError();
      await keystore.save(userId, householdId, { keyId: p.key_id, key });
      // Observações gravadas em texto claro por um app antigo, se houver, passam a ser cifradas.
      await encryptPlainNotes(key, householdId).catch(() => 0);
    },
  });
}

/** Grava a própria cópia da chave no servidor, embrulhada pela frase da pessoa. */
export async function saveMyKeyCopy(v: {
  userId: string;
  householdId: string;
  keyId: string;
  key: CryptoKey;
  passphrase: string;
}): Promise<void> {
  const wrap = await wrapWithPassphrase(v.key, v.passphrase);
  await must(
    supabase.from('member_keys').upsert(
      {
        household_id: v.householdId,
        user_id: v.userId,
        key_id: v.keyId,
        wrapped_key: wrap.wrappedKey,
        salt: wrap.salt,
        iterations: wrap.iterations,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'household_id,user_id' },
    ),
  );
}

/** Troca a própria frase (a chave do domicílio continua a mesma). */
export function useChangePassphrase() {
  const qc = useQueryClient();
  const { userId, householdId } = useKeyContext();
  const key = useNotesKey();
  return useMutation({
    mutationFn: async (passphrase: string) => {
      if (!userId || !householdId || key.status !== 'unlocked')
        throw new Error('Chave não desbloqueada');
      await saveMyKeyCopy({ userId, householdId, keyId: key.keyId, key: key.key, passphrase });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: householdKeys.members }),
  });
}

export function useLockDevice() {
  const { userId, householdId } = useKeyContext();
  return () => (userId && householdId ? keystore.forget(userId, householdId) : Promise.resolve());
}

export function useResetProtection() {
  const qc = useQueryClient();
  const { userId, householdId } = useKeyContext();
  return useMutation({
    mutationFn: async () => {
      const n = await must<number>(supabase.rpc('reset_notes_encryption'));
      if (userId && householdId) await keystore.forget(userId, householdId);
      return n;
    },
    onSettled: () => qc.invalidateQueries(),
  });
}

/** Desembrulha a chave recebida no convite e confere com o valor do domicílio. */
export async function keyFromInvite(
  wrappedKey: string,
  secret: string,
  checkValue: string,
): Promise<CryptoKey> {
  const key = await unwrapFromInvite(wrappedKey, secret);
  if (!(await verifyCheckValue(key, checkValue))) throw new Error('Chave do convite não confere');
  return key;
}

/** Decifra uma observação; `null` quando não há chave ou não confere. */
export async function readNote(
  key: CryptoKey | null,
  notesEnc: string | null,
): Promise<string | null> {
  if (!key || !notesEnc) return null;
  try {
    return await decryptText(key, notesEnc);
  } catch {
    return null;
  }
}
