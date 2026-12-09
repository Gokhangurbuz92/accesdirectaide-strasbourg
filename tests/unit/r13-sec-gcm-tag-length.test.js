/**
 * R13 security triage (Semgrep gcm-no-tag-length): every AES-GCM decipher pins the 16-byte tag length, so a truncated
 * tag (Node accepts 4..16 bytes when no authTagLength is given) is refused instead of being checked on its first bytes only.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sealObject, openObject } from '../../api/_services/erasure-tombstone-copy.js';
import { encryptPayload, decryptPayload } from '../../api/_services/web-push.js';
import { seal, open } from '../../services/hds/src/envelope.js';
import { decryptFileToFile, encryptStreamToFile } from '../../scripts/db-backup.mjs';

const b64u = (b) => Buffer.from(b).toString('base64url');
/** every GCM decipher created while fn runs carries authTagLength 16 */
async function gcmDeciphersOf(fn) {
  const spy = vi.spyOn(crypto, 'createDecipheriv');
  await fn();
  const calls = spy.mock.calls.filter(([alg]) => /gcm/i.test(String(alg)));
  spy.mockRestore();
  return calls;
}
afterEach(() => { vi.restoreAllMocks(); });

describe('erasure tombstone copy — a truncated authentication tag is refused', () => {
  const key = crypto.randomBytes(32);
  it('still opens an intact object', () => {
    expect(openObject(key, 'p/a.json', sealObject(key, 'p/a.json', { x: 1 }))).toEqual({ x: 1 });
  });
  it('refuses the same object whose tag was cut to 4 bytes (forgeable with 2^-32 work otherwise)', () => {
    const o = JSON.parse(sealObject(key, 'p/a.json', { x: 1 }));
    o.tag = Buffer.from(o.tag, 'base64').subarray(0, 4).toString('base64');
    expect(() => openObject(key, 'p/a.json', JSON.stringify(o))).toThrow('COPY_OBJECT_TAMPERED');
  });
});

describe('the other GCM deciphers pin a 16-byte tag', () => {
  it('web push decryptPayload', async () => {
    const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
    const sub = { p256dh: b64u(ua.getPublicKey()), auth: b64u(crypto.randomBytes(16)) };
    const msg = encryptPayload('bonjour', sub);
    const calls = await gcmDeciphersOf(() => { expect(decryptPayload(msg, { ...sub, privateKey: b64u(ua.getPrivateKey()) })).toBe('bonjour'); });
    expect(calls.length).toBe(1);
    expect(calls[0][3]).toEqual({ authTagLength: 16 });
  });
  it('HDS envelope open', async () => {
    const key = crypto.randomBytes(32);
    const sealed = seal(key, Buffer.from('donnée'), 'aad');
    const calls = await gcmDeciphersOf(() => { expect(open(key, sealed, 'aad').toString()).toBe('donnée'); });
    expect(calls.length).toBe(1);
    expect(calls[0][3]).toEqual({ authTagLength: 16 });
  });
  it('db backup decryptFileToFile (ADAB1)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r13-sec-gcm-'));
    try {
      const key = crypto.randomBytes(32); const f = path.join(dir, 'a.enc'); const out = path.join(dir, 'a.out');
      await encryptStreamToFile(Readable.from([Buffer.from('dump')]), f, key);
      const calls = await gcmDeciphersOf(() => decryptFileToFile(f, out, key));
      expect(fs.readFileSync(out, 'utf8')).toBe('dump');
      expect(calls.length).toBe(1);
      expect(calls[0][3]).toEqual({ authTagLength: 16 });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
