import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { parseInviteFragment, type InviteLink } from '@contai/crypto';
import { formatDateBR } from '@contai/shared';
import { Banner, Button, buttonClass } from '../../design-system';
import { supabase } from '../../lib/supabase';
import { useSyncState } from '../../sync/SyncProvider';
import { useAuth } from '../auth/AuthProvider';
import { AuthLayout } from '../auth/AuthLayout';
import { SplashScreen } from '../welcome/SplashScreen';
import { useProfile } from '../settings/profile';
import {
  acceptInvite,
  afterHouseholdChange,
  householdErrorMessage,
  keyFromInvite,
  saveMyKeyCopy,
  useInvitePreview,
  type InvitePreview,
} from './api';
import { keystore } from './keystore';
import { PassphraseForm } from './NotesProtectionCard';
import { clearPendingInvite, readPendingInvite, savePendingInvite } from './pendingInvite';
import styles from './Household.module.css';

/** Lê o link do fragmento (e o tira da barra de endereço) ou retoma o convite guardado. */
function useInviteLink(): InviteLink | null {
  const [link] = useState<InviteLink | null>(() => {
    const fromHash = parseInviteFragment(window.location.hash);
    if (fromHash) {
      savePendingInvite(fromHash);
      // O segredo não deve ficar no histórico do navegador.
      window.history.replaceState(null, '', window.location.pathname);
      return fromHash;
    }
    return readPendingInvite();
  });
  return link;
}

const STATUS_TEXT: Record<string, string> = {
  not_found: 'Este convite não existe. Confira se o link foi copiado inteiro.',
  expired: 'Este convite venceu. Peça um link novo a quem convidou você.',
  used: 'Este convite já foi usado. Peça um link novo a quem convidou você.',
  revoked: 'Este convite foi cancelado por quem o criou.',
};

export function InvitePage() {
  const { session } = useAuth();
  const link = useInviteLink();

  if (session === undefined) return <SplashScreen />;
  if (!link) {
    return (
      <AuthLayout title="Convite" backTo="/">
        <Banner tone="negative">Link de convite inválido ou incompleto.</Banner>
        <Link to="/" className={buttonClass({ block: true })}>
          Ir para o início
        </Link>
      </AuthLayout>
    );
  }
  if (!session) {
    return (
      <AuthLayout
        title="Você recebeu um convite"
        subtitle="Para participar de um domicílio no ContAI, entre na sua conta ou crie uma."
      >
        <p className={styles.muted}>O convite fica guardado neste navegador por até 1 dia.</p>
        <Link to="/entrar" state={{ from: '/convite' }} className={buttonClass({ block: true })}>
          Entrar
        </Link>
        <Link
          to="/cadastro"
          state={{ from: '/convite' }}
          className={buttonClass({ variant: 'secondary', block: true })}
        >
          Criar conta
        </Link>
      </AuthLayout>
    );
  }
  return <SignedInInvite link={link} userId={session.user.id} />;
}

type Step =
  | { kind: 'preview' }
  | {
      kind: 'key';
      householdId: string;
      keyId: string;
      wrappedKey: string;
      mode: 'join' | 'recover';
    };

function SignedInInvite({ link, userId }: { link: InviteLink; userId: string }) {
  const preview = useInvitePreview(link.token);
  const [step, setStep] = useState<Step>({ kind: 'preview' });
  const status = preview.data?.status;

  useEffect(() => {
    if (status && status !== 'valid' && status !== 'already_member') clearPendingInvite();
    if (status === 'already_member' && !preview.data?.key) clearPendingInvite();
  }, [status, preview.data?.key]);

  if (step.kind === 'key') {
    return (
      <AuthLayout title="Chave das observações" backTo="/">
        <KeyStep step={step} secret={link.secret} userId={userId} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Convite para um domicílio" backTo="/">
      {preview.isPending ? <p className={styles.muted}>Conferindo o convite…</p> : null}
      {preview.isError ? (
        <Banner tone="negative">
          Não foi possível conferir o convite. Verifique a conexão e tente de novo.
        </Banner>
      ) : null}
      {status && STATUS_TEXT[status] ? (
        <>
          <Banner tone="warning">{STATUS_TEXT[status]}</Banner>
          <Link to="/" className={buttonClass({ block: true })}>
            Ir para o início
          </Link>
        </>
      ) : null}
      {status === 'already_member' ? (
        preview.data?.key ? (
          <>
            <p>
              Você já faz parte deste domicílio. Este link traz a chave das observações protegidas.
            </p>
            <Button
              block
              onClick={async () => {
                const { data } = await supabase
                  .from('household_members')
                  .select('household_id')
                  .eq('user_id', userId);
                const hid = (data as { household_id: string }[] | null)?.[0]?.household_id;
                if (hid) {
                  setStep({
                    kind: 'key',
                    householdId: hid,
                    keyId: preview.data!.key!.key_id,
                    wrappedKey: preview.data!.key!.wrapped_key,
                    mode: 'recover',
                  });
                }
              }}
            >
              Receber a chave
            </Button>
          </>
        ) : (
          <>
            <Banner tone="info">Você já faz parte deste domicílio.</Banner>
            <Link to="/" className={buttonClass({ block: true })}>
              Ir para o início
            </Link>
          </>
        )
      ) : null}
      {status === 'valid' && preview.data ? (
        <JoinStep
          preview={preview.data}
          onJoined={async (hid) => {
            clearPendingInvite();
            const key = preview.data!.key;
            if (key) {
              setStep({
                kind: 'key',
                householdId: hid,
                keyId: key.key_id,
                wrappedKey: key.wrapped_key,
                mode: 'join',
              });
            } else {
              await afterHouseholdChange(userId);
            }
          }}
          token={link.token}
        />
      ) : null}
    </AuthLayout>
  );
}

function JoinStep({
  preview,
  token,
  onJoined,
}: {
  preview: InvitePreview;
  token: string;
  onJoined: (householdId: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const profile = useProfile();
  const unsent = useSyncState().entries.length;
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const own = preview.own;
  const fresh = own?.alone && own.transactions === 0 && !profile.data?.onboarding_completed_at;
  const needsConfirm = Boolean(own?.alone) && !fresh;
  const blocked = Boolean(own?.last_owner) || unsent > 0;

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const hid = await acceptInvite(token, Boolean(own?.alone));
      await onJoined(hid);
    } catch (e) {
      setError(householdErrorMessage(e));
      setBusy(false);
    }
  }

  return (
    <>
      <dl className={styles.facts}>
        <dt>Domicílio</dt>
        <dd>{preview.household_name}</dd>
        {preview.invited_by ? (
          <>
            <dt>Convite de</dt>
            <dd>{preview.invited_by}</dd>
          </>
        ) : null}
        <dt>Pessoas</dt>
        <dd>{preview.members}</dd>
        {preview.expires_at ? (
          <>
            <dt>Vale até</dt>
            <dd>{formatDateBR(new Date(preview.expires_at))}</dd>
          </>
        ) : null}
      </dl>
      <p className={styles.muted}>
        Ao entrar, você passa a ver e editar os lançamentos, o planejamento e as metas deste
        domicílio, e as outras pessoas veem o que você registrar.
      </p>
      {own?.last_owner ? (
        <Banner tone="warning">
          Você é a única pessoa dona do seu domicílio atual, que tem outras pessoas. Torne outra
          pessoa dona em <Link to="/domicilio">Domicílio e pessoas</Link> antes de aceitar.
        </Banner>
      ) : null}
      {unsent > 0 ? (
        <Banner tone="warning">
          Há alterações feitas sem conexão ainda não enviadas.{' '}
          <Link to="/sincronizacao">Envie ou descarte</Link> antes de aceitar.
        </Banner>
      ) : null}
      {needsConfirm ? (
        <>
          <Banner tone="warning">
            Uma conta participa de um domicílio só. Aceitar apaga seu domicílio atual
            {own?.transactions
              ? `, com ${own.transactions} lançamento${own.transactions === 1 ? '' : 's'},`
              : ''}{' '}
            o planejamento e as metas dele. Isso não pode ser desfeito.
          </Banner>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={confirm}
              onChange={(e) => setConfirm(e.target.checked)}
            />
            <span>Entendo que os dados do meu domicílio atual serão apagados.</span>
          </label>
        </>
      ) : null}
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <Button
        block
        loading={busy}
        disabled={blocked || (needsConfirm && !confirm)}
        onClick={() => void accept()}
      >
        Entrar no domicílio
      </Button>
      <Button
        block
        variant="ghost"
        onClick={() => {
          clearPendingInvite();
          navigate('/', { replace: true });
        }}
      >
        Recusar
      </Button>
    </>
  );
}

function KeyStep({
  step,
  secret,
  userId,
}: {
  step: Extract<Step, { kind: 'key' }>;
  secret: string;
  userId: string;
}) {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(passphrase: string) {
    setBusy(true);
    setError(null);
    try {
      const { data, error: e } = await supabase
        .from('household_crypto')
        .select('key_id, check_value')
        .eq('household_id', step.householdId);
      if (e) throw e;
      const protection = (data as { key_id: string; check_value: string }[])[0];
      if (!protection || protection.key_id !== step.keyId) {
        throw new Error('A chave deste link não é mais a atual. Peça um link novo.');
      }
      const key = await keyFromInvite(step.wrappedKey, secret, protection.check_value);
      await saveMyKeyCopy({
        userId,
        householdId: step.householdId,
        keyId: step.keyId,
        key,
        passphrase,
      });
      clearPendingInvite();
      if (step.mode === 'join') {
        await afterHouseholdChange(
          userId,
          { householdId: step.householdId, keyId: step.keyId, key },
          '/domicilio',
        );
      } else {
        await keystore.save(userId, step.householdId, { keyId: step.keyId, key });
        navigate('/domicilio', { replace: true });
      }
    } catch (e) {
      setError(
        e instanceof Error && e.message.startsWith('A chave')
          ? e.message
          : 'Este link não traz uma chave válida.',
      );
      setBusy(false);
    }
  }

  return (
    <>
      <p>
        As observações deste domicílio são protegidas. Escolha sua frase de segurança: ela
        desbloqueia as observações nos seus aparelhos e só você a conhece.
      </p>
      <Banner tone="warning">
        Guarde bem a frase. Se esquecer, será preciso pedir um novo link a quem é dono do domicílio.
      </Banner>
      {error ? <Banner tone="negative">{error}</Banner> : null}
      <PassphraseForm
        submitLabel="Salvar minha frase"
        loading={busy}
        onSubmit={(p) => void save(p)}
      />
      {step.mode === 'join' ? (
        <Button variant="ghost" block onClick={() => void afterHouseholdChange(userId)}>
          Continuar sem a chave
        </Button>
      ) : null}
    </>
  );
}
