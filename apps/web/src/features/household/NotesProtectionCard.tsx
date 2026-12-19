import { useState, type FormEvent } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import { passphraseProblem, WrongPassphraseError } from '@contai/crypto';
import { Banner, Button, Card, TextField } from '../../design-system';
import {
  householdErrorMessage,
  NoKeyCopyError,
  useChangePassphrase,
  useEnableProtection,
  useLockDevice,
  useMembers,
  useNotesKey,
  useResetProtection,
  useUnlock,
} from './api';
import styles from './Household.module.css';

/** Frase nova + confirmação, com as regras mínimas. */
export function PassphraseForm({
  submitLabel,
  loading,
  onSubmit,
  hint,
}: {
  submitLabel: string;
  loading: boolean;
  onSubmit: (passphrase: string) => void;
  hint?: string;
}) {
  const [value, setValue] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const problem = passphraseProblem(value);
    if (problem) return setError(problem);
    if (value !== repeat) return setError('As duas frases não são iguais.');
    setError(null);
    onSubmit(value);
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <TextField
        label="Frase de segurança"
        type="password"
        autoComplete="new-password"
        value={value}
        hint={hint ?? 'Ao menos 10 caracteres. Use uma frase que só você saiba.'}
        error={error}
        onChange={(e) => setValue(e.target.value)}
      />
      <TextField
        label="Repita a frase"
        type="password"
        autoComplete="new-password"
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
      />
      <Button type="submit" loading={loading}>
        {submitLabel}
      </Button>
    </form>
  );
}

export function NotesProtectionCard() {
  const key = useNotesKey();
  const members = useMembers();
  const me = members.data?.find((m) => m.is_me);
  const isOwner = me?.role === 'owner';

  return (
    <Card className={styles.section}>
      <h2 className={styles.sectionTitle}>Proteção das observações</h2>
      <p className={styles.muted}>
        Com a proteção ligada, as observações dos lançamentos são cifradas neste aparelho antes de
        sair dele. O servidor do ContAI guarda só texto ilegível; cada pessoa desbloqueia com a
        própria frase. Valores, datas, estabelecimentos e categorias continuam legíveis para o app
        calcular o painel.
      </p>
      {key.status === 'loading' ? <p className={styles.muted}>Carregando…</p> : null}
      {key.status === 'off' ? <ProtectionOff isOwner={isOwner} /> : null}
      {key.status === 'locked' ? (
        <ProtectionLocked isOwner={isOwner} hasCopy={me?.has_key ?? false} />
      ) : null}
      {key.status === 'unlocked' ? <ProtectionUnlocked /> : null}
      {key.status !== 'off' && key.status !== 'loading' && isOwner && members.data ? (
        <MissingKeys
          names={members.data
            .filter((m) => !m.has_key)
            .map((m) => m.display_name ?? 'Pessoa sem nome')}
        />
      ) : null}
    </Card>
  );
}

function MissingKeys({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <p className={styles.muted}>
      Sem a chave ainda: {names.join(', ')}. Gere um link em “Convidar” e envie para essa pessoa
      receber a chave.
    </p>
  );
}

function ProtectionOff({ isOwner }: { isOwner: boolean }) {
  const enable = useEnableProtection();
  if (!isOwner) {
    return (
      <p className={styles.muted}>
        A proteção está desligada. Só quem é dono do domicílio pode ligá-la.
      </p>
    );
  }
  if (enable.isSuccess) {
    return (
      <Banner tone="positive">
        Proteção ligada.{' '}
        {enable.data > 0 ? `${enable.data} observações existentes foram cifradas.` : ''}
      </Banner>
    );
  }
  return (
    <>
      <Banner tone="warning">
        Se todas as pessoas esquecerem a frase, as observações protegidas não podem ser recuperadas
        — nem pelo ContAI.
      </Banner>
      {enable.isError ? (
        <Banner tone="negative">{householdErrorMessage(enable.error)}</Banner>
      ) : null}
      <PassphraseForm
        submitLabel="Ligar proteção"
        loading={enable.isPending}
        onSubmit={(p) => enable.mutate(p)}
      />
    </>
  );
}

function ProtectionLocked({ isOwner, hasCopy }: { isOwner: boolean; hasCopy: boolean }) {
  const unlock = useUnlock();
  const reset = useResetProtection();
  const [passphrase, setPassphrase] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const error = unlock.error
    ? unlock.error instanceof WrongPassphraseError
      ? 'Frase incorreta.'
      : unlock.error instanceof NoKeyCopyError
        ? 'Você ainda não tem a chave. Peça a quem é dono um link.'
        : 'Não foi possível desbloquear. Verifique a conexão.'
    : null;

  return (
    <>
      <Banner tone="info">As observações estão trancadas neste aparelho.</Banner>
      {hasCopy ? (
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            unlock.mutate(passphrase);
          }}
        >
          <TextField
            label="Sua frase de segurança"
            type="password"
            autoComplete="current-password"
            value={passphrase}
            error={error}
            onChange={(e) => setPassphrase(e.target.value)}
          />
          <Button
            type="submit"
            icon={<LockOpen size={18} />}
            loading={unlock.isPending}
            disabled={!passphrase}
          >
            Desbloquear neste aparelho
          </Button>
        </form>
      ) : (
        <p className={styles.muted}>
          Você ainda não tem a chave. Peça a quem é dono do domicílio um link de convite: ao
          abri-lo, você recebe a chave e escolhe sua frase.
        </p>
      )}
      <details>
        <summary className={styles.muted}>Esqueci minha frase</summary>
        <div className={styles.form}>
          <p className={styles.muted}>
            Peça a quem é dono do domicílio um novo link: com ele você recebe a chave de novo e
            escolhe outra frase.
          </p>
          {isOwner ? (
            <>
              <p className={styles.muted}>
                Se ninguém mais tem a chave, é possível redefinir a proteção: todas as observações
                protegidas são apagadas e a proteção é desligada.
              </p>
              {reset.isError ? (
                <Banner tone="negative">{householdErrorMessage(reset.error)}</Banner>
              ) : null}
              {reset.isSuccess ? (
                <Banner tone="positive">
                  Proteção redefinida. {reset.data} observações foram apagadas.
                </Banner>
              ) : (
                <Button
                  variant="danger"
                  size="small"
                  loading={reset.isPending}
                  onClick={() => (confirmReset ? reset.mutate() : setConfirmReset(true))}
                >
                  {confirmReset ? 'Apagar observações protegidas e desligar' : 'Redefinir proteção'}
                </Button>
              )}
            </>
          ) : null}
        </div>
      </details>
    </>
  );
}

function ProtectionUnlocked() {
  const lock = useLockDevice();
  const change = useChangePassphrase();
  const [changing, setChanging] = useState(false);

  return (
    <>
      <Banner tone="positive">Proteção ligada e desbloqueada neste aparelho.</Banner>
      {change.isSuccess ? <Banner tone="positive">Frase trocada.</Banner> : null}
      {change.isError ? <Banner tone="negative">Não foi possível trocar a frase.</Banner> : null}
      {changing && !change.isSuccess ? (
        <PassphraseForm
          submitLabel="Salvar nova frase"
          loading={change.isPending}
          onSubmit={(p) => change.mutate(p)}
        />
      ) : null}
      <div className={styles.actions}>
        <Button
          size="small"
          variant="secondary"
          icon={<Lock size={16} />}
          onClick={() => void lock()}
        >
          Trancar este aparelho
        </Button>
        {!changing ? (
          <Button size="small" variant="ghost" onClick={() => setChanging(true)}>
            Trocar minha frase
          </Button>
        ) : null}
      </div>
      <p className={styles.muted}>
        Em aparelhos compartilhados, tranque ao terminar. Sair da conta também apaga a chave deste
        aparelho.
      </p>
    </>
  );
}
