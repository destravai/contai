/** Traduz erros do Supabase Auth para mensagens em pt-BR, sem expor detalhes internos. */
export function authErrorMessage(error: unknown): string {
  const code = (error as { code?: string } | null)?.code ?? '';
  const message = (error as { message?: string } | null)?.message ?? '';

  const byCode: Record<string, string> = {
    invalid_credentials: 'E-mail ou senha incorretos.',
    email_not_confirmed: 'Confirme seu e-mail pelo link que enviamos antes de entrar.',
    user_already_exists: 'Já existe uma conta com este e-mail. Tente entrar.',
    email_exists: 'Já existe uma conta com este e-mail. Tente entrar.',
    weak_password: 'Senha fraca. Use pelo menos 8 caracteres, com letras e números.',
    over_email_send_rate_limit: 'Muitos e-mails enviados. Aguarde alguns minutos e tente de novo.',
    over_request_rate_limit: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.',
    same_password: 'A nova senha precisa ser diferente da atual.',
    validation_failed: 'Confira os dados informados.',
    email_address_invalid: 'Informe um e-mail válido.',
    signup_disabled: 'Novos cadastros estão temporariamente desativados.',
  };
  if (byCode[code]) return byCode[code];
  if (/fetch|network/i.test(message)) return 'Sem conexão com o servidor. Verifique sua internet.';
  return 'Não foi possível concluir agora. Tente novamente.';
}

export const MIN_PASSWORD_LENGTH = 8;

export function validatePassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH)
    return `Use pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Use letras e números.';
  return null;
}

export function validateEmail(email: string): string | null {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : 'Informe um e-mail válido.';
}
