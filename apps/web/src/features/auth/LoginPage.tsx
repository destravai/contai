import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Banner, Button, TextField } from '../../design-system';
import { supabase } from '../../lib/supabase';
import { authErrorMessage, validateEmail } from '../../lib/auth-errors';
import { AuthLayout } from './AuthLayout';
import styles from './Auth.module.css';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [params] = useSearchParams();
  const accountDeleted = params.get('conta') === 'excluida';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const emailError = validateEmail(email);
    if (emailError) return setError(emailError);
    if (!password) return setError('Informe sua senha.');
    setError(null);
    setLoading(true);
    const { error: err } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setLoading(false);
    // Em caso de sucesso, o AuthProvider recebe a sessão e o guard redireciona.
    if (err) setError(authErrorMessage(err));
  }

  return (
    <AuthLayout title="Entrar" subtitle="Que bom te ver de novo.">
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        {accountDeleted && !error ? (
          <Banner tone="positive">
            Sua conta foi excluída e os dados deste aparelho foram apagados.
          </Banner>
        ) : null}
        {error ? <Banner tone="negative">{error}</Banner> : null}
        <TextField
          label="E-mail"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <TextField
          label="Senha"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <Link to="/esqueci-senha" className={styles.inlineLink}>
          Esqueci minha senha
        </Link>
        <Button type="submit" block loading={loading}>
          Entrar
        </Button>
      </form>
      <p className={styles.footer}>
        Ainda não tem conta? <Link to="/cadastro">Criar conta</Link>
      </p>
    </AuthLayout>
  );
}
