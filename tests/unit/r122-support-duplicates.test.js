/**
 * R12.2 D4-§24-01 — support duplicate detection (migration 0072, ticket mode only): a request from a signed-in account that repeats one of its OPEN
 * requests (same category, recent, similar text — deterministic, no AI) creates nothing and shows the earlier one; confirmed, it is created and linked
 * (duplicateOf); support staff see the link and the other open requests of the same account; the requester key is a keyed HMAC, never returned;
 * anonymous requests are never compared; without 0072 or outside ticket mode, requests are created exactly as before. The ADA Pro « Contacter le
 * support » links go to the help-request form (which stores the request), with the published-address fallback while the form is closed.
 */
import fs from 'node:fs';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it } from 'vitest';
import { createRequest, listRequests, messageSimilarity, requesterKeyOf, SIMILARITY_THRESHOLD, DUPLICATE_WINDOW_DAYS } from '../../api/_services/support.js';
import { forgetSupportDuplicateSchema, forgetSupportTicketSchema } from '../../api/_utils/schema-features.js';

const OPEN_ENV = { ADA_CAPABILITY_ENFORCEMENT: '1', ADA_CAPABILITIES_OPEN: 'support.tickets' };
const CLOSED_ENV = { VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: '' };
const dialect = new PgDialect();

/** an in-memory "SupportRequest" behind db.execute, enough for createRequest / listRequests */
function fakeDb({ dup = true } = {}) {
  const rows = []; const queries = [];
  const db = {
    rows, queries,
    insert: () => ({ values: async () => {} }),
    async execute(q) {
      const { sql: text, params } = dialect.sqlToQuery(q); queries.push({ text, params });
      if (/to_regclass\('"SupportMessage"'\)/.test(text)) return { rows: [{ ok: true }] };
      if (/information_schema\.columns/.test(text)) return { rows: [{ ok: dup }] };
      if (/^INSERT INTO "SupportRequest"/.test(text)) {
        const withKey = /"requesterKey"/.test(text);
        rows.push({ id: params[0], category: params[1], m: params[2], status: 'OPEN', reference: params[5], requesterKey: withKey ? params[8] : null, duplicateOf: withKey ? params[9] : null, createdAt: new Date() });
        return { rows: [] };
      }
      if (/WHERE "requesterKey" = \$1 AND category = \$2/.test(text)) {
        return { rows: rows.filter((r) => r.requesterKey === params[0] && r.category === params[1] && ['OPEN', 'IN_PROGRESS', 'AWAITING_REQUESTER', 'ESCALATED'].includes(r.status))
          .map((r) => ({ id: r.id, reference: r.reference, createdAt: r.createdAt, m: r.m })) };
      }
      if (/FROM "SupportRequest" r WHERE/.test(text)) {
        return { rows: rows.filter((r) => r.status !== 'CLOSED').map((r) => ({ id: r.id, category: r.category, m: r.m, c: null, status: r.status, createdAt: r.createdAt, priority: 'NORMAL', reference: r.reference,
          messageCount: 0, ...(/duplicateOfReference/.test(text) ? { duplicateOfReference: rows.find((d) => d.id === r.duplicateOf)?.reference || null,
            sameRequesterOpen: r.requesterKey ? rows.filter((o) => o.requesterKey === r.requesterKey && o.id !== r.id && o.status !== 'CLOSED').length : 0 } : {}) })) };
      }
      return { rows: [] };
    },
  };
  return db;
}
const ME = { kind: 'citizen', id: 'cit-aaaa' };
const FIRST = 'Je n’arrive plus à me connecter à mon compte depuis hier soir, le mot de passe est refusé.';
const AGAIN = 'Impossible de me connecter à mon compte depuis hier : mot de passe refusé.';
let db;
beforeEach(() => { db = fakeDb(); forgetSupportTicketSchema(db); forgetSupportDuplicateSchema(db); });

describe('similarity and requester key', () => {
  it('a reworded repeat is similar; another subject is not (deterministic)', () => {
    expect(messageSimilarity(FIRST, AGAIN)).toBeGreaterThanOrEqual(SIMILARITY_THRESHOLD);
    expect(messageSimilarity(FIRST, 'Mon rendez-vous de mardi à la mairie a été annulé sans raison.')).toBeLessThan(SIMILARITY_THRESHOLD);
    expect(messageSimilarity('', FIRST)).toBe(0);
    expect(DUPLICATE_WINDOW_DAYS).toBe(30);
  });
  it('the key is a keyed HMAC of kind and id: stable, distinct per kind, null when anonymous', () => {
    const k = requesterKeyOf(ME, 's1');
    expect(k).toMatch(/^[0-9a-f]{64}$/); expect(k).not.toContain('cit-aaaa');
    expect(requesterKeyOf(ME, 's1')).toBe(k);
    expect(requesterKeyOf({ kind: 'pro', id: 'cit-aaaa' }, 's1')).not.toBe(k);
    expect(requesterKeyOf(ME, 's2')).not.toBe(k);
    for (const r of [null, {}, { kind: 'admin', id: 'x' }, { kind: 'citizen', id: '' }]) expect(requesterKeyOf(r, 's1')).toBeNull();
  });
});

describe('createRequest with 0072 in ticket mode', () => {
  it('the same account repeating an open request: nothing created, the earlier reference shown', async () => {
    const a = await createRequest({ category: 'ACCOUNT', message: FIRST }, db, OPEN_ENV, { requester: ME });
    expect(a.ok).toBe(true); expect(db.rows).toHaveLength(1); expect(db.rows[0].requesterKey).toMatch(/^[0-9a-f]{64}$/);
    const b = await createRequest({ category: 'ACCOUNT', message: AGAIN }, db, OPEN_ENV, { requester: ME });
    expect(b).toMatchObject({ ok: true, duplicate: true, existing: { reference: a.reference } });
    expect(db.rows).toHaveLength(1);
  });
  it('confirmed as a new request: created and linked to the earlier one', async () => {
    const a = await createRequest({ category: 'ACCOUNT', message: FIRST }, db, OPEN_ENV, { requester: ME });
    const b = await createRequest({ category: 'ACCOUNT', message: AGAIN, confirmNew: true }, db, OPEN_ENV, { requester: ME });
    expect(b).toMatchObject({ ok: true, duplicateOf: a.reference }); expect(b.duplicate).toBeUndefined();
    expect(db.rows[1].duplicateOf).toBe(a.id);
  });
  it('not a duplicate: another category, another subject, another account, an anonymous requester', async () => {
    await createRequest({ category: 'ACCOUNT', message: FIRST }, db, OPEN_ENV, { requester: ME });
    for (const [input, requester] of [[{ category: 'BOOKING', message: AGAIN }, ME], [{ category: 'ACCOUNT', message: 'Je voudrais signaler une erreur dans une fiche du site.' }, ME],
      [{ category: 'ACCOUNT', message: AGAIN }, { kind: 'citizen', id: 'cit-bbbb' }], [{ category: 'ACCOUNT', message: AGAIN }, null]]) {
      const r = await createRequest(input, db, OPEN_ENV, { requester });
      expect(r.duplicate, JSON.stringify(input)).toBeUndefined(); expect(r.reference).toMatch(/^S-/);
    }
    expect(db.rows).toHaveLength(5);
    expect(db.rows[4].requesterKey).toBeNull();   // anonymous: no key stored
  });
  it('a closed or answered earlier request is not a duplicate', async () => {
    await createRequest({ category: 'ACCOUNT', message: FIRST }, db, OPEN_ENV, { requester: ME });
    db.rows[0].status = 'ANSWERED';
    expect((await createRequest({ category: 'ACCOUNT', message: AGAIN }, db, OPEN_ENV, { requester: ME })).duplicate).toBeUndefined();
  });
  it('the requester cannot come from the body', async () => {
    await createRequest({ category: 'ACCOUNT', message: FIRST, requester: ME }, db, OPEN_ENV);
    expect(db.rows[0].requesterKey).toBeNull();
  });
});

describe('without 0072, or outside ticket mode: unchanged', () => {
  it('no 0072: no key column written, no lookup', async () => {
    db = fakeDb({ dup: false });
    await createRequest({ category: 'ACCOUNT', message: FIRST }, db, OPEN_ENV, { requester: ME });
    const r = await createRequest({ category: 'ACCOUNT', message: AGAIN }, db, OPEN_ENV, { requester: ME });
    expect(r.duplicate).toBeUndefined(); expect(db.rows).toHaveLength(2);
    expect(db.queries.some((q) => /"requesterKey"/.test(q.text))).toBe(false);
  });
  it('support.tickets closed (Production): the 0026 queue, no key, no lookup', async () => {
    await createRequest({ category: 'ACCOUNT', message: FIRST }, db, CLOSED_ENV, { requester: ME });
    await createRequest({ category: 'ACCOUNT', message: AGAIN }, db, CLOSED_ENV, { requester: ME });
    expect(db.queries.some((q) => /"requesterKey"/.test(q.text))).toBe(false);
  });
});

describe('support staff see the duplicates', () => {
  it('the link and the count of other open requests of the same account — never the key', async () => {
    const a = await createRequest({ category: 'ACCOUNT', message: FIRST }, db, OPEN_ENV, { requester: ME });
    await createRequest({ category: 'ACCOUNT', message: AGAIN, confirmNew: true }, db, OPEN_ENV, { requester: ME });
    const out = await listRequests({ actor: 'admin@example.test' }, db, OPEN_ENV);
    const second = out.requests.find((r) => r.reference !== a.reference);
    expect(second).toMatchObject({ duplicateOfReference: a.reference, sameRequesterOpen: 1 });
    expect(JSON.stringify(out)).not.toMatch(/requesterKey|[0-9a-f]{64}/);
    const src = fs.readFileSync('src/pages/admin/k5/Support.jsx', 'utf8');
    expect(src).toMatch(/data-testid="admin-support-duplicate"/); expect(src).toMatch(/data-testid="admin-support-same-requester"/);
  });
});

describe('route and screens', () => {
  it('the handler takes the requester from the session (citizen, never assisted; active pro), passes confirmNew, answers the duplicate without creating', () => {
    const src = fs.readFileSync('api/_handlers/support.js', 'utf8');
    expect(src).toMatch(/createRequest\(b, undefined, undefined, \{ requester: await requesterOf\(req\) \}\)/);
    expect(src).toMatch(/citizen && !citizen\.assist \? \{ kind: 'citizen', id: citizen\.id \} : null/);
    expect(src).toMatch(/PRO_SESSION_STATUSES\.includes\(m\.status\) && !proSessionRevoked/);
    expect(src).toMatch(/if \(out\.duplicate\) return res\.status\(200\)\.json\(\{ ok: true, duplicate: true, existing: out\.existing \}\)/);
  });
  it('the form shows the earlier request and lets the person send a different one', () => {
    const src = fs.readFileSync('src/pages/DemandeAide.jsx', 'utf8');
    expect(src).toMatch(/data-testid="support-duplicate"/); expect(src).toMatch(/submit\(e, true\)/); expect(src).toMatch(/confirmNew: true/);
  });
  it('ADA Pro « Contacter le support » goes to the stored help-request form, not /contact', () => {
    expect(fs.readFileSync('src/lib/contactEmail.js', 'utf8')).toMatch(/export const PRO_SUPPORT_PATH = '\/demande-aide\?from=pro';/);
    for (const f of ['src/pages/pro/Login.jsx', 'src/pages/pro/Guide.jsx']) expect(fs.readFileSync(f, 'utf8'), f).toMatch(/<ContactLink to=\{PRO_SUPPORT_PATH\}/);
  });
  it('migration 0072 is additive (two nullable columns, one index) with an idempotent rollback', () => {
    const up = fs.readFileSync('drizzle/0072_r122_support_requester.sql', 'utf8').split('\n').filter((l) => !l.startsWith('--')).join('\n');
    expect(up).not.toMatch(/DROP|NOT NULL|UPDATE|DELETE/);
    expect(up.match(/ADD COLUMN/g)).toHaveLength(2);
    const down = fs.readFileSync('drizzle/rollback/0072_down.sql', 'utf8');
    expect(down).toMatch(/DROP COLUMN IF EXISTS "requesterKey"/); expect(down).toMatch(/created_at = 1795140000000/);
    const j = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8'));
    expect(j.entries.find((e) => e.tag === '0072_r122_support_requester')).toMatchObject({ idx: 72, when: 1795140000000 });   // A18: 0073 follows it
  });
});
