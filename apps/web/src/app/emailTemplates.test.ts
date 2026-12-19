// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../../../../', import.meta.url);
const dir = new URL('supabase/templates/', root);
const config = readFileSync(new URL('supabase/config.toml', root), 'utf8');
const files = readdirSync(dir).filter((f) => f.endsWith('.html'));

const required: Record<string, string[]> = {
  'confirmation.html': ['{{ .ConfirmationURL }}'],
  'recovery.html': ['{{ .ConfirmationURL }}'],
  'email_change.html': ['{{ .ConfirmationURL }}', '{{ .NewEmail }}'],
  'magic_link.html': ['{{ .ConfirmationURL }}'],
  'reauthentication.html': ['{{ .Token }}'],
};

describe('modelos de e-mail do Auth', () => {
  it('existe um modelo para cada e-mail que o app pode disparar', () => {
    expect(files.sort()).toEqual(Object.keys(required).sort());
  });

  it.each(files)('%s: pt-BR, com as variáveis certas e sem recursos externos', (file) => {
    const html = readFileSync(new URL(file, dir), 'utf8');
    expect(html).toContain('<html lang="pt-BR">');
    for (const v of required[file]!) expect(html).toContain(v);
    // Nenhuma imagem ou link fixo: só os endereços que o Supabase preenche.
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/<img|<script/i);
    expect(html).toContain('nunca pede senha de banco');
  });

  it('config.toml aponta para todos os modelos, com assunto em pt-BR', () => {
    for (const file of files) {
      const name = file.replace('.html', '');
      const block = config.split(`[auth.email.template.${name}]`)[1];
      expect(block, name).toBeDefined();
      expect(block!).toContain(`content_path = "./supabase/templates/${file}"`);
      expect(block!.match(/subject = "([^"]+)"/)![1]).toContain('ContAI');
    }
  });
});
