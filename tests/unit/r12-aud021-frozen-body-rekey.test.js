/**
 * R12 AUD-021 residual — re-key of the FINALISED LAB case-document bodies (drizzle/0070_r12_frozen_body_rekey.sql, api/_services/key-rotation.js):
 *   - the migration and its rollback: a trigger swap only (no table / column / CHECK / row), idempotent, chained before 0069_down, journal + snapshot;
 *   - rewrapAll (fake database, in-memory store, synthetic keys): a finalised body is switched only through rekeyFinalisedDocumentBody (one transaction,
 *     ada.key_rotation set LOCAL, compare-and-set on the old key, finalised rows only) and only when the re-wrapped object opens to bytes whose SHA-256 is
 *     the recorded one; a refused switch removes the new object and counts `failed` (never « safe to retire »); a draft keeps the plain compare-and-set.
 * Real-DB counterpart: tests/integration/r12-migration-0070-db.test.js.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

vi.mock('../../api/_utils/schema-features.js', () => ({
  readReferralChainSchema: async () => ({ messages: false }),
  caseworkSchemaInstalled: async () => true,
  supportTicketSchemaInstalled: async () => false,
  appointmentGuestSchema: async () => ({ guestBooking: false }),
}));

const UP = 'drizzle/0070_r12_frozen_body_rekey.sql';
const DOWN = 'drizzle/rollback/0070_down.sql';
const dialect = new PgDialect();
const text = (q) => dialect.sqlToQuery(q).sql;

describe('migration 0070 (trigger swap only)', () => {
  const up = fs.readFileSync(UP, 'utf8');
  const down = fs.readFileSync(DOWN, 'utf8');
  const code = (s) => s.replace(/--[^\n]*/g, '');
  it('adds one function and re-points the freeze trigger; no table, column, constraint, index or row change', () => {
    expect(code(up)).not.toMatch(/CREATE TABLE|ALTER TABLE|ADD COLUMN|CONSTRAINT|CREATE (UNIQUE )?INDEX|INSERT|DELETE|UPDATE "/);
    expect(code(up)).toMatch(/CREATE OR REPLACE FUNCTION "ada_document_version_freeze_rekey"\(\)/);
    expect(code(up)).toMatch(/DROP TRIGGER IF EXISTS "ProCaseDocumentVersion_freeze" ON "ProCaseDocumentVersion"/);
    expect(code(up)).toMatch(/CREATE TRIGGER "ProCaseDocumentVersion_freeze" BEFORE UPDATE ON "ProCaseDocumentVersion" FOR EACH ROW EXECUTE FUNCTION "ada_document_version_freeze_rekey"\(\)/);
    // the 0066 refusal is kept verbatim for every frozen column; the re-key is the body key alone, LAB to LAB, under the session setting
    for (const col of ['bodyStorageKey', 'contentSha256', 'byteLength', 'mimeType', 'templateKey', 'templateVersion', 'prefillProvenance', 'versionNumber', 'documentId', 'finalisedAt']) {
      expect(code(up)).toContain(`NEW."${col}" IS DISTINCT FROM OLD."${col}"`);
    }
    expect(code(up)).toContain(`current_setting('ada.key_rotation', true)`);
    expect(code(up)).toContain(`(to_jsonb(OLD) - 'bodyStorageKey') IS DISTINCT FROM (to_jsonb(NEW) - 'bodyStorageKey')`);
    expect(code(up)).toContain(`left(NEW."bodyStorageKey", 7) = 'hdsdoc/'`);
  });
  it('the rollback restores the 0066 function on the trigger, drops the 0070 one and forgets its journal row; idempotent', () => {
    expect(down).toMatch(/Run BEFORE 0069_down\.sql/);
    expect(down).toMatch(/EXECUTE FUNCTION "ada_document_version_freeze"\(\)/);
    expect(down).toMatch(/DROP FUNCTION IF EXISTS "ada_document_version_freeze_rekey"\(\)/);
    expect(down).toMatch(/DROP TRIGGER IF EXISTS/);
    const journal = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries;
    expect(journal[70]).toMatchObject({ idx: 70, when: 1795120000000, tag: '0070_r12_frozen_body_rekey' });   // 0071 (R12 P8-SEL) follows it
    expect(journal[70].when).toBeGreaterThan(journal[69].when);
    expect(down).toContain('DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795120000000;');
    const snap = JSON.parse(fs.readFileSync('drizzle/meta/0070_snapshot.json', 'utf8'));
    const prev = JSON.parse(fs.readFileSync('drizzle/meta/0069_snapshot.json', 'utf8'));
    expect(snap.prevId).toBe(prev.id);
    expect({ ...snap, id: 0, prevId: 0 }).toEqual({ ...prev, id: 0, prevId: 0 });   // no schema.ts change: a trigger swap only
  });
});

describe('rewrapAll — finalised LAB case-document bodies', () => {
  const ORIG = process.env.ADA_ENCRYPTION_KEY; const ORIG_PREV = process.env.ADA_ENCRYPTION_KEY_PREVIOUS;
  const K1 = crypto.randomBytes(32).toString('hex'); const K2 = crypto.randomBytes(32).toString('hex');
  const ring = (primary, previous = []) => { process.env.ADA_ENCRYPTION_KEY = primary; process.env.ADA_ENCRYPTION_KEY_PREVIOUS = previous.join(','); };
  beforeEach(() => { vi.resetModules(); });
  afterEach(() => { process.env.ADA_ENCRYPTION_KEY = ORIG; if (ORIG_PREV === undefined) delete process.env.ADA_ENCRYPTION_KEY_PREVIOUS; else process.env.ADA_ENCRYPTION_KEY_PREVIOUS = ORIG_PREV; });

  /** in-memory store + a fake database that answers the body scan once and records every statement (in or out of a transaction) */
  async function setup({ finalised, forgeHash = false, refuse = false }) {
    ring(K1);
    const body = await import('../../api/_services/case-document-body.js');
    const m = new Map(); let n = 0;
    const store = { m, upload: async (b) => { const k = `mem/${++n}`; m.set(k, Buffer.from(b)); return k; }, download: async (k) => m.get(k), delete: async (k) => { m.delete(k); } };
    const stored = await body.putBody('case-1', 'ver-1', Buffer.from('{"a":"synthétique"}'), { store });
    const row = { id: 'ver-1', k: stored.key, f: finalised ? new Date() : null, h: forgeHash ? 'f'.repeat(64) : stored.sha256, caseId: 'case-1' };
    const log = []; let served = false;
    const exec = (where) => async (q) => {
      const s = text(q); log.push({ where, s });
      if (s.includes('FROM "ProCaseDocumentVersion" v JOIN')) { if (served) return { rows: [] }; served = true; return { rows: [row] }; }
      if (s.startsWith('UPDATE "ProCaseDocumentVersion"')) { if (refuse) { const e = new Error('ProCaseDocumentVersion is frozen once finalised'); e.code = '23000'; throw e; } return { rows: [{ id: row.id }] }; }
      return { rows: [] };
    };
    const db = { execute: exec('db'), transaction: async (fn) => fn({ execute: exec('tx') }) };
    ring(K2, [K1]);
    const rot = await import('../../api/_services/key-rotation.js');
    return { rot, db, store, stored, log, body };
  }

  it('a finalised body: counted frozen, re-wrapped through ONE transaction that sets ada.key_rotation LOCAL, compare-and-set on the old key', async () => {
    const d = await setup({ finalised: true });
    expect(await d.rot.rewrapAll({ db: d.db, protectedStore: d.store })).toMatchObject({ needing: 1, frozenDocumentBodies: 1, updated: 0 });
    const { rot, db, store, stored, log, body } = await setup({ finalised: true });
    const run = await rot.rewrapAll({ apply: true, db, protectedStore: store });
    expect(run).toMatchObject({ needing: 1, frozenDocumentBodies: 1, updated: 1, failed: 0, orphans: [] });
    const tx = log.filter((x) => x.where === 'tx').map((x) => x.s);
    expect(tx[0]).toMatch(/select set_config\(\$1, 'on', true\)/i);
    expect(tx[1]).toMatch(/^UPDATE "ProCaseDocumentVersion" SET "bodyStorageKey" = \$1 WHERE id = \$2 AND "bodyStorageKey" = \$3 AND "finalisedAt" IS NOT NULL RETURNING id$/);
    expect(log.some((x) => x.where === 'db' && x.s.startsWith('UPDATE "ProCaseDocumentVersion"'))).toBe(false);
    expect(store.m.has(stored.key)).toBe(false); expect(store.m.size).toBe(1);
    ring(K2);   // K1 retired: the new object opens
    const [newKey] = [...store.m.keys()];
    expect(Buffer.from(await body.getBody('case-1', 'ver-1', newKey, { store })).toString()).toBe('{"a":"synthétique"}');
  });

  it('a finalised body whose clear bytes do not match the recorded SHA-256: nothing uploaded, nothing written, counted failed', async () => {
    const { rot, db, store, stored, log } = await setup({ finalised: true, forgeHash: true });
    const run = await rot.rewrapAll({ apply: true, db, protectedStore: store });
    expect(run).toMatchObject({ failed: 1, updated: 0, orphans: [] });
    expect([...store.m.keys()]).toEqual([stored.key]);
    expect(log.some((x) => x.s.startsWith('UPDATE'))).toBe(false);
  });

  it('a database without 0070 refuses the switch: the new object is removed, the row counts failed, the old body is kept', async () => {
    const { rot, db, store, stored } = await setup({ finalised: true, refuse: true });
    const run = await rot.rewrapAll({ apply: true, db, protectedStore: store });
    expect(run).toMatchObject({ failed: 1, updated: 0, orphans: [] });
    expect([...store.m.keys()]).toEqual([stored.key]);
  });

  it('a draft keeps the plain compare-and-set (no transaction, no rotation setting, drafts only)', async () => {
    const { rot, db, store, log } = await setup({ finalised: false });
    const run = await rot.rewrapAll({ apply: true, db, protectedStore: store });
    expect(run).toMatchObject({ updated: 1, frozenDocumentBodies: 0, failed: 0 });
    expect(log.some((x) => x.where === 'tx')).toBe(false);
    expect(log.find((x) => x.s.startsWith('UPDATE "ProCaseDocumentVersion"')).s).toMatch(/AND "finalisedAt" IS NULL RETURNING id$/);
  });

  it('rekeyFinalisedDocumentBody needs a transaction', async () => {
    const rot = await import('../../api/_services/key-rotation.js');
    await expect(rot.rekeyFinalisedDocumentBody({ execute: async () => ({ rows: [] }) }, 'v', 'a', 'b')).rejects.toThrow(/REWRAP_NEEDS_TRANSACTION/);
  });
});
