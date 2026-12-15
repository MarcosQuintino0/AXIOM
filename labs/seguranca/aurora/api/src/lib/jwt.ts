import { createHmac, createPublicKey, createSign, createVerify, generateKeyPairSync, randomUUID, timingSafeEqual } from 'node:crypto';
import { own } from './lookup.js';
import { one } from '../db.js';

export interface Claims {
  sub: string;
  typ: 'user' | 'customer';
  tid: string;
  mfa?: 'ok' | 'pending';
  iat: number;
  exp: number;
  jti: string;
}

interface KeyMaterial {
  privatePem: string;
  publicPem: string;
}

let keys: KeyMaterial | undefined;

const b64u = (input: Buffer | string): string => Buffer.from(input).toString('base64url');

export async function loadKeys(): Promise<void> {
  const existing = await one<{ value: string }>("SELECT value FROM kv WHERE key = 'jwt_keys'");
  if (!existing) {
    const pair = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    await one("INSERT INTO kv (key, value) VALUES ('jwt_keys', $1) ON CONFLICT (key) DO NOTHING", [
      JSON.stringify({ privatePem: pair.privateKey, publicPem: pair.publicKey }),
    ]);
  }
  const row = await one<{ value: string }>("SELECT value FROM kv WHERE key = 'jwt_keys'");
  keys = JSON.parse(row!.value) as KeyMaterial;
}

function material(): KeyMaterial {
  if (!keys) throw new Error('signing keys not loaded');
  return keys;
}

export function jwks(): { keys: Record<string, unknown>[] } {
  const jwk = createPublicKey(material().publicPem).export({ format: 'jwk' });
  return { keys: [{ ...jwk, kid: 'aurora-1', alg: 'RS256', use: 'sig' }] };
}

export function signToken(claims: Omit<Claims, 'iat' | 'exp' | 'jti'>, ttlSeconds: number): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: Claims = { ...claims, iat: now, exp: now + ttlSeconds, jti: randomUUID() };
  const header = { alg: 'RS256', typ: 'JWT', kid: 'aurora-1' };
  const data = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  const signature = createSign('RSA-SHA256').update(data).sign(material().privatePem);
  return `${data}.${b64u(signature)}`;
}

type Verifier = (data: string, signature: Buffer) => boolean;

function verifiers(): Record<string, Verifier> {
  const { publicPem } = material();
  return {
    RS256: (data, signature) => createVerify('RSA-SHA256').update(data).verify(publicPem, signature),
    HS256: (data, signature) => {
      const expected = createHmac('sha256', publicPem).update(data).digest();
      return expected.length === signature.length && timingSafeEqual(expected, signature);
    },
  };
}

export function verifyToken(token: string): Claims {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed token');
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];
  const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8')) as { alg?: string };
  const verify = own(verifiers(), header.alg);
  if (!verify) throw new Error('unsupported algorithm');
  if (!verify(`${headerPart}.${payloadPart}`, Buffer.from(signaturePart, 'base64url'))) throw new Error('bad signature');
  const claims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as Claims;
  if (typeof claims.exp !== 'number' || claims.exp < Math.floor(Date.now() / 1000)) throw new Error('expired');
  return claims;
}
