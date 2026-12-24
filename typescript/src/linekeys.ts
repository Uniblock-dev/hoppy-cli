// The keys the line is trusted with: Ed25519 through WebCrypto, which Node 24 and the
// Cloudflare runtime both have, so the brain (Cloudflare) and the worker (Node 24) sign and check
// the same way. It imports nothing. A private key travels only as PKCS#8 PEM, the form openssl genpkey
// writes; a public key, a nonce and a signature as base64url without padding, as the line carries them.

const ED = { name: 'Ed25519' } as const;
// The Workers types declare crypto as a constant, which the type of globalThis leaves out; both
// runtimes have it on globalThis.
type WithCrypto = typeof globalThis & { crypto: Crypto };
const subtle = () => (globalThis as WithCrypto).crypto.subtle;

/** Bytes as base64url without padding. */
export function toBase64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The SHA-256 of UTF-8 text or of bytes, as base64url without padding. */
export async function sha256Url(data: string | Uint8Array<ArrayBuffer>): Promise<string> {
  return toBase64url(new Uint8Array(await subtle().digest('SHA-256', typeof data === 'string' ? new TextEncoder().encode(data) : data)));
}

/** The bytes of base64url text; throws on anything else. */
export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('not base64url');
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** A fresh random 32-byte nonce, as the line carries it. */
export const randomNonce = () => toBase64url((globalThis as WithCrypto).crypto.getRandomValues(new Uint8Array(32)));

/** A private key ready to sign, with its public key as the line carries it. */
export type KeyPair = { privateKey: CryptoKey; publicKey: string };

const PEM_HEAD = '-----BEGIN PRIVATE KEY-----';
const PEM_TAIL = '-----END PRIVATE KEY-----';

function pem(pkcs8: Uint8Array): string {
  let s = '';
  for (const b of pkcs8) s += String.fromCharCode(b);
  const body = btoa(s).match(/.{1,64}/g)?.join('\n') ?? '';
  return `${PEM_HEAD}\n${body}\n${PEM_TAIL}\n`;
}

/** A new key pair, with its private key as PEM text for a key file. */
export async function generateKey(): Promise<KeyPair & { pem: string }> {
  const pair = (await subtle().generateKey(ED, true, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = new Uint8Array((await subtle().exportKey('raw', pair.publicKey)) as ArrayBuffer);
  const pkcs8 = new Uint8Array((await subtle().exportKey('pkcs8', pair.privateKey)) as ArrayBuffer);
  return { privateKey: await importPrivate(pkcs8), publicKey: toBase64url(raw), pem: pem(pkcs8) };
}

// Imported unexportable, so nothing that holds the CryptoKey can read the key back out of it.
const importPrivate = (pkcs8: Uint8Array<ArrayBuffer>) => subtle().importKey('pkcs8', pkcs8, ED, false, ['sign']);

/** The key pair a PEM private key file holds. Throws, without the key in the message, for anything that is not an Ed25519 PKCS#8 key. */
export async function keyFromPem(text: string): Promise<KeyPair> {
  const body = text.trim();
  if (!body.startsWith(PEM_HEAD) || !body.endsWith(PEM_TAIL)) throw new Error('the key file is not a PEM private key');
  let der: Uint8Array<ArrayBuffer>;
  try {
    const b = atob(body.slice(PEM_HEAD.length, -PEM_TAIL.length).replace(/\s+/g, ''));
    der = Uint8Array.from(b, (c) => c.charCodeAt(0));
  } catch {
    throw new Error('the key file is not a PEM private key');
  }
  let jwk: JsonWebKey;
  try {
    // Only to learn its public half: WebCrypto gives no other way from a private key.
    jwk = (await subtle().exportKey('jwk', await subtle().importKey('pkcs8', der, ED, true, ['sign']))) as JsonWebKey;
  } catch {
    throw new Error('the key file does not hold an Ed25519 private key');
  }
  if (typeof jwk.x !== 'string') throw new Error('the key file does not hold an Ed25519 private key');
  return { privateKey: await importPrivate(der), publicKey: jwk.x };
}

/** Signs statement (UTF-8) with key; answers the signature as base64url. */
export async function sign(key: CryptoKey, statement: string): Promise<string> {
  return toBase64url(new Uint8Array(await subtle().sign(ED, key, new TextEncoder().encode(statement))));
}

const hex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (b) => parseInt(b, 16));
const run = (first: number, fill: number, last: number) => Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? first : i === 31 ? last : fill));
// libsodium's blocklist (ge25519_has_small_order): y = 0, 1, the two order 8 points, p - 1, p and p + 1.
const SMALL_ORDER = [
  run(0x00, 0x00, 0x00),
  run(0x01, 0x00, 0x00),
  hex('26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05'),
  hex('c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a'),
  run(0xec, 0xff, 0x7f),
  run(0xed, 0xff, 0x7f),
  run(0xee, 0xff, 0x7f),
];

/** True when 32 public key bytes are a small order Ed25519 point (top bit of byte 31 ignored), under which forged signatures verify. */
export function isSmallOrderKey(raw: Uint8Array): boolean {
  return raw.length === 32 && SMALL_ORDER.some((point) => point.every((b, i) => (i === 31 ? raw[i] & 0x7f : raw[i]) === b));
}

/** True only when signature is publicKey's over statement; false for any malformed input or small order key, never a throw. */
export async function verify(publicKey: string, statement: string, signature: string): Promise<boolean> {
  try {
    const raw = fromBase64url(publicKey);
    const sig = fromBase64url(signature);
    // workerd's verifier takes R = a small order point, S = 0 under such a key for many messages.
    if (raw.length !== 32 || sig.length !== 64 || isSmallOrderKey(raw)) return false;
    const key = await subtle().importKey('raw', raw, ED, false, ['verify']);
    return await subtle().verify(ED, key, sig, new TextEncoder().encode(statement));
  } catch {
    return false;
  }
}
