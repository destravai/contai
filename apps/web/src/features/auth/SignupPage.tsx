import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Banner, Button, TextField } from '../../design-system';
import { supabase } from '../../lib/supabase';
import { authErrorMessage, validateEmail, validatePassword } from '../../lib/auth-errors';
import { AuthLayout } from './AuthLayout';
import styles from './Auth.module.css';

export function SignupPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
    form?: string;
  }>({});
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const next = {
      name: name.trim() ? undefined : 'Como podemos te chamar?',
      email: validateEmail(email) ?? undefined,
      password: validatePassword(password) ?? undefined,
    };
    setErrors(next);
    if (next.name || next.email || next.password) return;

    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { display_name: name.trim() },
        emailRedirectTo: `${window.location.origin}/`,
      },
    });
    setLoading(false);
    if (error) return setErrors({ form: authErrorMessage(error) });
    // Sem sessão = confirmação de e-mail exigida pelo projeto.
    if (!data.session) setSentTo(email.trim());
  }

  if (sentTo) {
    return (
      <AuthLayout title="Confira seu e-mail" backTo="/entrar">
        <Banner tone="positive">
          Enviamos um link de confirmação para <strong>{sentTo}</strong>. Abra-o neste aparelho para
          ativar sua conta.
        </Banner>
        <p className={styles.footer}>
          Já confirmou? <Link to="/entrar">Entrar</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Criar conta"
      subtitle="Leva menos de um minuto. Depois, configuramos seu mês juntos."
    >
      <form className={styles.form} onSubmit={onSubmit} noValidate>
        {errors.form ? <Banner tone="negative">{errors.form}</Banner> : null}
        <TextField
          label="Seu nome"
          autoComplete="given-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
          maxLength={80}
        />
        <TextField
          label="E-mail"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
        />
        <TextField
          label="Senha"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          hint="Mínimo de 8 caracteres, com letras e números."
        />
        <Button type="submit" block loading={loading}>
          Criar conta
        </Button>
        <p className={styles.legal}>
          Não pedimos senha de banco nem acesso ao seu internet banking.
        </p>
      </form>
      <p className={styles.footer}>
        Já tem conta? <Link to="/entrar">Entrar</Link>
      </p>
    </AuthLayout>
  );
}
