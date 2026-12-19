// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../../../../', import.meta.url);
const toml = readFileSync(new URL('netlify.toml', root), 'utf8');
const indexHtml = readFileSync(new URL('apps/web/index.html', root), 'utf8');

function header(name: string): string {
  const m = toml.match(new RegExp(`^\\s*${name} = "([^"]+)"`, 'm'));
  if (!m) throw new Error(`cabeçalho ausente: ${name}`);
  return m[1]!;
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

  it('o arquivo publicado não leva segredos', () => {
    expect(toml).not.toMatch(/service_role|sb_secret_|ANTHROPIC|PRIVATE/i);
  });
});
