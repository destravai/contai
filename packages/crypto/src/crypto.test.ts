import { describe, expect, it } from 'vitest';
import {
  buildInviteUrl,
  decryptText,
  DecryptError,
  encryptText,
  fromBase64Url,
  generateHouseholdKey,
  makeCheckValue,
  MAX_CIPHERTEXT_LENGTH,
  newInviteSecret,
  parseInviteFragment,
  passphraseProblem,
  toBase64Url,
  TooLongError,
  unwrapFromInvite,
  unwrapWithPassphrase,
  verifyCheckValue,
  wrapForInvite,
  wrapWithPassphrase,
  WrongPassphraseError,
} from './index';

// Iterações baixas só nos testes, para não levar segundos por caso.
const FAST = 1000;
const FORMAT = /^v1\.[A-Za-z0-9_-]+$/;

describe('base64url', () => {
  it('ida e volta, sem padding', () => {
    for (const n of [0, 1, 2, 3, 31, 32, 33]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) % 256);
      const text = toBase64Url(bytes);
      expect(text).toMatch(/^[A-Za-z0-9_-]*$/);
      expect(Array.from(fromBase64Url(text))).toEqual(Array.from(bytes));
    }
  });
  it('recusa caracteres fora do alfabeto', () => {
    expect(() => fromBase64Url('abc+/=')).toThrow(DecryptError);
  });
});

describe('observações', () => {
  it('cifra e decifra, com acentos e emoji', async () => {
    const key = await generateHouseholdKey();
    const text = 'Presente da vó — pago em 3x 🎁';
    const enc = await encryptText(key, text);
    expect(enc).toMatch(FORMAT);
    expect(enc).not.toContain('vó');
    expect(await decryptText(key, enc)).toBe(text);
  });

  it('cada cifragem usa um IV novo', async () => {
    const key = await generateHouseholdKey();
    expect(await encryptText(key, 'igual')).not.toBe(await encryptText(key, 'igual'));
  });

  it('chave errada ou texto adulterado não decifram', async () => {
    const key = await generateHouseholdKey();
    const other = await generateHouseholdKey();
    const enc = await encryptText(key, 'segredo');
    await expect(decryptText(other, enc)).rejects.toBeInstanceOf(DecryptError);
    const bytes = fromBase64Url(enc.slice(3));
    bytes[bytes.length - 1]! ^= 1;
    await expect(decryptText(key, `v1.${toBase64Url(bytes)}`)).rejects.toBeInstanceOf(DecryptError);
    await expect(decryptText(key, 'v2.' + enc.slice(3))).rejects.toBeInstanceOf(DecryptError);
    await expect(decryptText(key, 'lixo')).rejects.toBeInstanceOf(DecryptError);
  });

  it('500 caracteres comuns cabem na coluna; texto enorme é recusado', async () => {
    const key = await generateHouseholdKey();
    expect((await encryptText(key, 'ação '.repeat(100))).length).toBeLessThanOrEqual(
      MAX_CIPHERTEXT_LENGTH,
    );
    await expect(encryptText(key, '🎁'.repeat(500))).rejects.toBeInstanceOf(TooLongError);
  });

  it('valor de conferência só confere com a chave certa', async () => {
    const key = await generateHouseholdKey();
    const check = await makeCheckValue(key);
    expect(check).toMatch(FORMAT);
    expect(await verifyCheckValue(key, check)).toBe(true);
    expect(await verifyCheckValue(await generateHouseholdKey(), check)).toBe(false);
    expect(await verifyCheckValue(key, await encryptText(key, 'outra coisa'))).toBe(false);
  });
});

describe('frase da pessoa', () => {
  it('embrulha e desembrulha a mesma chave', async () => {
    const key = await generateHouseholdKey();
    const wrap = await wrapWithPassphrase(key, 'uma frase bem longa', FAST);
    expect(wrap.wrappedKey).toMatch(FORMAT);
    expect(wrap.wrappedKey.length).toBeLessThanOrEqual(200);
    expect(wrap.salt).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    const back = await unwrapWithPassphrase(wrap, 'uma frase bem longa');
    expect(await decryptText(back, await encryptText(key, 'ok'))).toBe('ok');
  });

  it('frase errada dá WrongPassphraseError', async () => {
    const wrap = await wrapWithPassphrase(
      await generateHouseholdKey(),
      'uma frase bem longa',
      FAST,
    );
    await expect(unwrapWithPassphrase(wrap, 'outra frase longa')).rejects.toBeInstanceOf(
      WrongPassphraseError,
    );
  });

  it('acentos em formas Unicode diferentes valem a mesma frase', async () => {
    const key = await generateHouseholdKey();
    const wrap = await wrapWithPassphrase(key, 'coração da família', FAST);
    await expect(
      unwrapWithPassphrase(wrap, 'coração da família'.normalize('NFD')),
    ).resolves.toBeDefined();
  });

  it('regras mínimas da frase', () => {
    expect(passphraseProblem('curta')).toMatch(/10 caracteres/);
    expect(passphraseProblem('aaaaaaaaaaaa')).toMatch(/repetir/);
    expect(passphraseProblem('minha casa azul')).toBeNull();
  });
});

describe('convites', () => {
  it('chave embrulhada pelo segredo do link', async () => {
    const key = await generateHouseholdKey();
    const secret = newInviteSecret();
    const wrapped = await wrapForInvite(key, secret);
    expect(wrapped).toMatch(FORMAT);
    const back = await unwrapFromInvite(wrapped, secret);
    expect(await decryptText(back, await encryptText(key, 'x'))).toBe('x');
    await expect(unwrapFromInvite(wrapped, newInviteSecret())).rejects.toBeInstanceOf(DecryptError);
  });

  it('monta e lê o link, com token e segredo só no fragmento', () => {
    const link = { token: 'a'.repeat(43), secret: newInviteSecret() };
    const url = buildInviteUrl('https://contai.app/', link);
    expect(url).toBe(`https://contai.app/convite#${link.token}.${link.secret}`);
    expect(parseInviteFragment(new URL(url).hash)).toEqual(link);
  });

  it('fragmento malformado é ignorado', () => {
    expect(parseInviteFragment('')).toBeNull();
    expect(parseInviteFragment('#abc.def')).toBeNull();
    expect(parseInviteFragment(`#${'a'.repeat(43)}`)).toBeNull();
    expect(parseInviteFragment(`#${'a'.repeat(43)}.${'b'.repeat(43)}.c`)).toBeNull();
  });
});
