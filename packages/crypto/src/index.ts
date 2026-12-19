// Cifragem das observações no aparelho (WebCrypto). O servidor só recebe texto cifrado, a chave
// do domicílio embrulhada pela frase de cada pessoa e, nos convites, embrulhada por um segredo que
// viaja só no fragmento (#) do link.
//
// Formato de tudo que é cifrado: "v1." + base64url(iv de 12 bytes || texto cifrado AES-GCM).

const VERSION = 'v1';
const IV_BYTES = 12;
const KEY_BYTES = 32;
/** PBKDF2-SHA256; recomendação OWASP (2023) para SHA-256. */
export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 10;
/** Limite da coluna notes_enc no banco. */
export const MAX_CIPHERTEXT_LENGTH = 1400;
const CHECK_PLAINTEXT = 'contai-observacoes-v1';
const INVITE_INFO = 'contai-convite-v1';

export class DecryptError extends Error {
  constructor(message = 'Não foi possível decifrar com esta chave') {
    super(message);
    this.name = 'DecryptError';
  }
}
export class WrongPassphraseError extends Error {
  constructor() {
    super('Frase incorreta');
    this.name = 'WrongPassphraseError';
  }
}
export class TooLongError extends Error {
  constructor() {
    super('Texto longo demais para cifrar');
    this.name = 'TooLongError';
  }
}

const subtle = () => globalThis.crypto.subtle;
const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder('utf-8', { fatal: true });

/** Bytes de um BufferSource em ArrayBuffer próprio (WebCrypto não aceita views compartilhadas). */
function buf(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer;
}

export function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new DecryptError('Formato inválido');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

async function seal(key: CryptoKey, plain: Uint8Array): Promise<string> {
  const iv = randomBytes(IV_BYTES);
  const ct = new Uint8Array(
    await subtle().encrypt({ name: 'AES-GCM', iv: buf(iv) }, key, buf(plain)),
  );
  const all = new Uint8Array(IV_BYTES + ct.length);
  all.set(iv);
  all.set(ct, IV_BYTES);
  return `${VERSION}.${toBase64Url(all)}`;
}

async function open(key: CryptoKey, payload: string): Promise<Uint8Array> {
  const [version, body, extra] = payload.split('.');
  if (version !== VERSION || body === undefined || extra !== undefined)
    throw new DecryptError('Formato inválido');
  const all = fromBase64Url(body);
  if (all.length <= IV_BYTES + 16) throw new DecryptError('Formato inválido');
  try {
    const plain = await subtle().decrypt(
      { name: 'AES-GCM', iv: buf(all.subarray(0, IV_BYTES)) },
      key,
      buf(all.subarray(IV_BYTES)),
    );
    return new Uint8Array(plain);
  } catch {
    throw new DecryptError();
  }
}

// ---------------------------------------------------------------------------
// Chave do domicílio
// ---------------------------------------------------------------------------

/** Chave AES-GCM de 256 bits. Exportável: é preciso embrulhá-la para cada pessoa e cada convite. */
export function generateHouseholdKey(): Promise<CryptoKey> {
  return subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

function importHouseholdKey(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.length !== KEY_BYTES) throw new DecryptError('Chave inválida');
  return subtle().importKey('raw', buf(raw), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}

async function exportHouseholdKey(key: CryptoKey): Promise<Uint8Array> {
  return new Uint8Array(await subtle().exportKey('raw', key));
}

/** Valor de conferência guardado no servidor: decifra só com a chave certa. */
export function makeCheckValue(key: CryptoKey): Promise<string> {
  return seal(key, utf8.encode(CHECK_PLAINTEXT));
}

export async function verifyCheckValue(key: CryptoKey, check: string): Promise<boolean> {
  try {
    return fromUtf8.decode(await open(key, check)) === CHECK_PLAINTEXT;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Observações
// ---------------------------------------------------------------------------

export async function encryptText(key: CryptoKey, text: string): Promise<string> {
  const out = await seal(key, utf8.encode(text));
  if (out.length > MAX_CIPHERTEXT_LENGTH) throw new TooLongError();
  return out;
}

export async function decryptText(key: CryptoKey, payload: string): Promise<string> {
  const plain = await open(key, payload);
  try {
    return fromUtf8.decode(plain);
  } catch {
    throw new DecryptError('Texto corrompido');
  }
}

// ---------------------------------------------------------------------------
// Frase da pessoa (PBKDF2)
// ---------------------------------------------------------------------------

export function passphraseProblem(passphrase: string): string | null {
  if (passphrase.trim().length < MIN_PASSPHRASE_LENGTH) {
    return `Use ao menos ${MIN_PASSPHRASE_LENGTH} caracteres.`;
  }
  if (/^(.)\1+$/.test(passphrase)) return 'Evite repetir o mesmo caractere.';
  return null;
}

async function passphraseKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const base = await subtle().importKey(
    'raw',
    buf(utf8.encode(passphrase.normalize('NFC'))),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: buf(salt), iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export interface PassphraseWrap {
  wrappedKey: string;
  salt: string;
  iterations: number;
}

export async function wrapWithPassphrase(
  key: CryptoKey,
  passphrase: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<PassphraseWrap> {
  const salt = randomBytes(16);
  const kek = await passphraseKey(passphrase, salt, iterations);
  return {
    wrappedKey: await seal(kek, await exportHouseholdKey(key)),
    salt: toBase64Url(salt),
    iterations,
  };
}

export async function unwrapWithPassphrase(
  wrap: PassphraseWrap,
  passphrase: string,
): Promise<CryptoKey> {
  const kek = await passphraseKey(passphrase, fromBase64Url(wrap.salt), wrap.iterations);
  try {
    return await importHouseholdKey(await open(kek, wrap.wrappedKey));
  } catch (e) {
    if (e instanceof DecryptError) throw new WrongPassphraseError();
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Convites
// ---------------------------------------------------------------------------

async function inviteKey(secret: string): Promise<CryptoKey> {
  const raw = fromBase64Url(secret);
  if (raw.length !== 32) throw new DecryptError('Segredo do convite inválido');
  const base = await subtle().importKey('raw', buf(raw), 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new ArrayBuffer(0),
      info: buf(utf8.encode(INVITE_INFO)),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Segredo de 32 bytes que vai só no fragmento do link. */
export function newInviteSecret(): string {
  return toBase64Url(randomBytes(32));
}

export async function wrapForInvite(key: CryptoKey, secret: string): Promise<string> {
  return seal(await inviteKey(secret), await exportHouseholdKey(key));
}

export async function unwrapFromInvite(wrappedKey: string, secret: string): Promise<CryptoKey> {
  return importHouseholdKey(await open(await inviteKey(secret), wrappedKey));
}

export interface InviteLink {
  token: string;
  secret: string;
}

const PART = /^[A-Za-z0-9_-]{43}$/;

/** `https://app/convite#<token>.<segredo>`: o fragmento não é enviado a nenhum servidor. */
export function buildInviteUrl(origin: string, link: InviteLink): string {
  return `${origin.replace(/\/+$/, '')}/convite#${link.token}.${link.secret}`;
}

export function parseInviteFragment(hash: string): InviteLink | null {
  const [token, secret, extra] = hash.replace(/^#/, '').trim().split('.');
  if (!token || !secret || extra !== undefined || !PART.test(token) || !PART.test(secret))
    return null;
  return { token, secret };
}
