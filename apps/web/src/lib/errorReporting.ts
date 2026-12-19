/**
 * Registro de erros do app no próprio banco (tabela `client_errors`, sem serviço de terceiros).
 * Antes de sair do aparelho, a mensagem perde números, e-mails e trechos entre aspas — onde costuma
 * aparecer o que a pessoa digitou. O banco repete o saneamento.
 */
import { supabase } from './supabase';

export type ErrorKind = 'error' | 'unhandledrejection' | 'render';

const MAX_PER_SESSION = 10;

/** Mesma regra de `private.scrub_error_text` no banco. */
export function scrubErrorText(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, '[e-mail]')
    .replace(/"[^"]*"|'[^']*'|“[^”]*”/g, '"…"')
    .replace(/[0-9]+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

/** Só o caminho, sem consulta, fragmento (o convite leva um segredo ali) nem identificadores. */
export function scrubRoute(pathname: string): string {
  return pathname
    .split(/[?#]/)[0]!
    .replace(/[0-9]+/g, '#')
    .slice(0, 100);
}

/** Família e versão principal do navegador e o sistema, sem o restante do user agent. */
export function browserLabel(ua: string): string {
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Outro';
  const families: [string, RegExp][] = [
    ['Edge', /Edg\/(\d+)/],
    ['Samsung', /SamsungBrowser\/(\d+)/],
    ['Firefox', /Firefox\/(\d+)/],
    ['Chrome', /Chrome\/(\d+)/],
    ['Safari', /Version\/(\d+).*Safari/],
  ];
  for (const [name, re] of families) {
    const m = ua.match(re);
    if (m) return `${name} ${m[1]} ${os}`;
  }
  return `Outro ${os}`;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  if (typeof error === 'string') return error;
  return 'Erro desconhecido';
}

const sent = new Set<string>();

/** Envia um erro, no máximo uma vez por mensagem e dez por sessão. Nunca lança. */
export async function reportError(kind: ErrorKind, error: unknown): Promise<boolean> {
  try {
    const message = scrubErrorText(errorMessage(error));
    if (!message || sent.has(message) || sent.size >= MAX_PER_SESSION) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    const { data } = await supabase.auth.getSession();
    if (!data.session) return false;
    sent.add(message);
    const { error: rpcError } = await supabase.rpc('report_client_error', {
      p_kind: kind,
      p_message: message,
      p_route: scrubRoute(window.location.pathname),
      p_app_version: `${__APP_VERSION__}+${__APP_COMMIT__}`,
      p_browser: browserLabel(navigator.userAgent),
    });
    return !rpcError;
  } catch {
    return false;
  }
}

/** Para os testes. */
export function resetErrorReporting() {
  sent.clear();
}

export function installErrorReporting() {
  window.addEventListener('error', (e) => void reportError('error', e.error ?? e.message));
  window.addEventListener(
    'unhandledrejection',
    (e) => void reportError('unhandledrejection', e.reason),
  );
}
