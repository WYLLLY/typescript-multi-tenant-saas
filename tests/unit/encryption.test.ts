import { describe, expect, it } from 'vitest';
import { encryptPayload, decryptPayload } from '../../apps/api/src/jobs/encryption';

const key = 'ab'.repeat(32);
describe('encrypted durable email payloads', () => {
  it('round-trips an email without persisting its plaintext in the envelope', () => {
    const mail = {
      to: 'synthetic@example.test',
      subject: 'Verification',
      text: 'Sensitive one-time fixture link',
    };
    const encrypted = encryptPayload(mail, key);
    expect(encrypted).not.toContain(mail.text);
    expect(encrypted).not.toContain(mail.to);
    expect(decryptPayload(encrypted, key)).toEqual(mail);
  });
  it('uses a fresh nonce for equal payloads', () => {
    expect(encryptPayload({ same: true }, key)).not.toBe(encryptPayload({ same: true }, key));
  });
  it('authenticates ciphertext and refuses a different key', () => {
    const encrypted = encryptPayload({ test: 'synthetic' }, key);
    expect(() => decryptPayload(encrypted, 'cd'.repeat(32))).toThrow();
    const parts = encrypted.split('.');
    const bytes = Buffer.from(parts[3]!, 'base64url');
    bytes[0] = bytes[0]! ^ 1;
    parts[3] = bytes.toString('base64url');
    expect(() => decryptPayload(parts.join('.'), key)).toThrow();
  });
  it('fails closed without a correctly sized configured key', () => {
    expect(() => encryptPayload({}, 'short')).toThrow();
    expect(() => decryptPayload('untrusted-envelope', key)).toThrow();
  });
});
