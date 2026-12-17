import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Banner, Button, TextField } from '../../design-system';
import { supabase } from '../../lib/supabase';
import { authErrorMessage, validatePassword } from '../../lib/auth-errors';
import { useAuth } from './AuthProvider';
import { SplashScreen } from '../welcome/SplashScreen';
import { AuthLayout } from './AuthLayout';
import styles from './Auth.module.css';

/** Destino do link de recuperação: o Supabase cria uma sessão temporária a partir da URL. */
export function ResetPasswordPage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (session === undefined) return <SplashScreen />;

  if (!session) {
    return (
      <AuthLayout title="Link expirado" backTo="/entrar">
        <Banner tone="warning">Este link de recuperação não é mais válido. Peça um novo.</Banner>
        <Link to="/esqueci-senha" className={styles.footer}>
          Enviar novo link
        </Link>
      </AuthLayout>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const pwError = validatePassword(password);
    if (pwError) return setError(pwError);
    setError(null);
    setLoading(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (err) return setError(authErrorMessage(err));
    navigate('/', { replace: true });
  }

  return (
    <AuthLayout title="Nova senha" backTo="/entrar">
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        {error ? <Banner tone="negative">{error}</Banner> : null}
        <TextField
          label="Nova senha"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="Mínimo de 8 caracteres, com letras e números."
        />
        <Button type="submit" block loading={loading}>
          Salvar nova senha
        </Button>
      </form>
    </AuthLayout>
  );
}
