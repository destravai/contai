// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../../../../', import.meta.url);
const raw = readFileSync(new URL('vercel.json', root), 'utf8');
const config = JSON.parse(raw) as {
  rewrites: { source: string; destination: string }[];
  headers: { source: string; headers: { key: string; value: string }[] }[];
};
const indexHtml = readFileSync(new URL('apps/web/index.html', root), 'utf8');

function header(name: string): string {
  const all = config.headers.find((h) => h.source === '/(.*)')?.headers ?? [];
  const found = all.find((h) => h.key === name);
  if (!found) throw new Error(`cabeçalho ausente: ${name}`);
  return found.value;
}

const csp = new Map(
  header('Content-Security-Policy')
    .split(';')
    .map((d) => d.trim().split(/\s+/))
    .map(([name, ...values]) => [name!, values] as const),
);

describe('cabeçalhos de segurança do site', () => {
  it('CSP sem execução de código inline nem eval', () => {
    for (const d of ['script-src', 'style-src', 'default-src']) {
      expect(csp.get(d), d).toEqual(["'self'"]);
    }
    const all = header('Content-Security-Policy');
    expect(all).not.toContain('unsafe-inline');
    expect(all).not.toContain('unsafe-eval');
  });

  it('conexões só com o próprio site e o projeto Supabase', () => {
    const connect = csp.get('connect-src')!;
    expect(connect[0]).toBe("'self'");
    for (const origin of connect.slice(1)) {
      expect(origin).toMatch(/^(https|wss):\/\/idbnwmoyvtfkvtugolfr\.supabase\.co$/);
    }
  });

  it('não pode ser embutido nem receber plugins', () => {
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'none'"]);
    expect(csp.has('upgrade-insecure-requests')).toBe(true);
    expect(header('X-Frame-Options')).toBe('DENY');
  });

  it('demais cabeçalhos', () => {
    expect(header('Strict-Transport-Security')).toMatch(/max-age=31536000/);
    expect(header('X-Content-Type-Options')).toBe('nosniff');
    // O link de convite leva o segredo no fragmento; mesmo assim, nenhum endereço vaza para terceiros.
    expect(header('Referrer-Policy')).toBe('no-referrer');
    expect(header('Permissions-Policy')).toContain('camera=()');
  });

  it('index.html não tem script inline (a CSP o bloquearia)', () => {
    const inline = [...indexHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)];
    expect(inline).toEqual([]);
  });

  it('rotas do app caem no index.html e só arquivos com hash ficam em cache longo', () => {
    expect(config.rewrites).toEqual([{ source: '/(.*)', destination: '/index.html' }]);
    const cached = config.headers.filter((h) =>
      h.headers.some((x) => x.key === 'Cache-Control' && x.value.includes('immutable')),
    );
    expect(cached.map((h) => h.source)).toEqual(['/assets/(.*)']);
  });

  it('os arquivos de publicação não levam segredos', () => {
    const envProd = readFileSync(new URL('apps/web/.env.production', root), 'utf8');
    for (const text of [raw, envProd]) {
      expect(text).not.toMatch(/service_role|sb_secret_|ANTHROPIC|PRIVATE/i);
    }
    for (const line of envProd.split('\n').filter((l) => /^[A-Z]/.test(l))) {
      expect(line).toMatch(/^VITE_(SUPABASE_URL|SUPABASE_PUBLISHABLE_KEY|VAPID_PUBLIC_KEY)=/);
    }
  });
});
