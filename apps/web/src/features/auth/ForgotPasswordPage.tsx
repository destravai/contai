import { useState, type FormEvent } from 'react';
import { Banner, Button, TextField } from '../../design-system';
import { supabase } from '../../lib/supabase';
import { authErrorMessage, validateEmail } from '../../lib/auth-errors';
import { AuthLayout } from './AuthLayout';
import styles from './Auth.module.css';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const emailError = validateEmail(email);
    if (emailError) return setError(emailError);
    setError(null);
    setLoading(true);
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/redefinir-senha`,
    });
    setLoading(false);
    if (err) return setError(authErrorMessage(err));
    setSent(true);
  }

  return (
    <AuthLayout
      title="Recuperar senha"
      subtitle="Enviaremos um link para você criar uma nova senha."
      backTo="/entrar"
    >
      {sent ? (
        <Banner tone="positive">
          Se houver uma conta com esse e-mail, o link chegará em instantes. Confira também a caixa
          de spam.
        </Banner>
      ) : (
        <form className={styles.form} onSubmit={onSubmit} noValidate>
          {error ? <Banner tone="negative">{error}</Banner> : null}
          <TextField
            label="E-mail"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" block loading={loading}>
            Enviar link
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
