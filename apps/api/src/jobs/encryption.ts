import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function key(value = process.env.TOKEN_ENCRYPTION_KEY): Buffer {
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) throw new Error('Job encryption key unavailable');
  return Buffer.from(value, 'hex');
}
export function encryptPayload(payload: unknown, keyHex?: string): string {
  const encoded = JSON.stringify(payload);
  if (!encoded || Buffer.byteLength(encoded) > 32768) throw new Error('Invalid job payload size');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(keyHex), nonce);
  const ciphertext = Buffer.concat([cipher.update(encoded, 'utf8'), cipher.final()]);
  return [
    'v1',
    nonce.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}
/** Authentication is not schema validation: callers must validate decrypted data. */
export function decryptPayload<T = unknown>(encrypted: string, keyHex?: string): T {
  try {
    if (encrypted.length > 65536) throw new Error();
    const [version, iv, tag, data, ...extra] = encrypted.split('.');
    if (
      version !== 'v1' ||
      extra.length ||
      !iv ||
      !tag ||
      !data ||
      ![iv, tag, data].every((v) => /^[A-Za-z0-9_-]+$/.test(v))
    )
      throw new Error();
    const nonce = Buffer.from(iv, 'base64url'),
      authTag = Buffer.from(tag, 'base64url');
    if (nonce.length !== 12 || authTag.length !== 16) throw new Error();
    const decipher = createDecipheriv('aes-256-gcm', key(keyHex), nonce);
    decipher.setAuthTag(authTag);
    return JSON.parse(
      Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString(
        'utf8',
      ),
    ) as T;
  } catch {
    throw new Error('Job payload authentication failed');
  }
}
