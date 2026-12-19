import { useState, type FormEvent } from 'react';
import { Copy, LogOut, Share2, UserPlus } from 'lucide-react';
import { Link } from 'react-router';
import { formatDateBR } from '@contai/shared';
import { Banner, Button, Card } from '../../design-system';
import { useSyncState } from '../../sync/SyncProvider';
import {
  householdErrorMessage,
  inviteState,
  useCreateInvite,
  useInvites,
  useLeaveHousehold,
  useMembers,
  useRemoveMember,
  useRevokeInvite,
  useSetMemberRole,
  type Member,
} from './api';
import { NotesProtectionCard } from './NotesProtectionCard';
import styles from './Household.module.css';

export function HouseholdPage() {
  const members = useMembers();
  const me = members.data?.find((m) => m.is_me);
  const isOwner = me?.role === 'owner';

  return (
    <div className={styles.page}>
      <h1>Domicílio e pessoas</h1>
      <p className={styles.muted}>
        Quem faz parte do domicílio vê e edita os mesmos lançamentos, planejamento e metas.
      </p>

      <Card className={styles.section}>
        <h2 className={styles.sectionTitle}>Pessoas</h2>
        {members.isPending ? <p className={styles.muted}>Carregando…</p> : null}
        {members.isError ? (
          <Banner tone="negative">
            Não foi possível carregar as pessoas. Verifique a conexão.
          </Banner>
        ) : null}
        {members.data ? (
          <ul className={styles.list}>
            {members.data.map((m) => (
              <MemberRow key={m.user_id} member={m} canManage={isOwner} />
            ))}
          </ul>
        ) : null}
      </Card>

      {isOwner ? <InviteCard /> : null}
      <NotesProtectionCard />
      {members.data && members.data.length > 1 ? <LeaveCard /> : null}
    </div>
  );
}

function MemberRow({ member, canManage }: { member: Member; canManage: boolean }) {
  const setRole = useSetMemberRole();
  const remove = useRemoveMember();
  const [confirming, setConfirming] = useState(false);
  const name = member.display_name?.trim() || 'Pessoa sem nome';
  const error = setRole.error ?? remove.error;

  return (
    <li className={styles.member}>
      <div className={styles.who}>
        <span className={styles.name}>
          {name}
          {member.is_me ? ' (você)' : ''}
        </span>
        <span className={styles.tags}>
          <span className={styles.tag}>{member.role === 'owner' ? 'Dono' : 'Membro'}</span>
          <span className={styles.tag}>Desde {formatDateBR(new Date(member.joined_at))}</span>
        </span>
      </div>
      {canManage && !member.is_me ? (
        <div className={styles.actions}>
          {confirming ? (
            <>
              <Button
                size="small"
                variant="danger"
                loading={remove.isPending}
                onClick={() => remove.mutate(member.user_id)}
              >
                Confirmar remoção
              </Button>
              <Button size="small" variant="ghost" onClick={() => setConfirming(false)}>
                Cancelar
              </Button>
            </>
          ) : (
            <>
              <Button
                size="small"
                variant="secondary"
                loading={setRole.isPending}
                onClick={() =>
                  setRole.mutate({
                    userId: member.user_id,
                    role: member.role === 'owner' ? 'member' : 'owner',
                  })
                }
              >
                {member.role === 'owner' ? 'Tornar membro' : 'Tornar dono'}
              </Button>
              <Button size="small" variant="ghost" onClick={() => setConfirming(true)}>
                Remover
              </Button>
            </>
          )}
        </div>
      ) : null}
      {confirming ? (
        <p className={styles.muted}>
          {name} deixa de ver os dados deste domicílio e começa um domicílio novo, vazio.
        </p>
      ) : null}
      {error ? <Banner tone="negative">{householdErrorMessage(error)}</Banner> : null}
    </li>
  );
}

function InviteCard() {
  const invites = useInvites(true);
  const create = useCreateInvite();
  const revoke = useRevokeInvite();
  const [copied, setCopied] = useState(false);
  const open = (invites.data ?? []).filter((i) => inviteState(i) === 'open');
  const link = create.data;

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Card className={styles.section}>
      <h2 className={styles.sectionTitle}>Convidar</h2>
      <p className={styles.muted}>
        O link vale por 7 dias e só pode ser usado uma vez. Envie só para quem vai participar do
        domicílio. Também serve para entregar a chave das observações a quem já faz parte.
      </p>
      {link ? (
        <div className={styles.link}>
          <span>{link.url}</span>
          <span className={styles.muted}>Vale até {formatDateBR(new Date(link.expiresAt))}.</span>
          <div className={styles.actions}>
            <Button
              size="small"
              variant="secondary"
              icon={<Copy size={16} />}
              onClick={() => void copy()}
            >
              {copied ? 'Copiado' : 'Copiar'}
            </Button>
            {typeof navigator.share === 'function' ? (
              <Button
                size="small"
                variant="secondary"
                icon={<Share2 size={16} />}
                onClick={() =>
                  void navigator
                    .share({ title: 'Convite para o ContAI', url: link.url })
                    .catch(() => undefined)
                }
              >
                Compartilhar
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {create.isError ? (
        <Banner tone="negative">{householdErrorMessage(create.error)}</Banner>
      ) : null}
      <Button
        icon={<UserPlus size={18} />}
        loading={create.isPending}
        onClick={() => {
          setCopied(false);
          create.mutate();
        }}
      >
        {link ? 'Gerar outro link' : 'Gerar link de convite'}
      </Button>
      {open.length > 0 ? (
        <ul className={styles.list}>
          {open.map((i) => (
            <li key={i.id} className={styles.member}>
              <div className={styles.who}>
                <span>Convite de {formatDateBR(new Date(i.created_at))}</span>
                <span className={styles.muted}>
                  Vale até {formatDateBR(new Date(i.expires_at))}
                  {i.with_key ? ' · leva a chave das observações' : ''}
                </span>
              </div>
              <Button
                size="small"
                variant="ghost"
                loading={revoke.isPending && revoke.variables === i.id}
                onClick={() => revoke.mutate(i.id)}
              >
                Cancelar
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function LeaveCard() {
  const leave = useLeaveHousehold();
  const unsent = useSyncState().entries.length;
  const [confirming, setConfirming] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!confirming) setConfirming(true);
    else leave.mutate();
  }

  return (
    <Card className={styles.section}>
      <h2 className={styles.sectionTitle}>Sair do domicílio</h2>
      <p className={styles.muted}>
        Você deixa de ver os dados deste domicílio, que continuam com as outras pessoas. Sua conta
        começa um domicílio novo, vazio.
      </p>
      {unsent > 0 ? (
        <Banner tone="warning">
          Há alterações feitas sem conexão ainda não enviadas.{' '}
          <Link to="/sincronizacao">Envie ou descarte</Link> antes de sair.
        </Banner>
      ) : null}
      {leave.isError ? <Banner tone="negative">{householdErrorMessage(leave.error)}</Banner> : null}
      <form onSubmit={submit}>
        <Button
          type="submit"
          variant="danger"
          block
          icon={<LogOut size={18} />}
          loading={leave.isPending}
          disabled={unsent > 0}
        >
          {confirming ? 'Confirmar saída' : 'Sair do domicílio'}
        </Button>
      </form>
    </Card>
  );
}
