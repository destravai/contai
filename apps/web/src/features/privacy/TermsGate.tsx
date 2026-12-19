import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Banner, Button, Wordmark } from '../../design-system';
import { useAuth } from '../auth/AuthProvider';
import { SplashScreen } from '../welcome/SplashScreen';
import { useAcceptTerms, useTermsAcceptance } from './acceptance';
import { POLICY_VERSION } from './policy';
import styles from '../auth/Auth.module.css';

/**
 * Só deixa entrar no app quem aceitou a versão atual dos Termos e da Política. Quem marcou o aceite
 * no cadastro tem o registro gravado aqui, no primeiro acesso. Sem conexão (e sem cópia local da
 * resposta), não bloqueia: o pedido volta a ser feito na próxima abertura.
 */
export function TermsGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const status = useTermsAcceptance();
  const accept = useAcceptTerms();
  const fromSignup = user?.user_metadata?.terms_version === POLICY_VERSION;
  const needs = status.isSuccess && status.data !== POLICY_VERSION;
  const autoAccept = needs && fromSignup && !accept.isError;

  useEffect(() => {
    if (autoAccept && accept.isIdle) accept.mutate();
  }, [autoAccept, accept]);

  if (status.isPending) return <SplashScreen />;
  if (status.isError || !needs) return <>{children}</>;
  if (autoAccept) return <SplashScreen />;
  return <AcceptTermsScreen changed={status.data !== null} />;
}

function AcceptTermsScreen({ changed }: { changed: boolean }) {
  const { signOut } = useAuth();
  const accept = useAcceptTerms();
  const [checked, setChecked] = useState(false);
  return (
    <main className={styles.page}>
      <div className={styles.top}>
        <span style={{ width: 40 }} />
        <Wordmark />
        <span style={{ width: 40 }} />
      </div>
      <div className={styles.body}>
        <div className={styles.title}>
          <h1>{changed ? 'Os termos mudaram' : 'Antes de começar'}</h1>
          <p className={styles.subtitle}>
            {changed
              ? 'Atualizamos os Termos de uso e a Política de privacidade. Leia e aceite para continuar.'
              : 'Leia e aceite os Termos de uso e a Política de privacidade para usar o ContAI.'}
          </p>
        </div>
        <div className={styles.form}>
          <p>
            <Link to="/termos" target="_blank" rel="noopener">
              Termos de uso
            </Link>{' '}
            ·{' '}
            <Link to="/politica" target="_blank" rel="noopener">
              Política de privacidade
            </Link>
          </p>
          {accept.isError ? (
            <Banner tone="negative">Não foi possível registrar o aceite. Tente de novo.</Banner>
          ) : null}
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
            />
            Li e aceito os Termos de uso e a Política de privacidade.
          </label>
          <Button
            block
            disabled={!checked}
            loading={accept.isPending}
            onClick={() => accept.mutate()}
          >
            Aceitar e continuar
          </Button>
          <Button block variant="ghost" onClick={() => void signOut()}>
            Sair
          </Button>
        </div>
      </div>
    </main>
  );
}
