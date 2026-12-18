import { createECDH, createPublicKey, verify } from 'node:crypto';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  b64urlDecode,
  b64urlEncode,
  buildPushRequest,
  classifyPushStatus,
  encryptPayload,
  generateVapidKeys,
  sendPush,
  vapidAuthorization,
} from './webpush';

const enc = new TextEncoder();
// http_ece é CommonJS: carregado direto, como o Node faria.
const ece = createRequire(import.meta.url)('http_ece') as {
  decrypt(buf: Buffer, params: Record<string, unknown>): Buffer;
};

async function ecdhPairFromRaw(privB64: string, pubB64: string): Promise<CryptoKeyPair> {
  const pub = b64urlDecode(pubB64);
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    d: privB64,
    x: b64urlEncode(pub.slice(1, 33)),
    y: b64urlEncode(pub.slice(33, 65)),
  };
  const alg = { name: 'ECDH', namedCurve: 'P-256' };
  return {
    privateKey: await crypto.subtle.importKey('jwk', jwk, alg, true, ['deriveBits']),
    publicKey: await crypto.subtle.importKey('raw', pub, alg, true, []),
  };
}

describe('criptografia da mensagem (RFC 8291)', () => {
  it('reproduz o exemplo do Apêndice A da RFC 8291 byte a byte', async () => {
    const localKeys = await ecdhPairFromRaw(
      'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
      'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
    );
    const body = await encryptPayload(
      {
        p256dh:
          'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      enc.encode('When I grow up, I want to be a watermelon'),
      { salt: b64urlDecode('DGv6ra1nlYgDCS1FRnbzlw'), localKeys },
    );
    expect(b64urlEncode(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('o pacote de referência http_ece decifra o que enviamos', async () => {
    const receiver = createECDH('prime256v1');
    receiver.generateKeys();
    const authSecret = crypto.getRandomValues(new Uint8Array(16));
    const message = JSON.stringify({ title: 'ContAI', body: 'Você tem 2 novos alertas.' });
    const body = await encryptPayload(
      { p256dh: b64urlEncode(receiver.getPublicKey()), auth: b64urlEncode(authSecret) },
      enc.encode(message),
    );
    const plain = ece.decrypt(Buffer.from(body), {
      version: 'aes128gcm',
      privateKey: receiver,
      authSecret: Buffer.from(authSecret),
    });
    expect(plain.toString('utf8')).toBe(message);
  });

  it('recusa chaves malformadas e mensagens grandes', async () => {
    const receiver = createECDH('prime256v1');
    receiver.generateKeys();
    const p256dh = b64urlEncode(receiver.getPublicKey());
    await expect(
      encryptPayload({ p256dh: 'abc', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, enc.encode('x')),
    ).rejects.toThrow('p256dh');
    await expect(encryptPayload({ p256dh, auth: 'AAAA' }, enc.encode('x'))).rejects.toThrow('auth');
    await expect(
      encryptPayload({ p256dh, auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, new Uint8Array(5000)),
    ).rejects.toThrow('grande');
  });
});

describe('VAPID (RFC 8292)', () => {
  it('JWT ES256 assinado, com aud = origem do endpoint e validade de 12 h', async () => {
    const keys = await generateVapidKeys('https://exemplo.supabase.co');
    const now = new Date('2026-12-18T11:00:00Z');
    const header = await vapidAuthorization(
      'https://fcm.googleapis.com/fcm/send/abc:def',
      keys,
      now,
    );
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    expect(m).not.toBeNull();
    const [, h, c, s, k] = m;
    expect(k).toBe(keys.publicKey);
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(h!)))).toEqual({
      typ: 'JWT',
      alg: 'ES256',
    });
    expect(JSON.parse(new TextDecoder().decode(b64urlDecode(c!)))).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: Math.floor(now.getTime() / 1000) + 12 * 3600,
      sub: 'https://exemplo.supabase.co',
    });
    // Verificação independente com o node:crypto (assinatura IEEE P1363 = r||s).
    const pub = b64urlDecode(keys.publicKey);
    const key = createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: b64urlEncode(pub.slice(1, 33)),
        y: b64urlEncode(pub.slice(33)),
      },
      format: 'jwk',
    });
    expect(
      verify(
        'sha256',
        Buffer.from(`${h}.${c}`),
        { key, dsaEncoding: 'ieee-p1363' },
        b64urlDecode(s!),
      ),
    ).toBe(true);
  });
});

describe('envio', () => {
  const receiver = createECDH('prime256v1');
  receiver.generateKeys();
  const sub = {
    endpoint: 'https://push.example.test/send/xyz',
    p256dh: b64urlEncode(receiver.getPublicKey()),
    auth: b64urlEncode(crypto.getRandomValues(new Uint8Array(16))),
  };

  it('monta a requisição com os cabeçalhos do protocolo', async () => {
    const keys = await generateVapidKeys('https://exemplo.supabase.co');
    const req = await buildPushRequest(sub, { a: 1 }, keys, { urgency: 'high' });
    expect(req.url).toBe(sub.endpoint);
    expect(req.init.headers).toMatchObject({
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    });
    expect(req.init.headers.Authorization).toMatch(/^vapid t=/);
  });

  it('classifica respostas: 201 ok, 404/410 expirada, resto erro', async () => {
    expect([201, 404, 410, 429, 500].map(classifyPushStatus)).toEqual([
      'ok',
      'gone',
      'gone',
      'error',
      'error',
    ]);
    const keys = await generateVapidKeys('https://exemplo.supabase.co');
    const fake = (status: number) => (async () => new Response(null, { status })) as typeof fetch;
    expect(await sendPush(sub, {}, keys, fake(410))).toBe('gone');
    const boom = (async () => {
      throw new Error('rede');
    }) as typeof fetch;
    expect(await sendPush(sub, {}, keys, boom)).toBe('error');
  });
});
