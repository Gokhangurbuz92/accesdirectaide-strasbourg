// B19 (30/11/2026): records only in Upstash are copied to the second store with their original time; idempotent; never ids in the output.
import { describe, expect, it } from 'vitest';
import { backfill } from '../../scripts/tombstone-copy-backfill.mjs';

const rec = (id, phase, at, extra = {}) => ({ kind: 'ada-erasure-tombstone', phase, requestId: id, subjectId: `s-${id}`, domains: ['all'], completedAt: at, ...extra });
const fakeCopy = (entries = []) => { const store = new Map(entries.map((e) => [`${e.requestId}|${e.phase}|${e.completedAt}`, e])); const writes = [];
  return { writes, async snapshot() { return { entries: [...store.values()], tampered: 0, truncated: false }; }, async rewrite(t) { writes.push(t); store.set(`${t.requestId}|${t.phase}|${t.completedAt}`, t); } }; };
const NOW = Date.parse('2026-11-30T12:00:00Z');

describe('B19 — tombstone copy backfill', () => {
  const kv = [rec('r20', 'done', '2026-11-20T12:55:13.000Z', { copy: 'failed' }), rec('r20', 'intent', '2026-11-20T12:55:12.000Z', { copy: 'failed' }), rec('r25', 'done', '2026-11-25T08:00:00.000Z', { copy: 'written' })];
  it('dry run: lists the missing records with their original dates and Upstash expiry, writes nothing, shows no id', async () => {
    const copy = fakeCopy([rec('r25', 'done', '2026-11-25T08:00:00.000Z')]);
    const out = await backfill({ kvSnapshot: async () => ({ entries: kv }), copy }, { now: NOW });
    expect(out).toMatchObject({ ok: true, mode: 'dry-run', kvRecords: 3, copyRecords: 1, missingInCopy: 2, written: 0 });
    expect(out.missing).toContainEqual({ phase: 'done', completedAt: '2026-11-20 12:55', upstashExpiresAt: '2026-12-30 12:55', upstashNote: 'failed' });
    expect(copy.writes).toHaveLength(0);
    expect(JSON.stringify(out)).not.toMatch(/r20|s-r20/);
  });
  it('execute: writes the same record (original time, no Upstash flag), verifies it, and a second run writes nothing', async () => {
    const copy = fakeCopy([rec('r25', 'done', '2026-11-25T08:00:00.000Z')]);
    const out = await backfill({ kvSnapshot: async () => ({ entries: kv }), copy }, { execute: true, now: NOW });
    expect(out).toMatchObject({ ok: true, written: 2, verified: 2 });
    expect(copy.writes[0]).toEqual(rec('r20', 'done', '2026-11-20T12:55:13.000Z'));
    expect(copy.writes.every((w) => !('copy' in w))).toBe(true);
    const again = await backfill({ kvSnapshot: async () => ({ entries: kv }), copy }, { execute: true, now: NOW });
    expect(again).toMatchObject({ ok: true, missingInCopy: 0, written: 0 });
  });
  it('a copy that does not authenticate or is truncated is not written to', async () => {
    const copy = { async snapshot() { return { entries: [], tampered: 1 }; }, async rewrite() { throw new Error('must not write'); } };
    expect(await backfill({ kvSnapshot: async () => ({ entries: kv }), copy }, { execute: true })).toMatchObject({ ok: false, code: 'COPY_NOT_TRUSTED' });
  });
});
