// ---------------------------------------------------------------------------
// Web Push sem dependências, só WebCrypto (roda igual no Deno das Edge Functions,
// no Node e no navegador):
//  - RFC 8291: criptografia da mensagem (aes128gcm, RFC 8188) para o aparelho;
//  - RFC 8292: identificação do servidor (VAPID, JWT ES256).
// ---------------------------------------------------------------------------

const enc = new TextEncoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(text: string): Uint8Array<ArrayBuffer> {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

export interface PushSubscriptionKeys {
  endpoint: string;
  /** Chave pública do aparelho (P-256, 65 bytes, base64url). */
  p256dh: string;
  /** Segredo de autenticação do aparelho (16 bytes, base64url). */
  auth: string;
}

/** Tamanho de registro anunciado no cabeçalho (uma mensagem cabe num registro). */
export const RECORD_SIZE = 4096;
/** Limite prático dos serviços de push para o corpo cifrado. */
export const MAX_PLAINTEXT = 3_000;

export interface EncryptOptions {
  /** Só para testes: fixa o sal e o par efêmero. */
  salt?: Uint8Array<ArrayBuffer>;
  localKeys?: CryptoKeyPair;
}

/** Cifra `plaintext` para a inscrição (RFC 8291). Devolve o corpo da requisição. */
export async function encryptPayload(
  sub: Pick<PushSubscriptionKeys, 'p256dh' | 'auth'>,
  plaintext: Uint8Array<ArrayBuffer>,
  opts: EncryptOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  if (plaintext.length > MAX_PLAINTEXT) throw new Error('Mensagem grande demais para push');
  const uaPublic = b64urlDecode(sub.p256dh);
  const authSecret = b64urlDecode(sub.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('Chave p256dh inválida');
  if (authSecret.length !== 16) throw new Error('Segredo auth inválido');

  const local =
    opts.localKeys ??
    ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ])) as CryptoKeyPair);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256),
  );

  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  // Um único registro: conteúdo + delimitador 0x02 (último registro), sem preenchimento.
  const record = concat(plaintext, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, record),
  );

  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

// ---------------------------------------------------------------------------
// VAPID
// ---------------------------------------------------------------------------
export interface VapidKeys {
  /** Chave pública não comprimida em base64url (a mesma do app: applicationServerKey). */
  publicKey: string;
  /** Chave privada como JWK (EC P-256, com d). */
  privateJwk: JsonWebKey;
  /** Contato do servidor (mailto: ou https:). */
  subject: string;
}

/** Gera um par VAPID novo (usado uma vez, ao configurar o projeto). */
export async function generateVapidKeys(
  subject: string,
): Promise<{ publicKey: string; privateJwk: JsonWebKey; subject: string }> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicKey: b64urlEncode(raw), privateJwk, subject };
}

/** Cabeçalho Authorization (esquema "vapid", RFC 8292 §3). Validade padrão: 12 h. */
export async function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  now: Date = new Date(),
  ttlSeconds = 12 * 3600,
): Promise<string> {
  const aud = new URL(endpoint).origin;
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64urlEncode(
    enc.encode(
      JSON.stringify({
        aud,
        exp: Math.floor(now.getTime() / 1000) + ttlSeconds,
        sub: keys.subject,
      }),
    ),
  );
  const signingInput = `${header}.${claims}`;
  const key = await crypto.subtle.importKey(
    'jwk',
    { ...keys.privateJwk, key_ops: ['sign'] },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  // WebCrypto devolve r||s (64 bytes), que é exatamente o formato do JWS ES256.
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(signingInput)),
  );
  return `vapid t=${signingInput}.${b64urlEncode(sig)}, k=${keys.publicKey}`;
}

// ---------------------------------------------------------------------------
// Envio
// ---------------------------------------------------------------------------
export type PushResult = 'ok' | 'gone' | 'error';

export interface PushRequest {
  url: string;
  init: { method: 'POST'; headers: Record<string, string>; body: Uint8Array<ArrayBuffer> };
}

export async function buildPushRequest(
  sub: PushSubscriptionKeys,
  payload: unknown,
  keys: VapidKeys,
  opts: { ttlSeconds?: number; urgency?: 'low' | 'normal' | 'high'; now?: Date } = {},
): Promise<PushRequest> {
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(payload)));
  return {
    url: sub.endpoint,
    init: {
      method: 'POST',
      headers: {
        Authorization: await vapidAuthorization(sub.endpoint, keys, opts.now),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(opts.ttlSeconds ?? 24 * 3600),
        Urgency: opts.urgency ?? 'normal',
      },
      body,
    },
  };
}

/** 404/410 = inscrição expirada (o aparelho saiu); deve ser apagada. */
export function classifyPushStatus(status: number): PushResult {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 404 || status === 410) return 'gone';
  return 'error';
}

export async function sendPush(
  sub: PushSubscriptionKeys,
  payload: unknown,
  keys: VapidKeys,
  fetchImpl: typeof fetch = fetch,
): Promise<PushResult> {
  const req = await buildPushRequest(sub, payload, keys);
  try {
    const res = await fetchImpl(req.url, req.init);
    return classifyPushStatus(res.status);
  } catch {
    return 'error';
  }
}
