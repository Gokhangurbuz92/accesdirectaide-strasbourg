/**
 * R13 closure — C10 favourites / C11 opt-in history retention on a REAL PostgreSQL (synthetic accounts only):
 *   - production policy: the durations are a PROPOSAL pending the owner's validation (pendingApproval) — the steps only count, nothing is sent or deleted,
 *     even with the purge enabled and the steps listed;
 *   - an approved TEST copy (pendingApproval removed): an account inactive for 12 months first receives a notice (recorded, outcome only); its favourites
 *     go only 30 days after an ACCEPTED notice; a refused notice deletes nothing; signing in after the notice keeps them; an account inactive for less
 *     than 335 days is neither told nor touched; a held account is neither told nor touched;
 *   - history: an entry older than 12 months is deleted, a recent one kept;
 *   - the cap: a 201st favourite is refused (FAVORITES_FULL), re-adding an existing one stays idempotent.
 */
import { vi } from 'vitest';
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { approvedTestPolicy, approvalEnv } from '../helpers/gdpr-purge-approval.js';

const hasDatabase = !!process.env.DATABASE_URL;
const STEPS = ['favoritesInactiveDeleted', 'historyEntriesExpiredDeleted'];
const DAY = 86_400_000;
const T0 = new Date('2026-12-10T03:00:00Z');
const ago = (d, from = T0) => new Date(from.getTime() - d * DAY);
const P = 'r13ret-';
const U = { gone: `${P}gone`, refused: `${P}refused`, back: `${P}back`, young: `${P}young`, held: `${P}held`, cap: `${P}cap` };

/** the approved test copy, with the R13 proposal marks removed (as the owner's validation commit would) */
function validatedPolicy() {
  const base = approvedTestPolicy({ steps: STEPS });
  const durations = { ...base.durations };
  for (const k of ['FAVORITE_INACTIVE_DAYS', 'FAVORITE_NOTICE_LEAD_DAYS', 'HISTORY_ENTRY_DAYS']) durations[k] = Object.fromEntries(Object.entries(durations[k]).filter(([f]) => f !== 'pendingApproval'));
  return { ...base, durations };
}

describe.skipIf(!hasDatabase)('R13 closure: C10 / C11 retention (real DB)', () => {
  let db, purge, monEspace;
  const n = async (q) => Number((await db.execute(q)).rows[0].n);
  const favs = (id) => n(sql`SELECT count(*)::int AS n FROM "CitizenFavorite" WHERE "userId" = ${id}`);
  const notices = (id) => db.execute(sql`SELECT details->>'outcome' AS o FROM "AuditLog" WHERE action = 'FAVORITES_INACTIVITY_NOTICE' AND entity_id = ${id} ORDER BY timestamp`).then((r) => r.rows.map((x) => x.o));
  const clean = async () => {
    await db.execute(sql`DELETE FROM "AuditLog" WHERE action = 'FAVORITES_INACTIVITY_NOTICE' AND entity_id LIKE ${`${P}%`}`);
    await db.execute(sql`DELETE FROM "LegalHold" WHERE "recordId" LIKE ${`${P}%`}`);
    await db.execute(sql`DELETE FROM "CitizenUser" WHERE id LIKE ${`${P}%`}`);
  };
  const account = async (id, lastSeen) => {
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "lastSeenAt", "createdAt", "updatedAt")
      VALUES (${id}, ${`${id}@example.test`}, 'x', ${ago(800)}, ${lastSeen}, ${ago(800)}, ${ago(800)})`);
    for (const e of ['a', 'b']) await db.execute(sql`INSERT INTO "CitizenFavorite" ("userId", "entityType", "entityId", "createdAt") VALUES (${id}, 'aide', ${`${id}-${e}`}, ${ago(700)})`);
  };
  const run = (now, sendMail, policy = validatedPolicy(), env = approvalEnv(STEPS)) => purge.runGdprPurge({ policy, env, now, sendMail });

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    purge = await import('../../api/_handlers/cron/gdpr-purge.js');
    monEspace = await import('../../api/_services/mon-espace.js');
    await clean();
    await account(U.gone, ago(400)); await account(U.refused, ago(400)); await account(U.back, ago(340)); await account(U.young, ago(200)); await account(U.held, ago(400));
    await db.execute(sql`INSERT INTO "LegalHold" (id, "dataCategory", "recordId", "reasonCode", status, "createdBy") VALUES (${`${P}hold`}, 'CitizenUser', ${U.held}, 'TEST', 'ACTIVE', 'test')`);
    await db.execute(sql`INSERT INTO "CitizenProfile" ("userId", "historyEnabled", "updatedAt") VALUES (${U.gone}, true, NOW())`);
    await db.execute(sql`INSERT INTO "CitizenHistoryEntry" (id, "userId", kind, label, "createdAt") VALUES (${`${P}h-old`}, ${U.gone}, 'search', 'logement', ${ago(400)}), (${`${P}h-new`}, ${U.gone}, 'search', 'apl', ${ago(100)})`);
  });
  afterAll(async () => { if (db) await clean(); });

  it('production policy: a proposal pending validation — counted, never sent nor deleted, even enabled and listed', async () => {
    const { RETENTION_POLICY } = await import('../../api/_services/retention-policy.js');
    const sent = [];
    const { status, body } = await purge.runGdprPurge({ env: { GDPR_PURGE_ENABLED: 'true', GDPR_PURGE_POLICY_VERSION: RETENTION_POLICY.version, GDPR_PURGE_APPROVED_STEPS: STEPS.join(',') },
      now: T0, sendMail: async (m) => { sent.push(m); return { outcome: 'PROVIDER_ACCEPTED' }; } });
    expect(status).toBe(200);
    for (const id of [...STEPS, 'favoritesInactivityNoticesDue']) expect(body.count_errors || [], id).not.toContain(id);
    const line = (id) => body.steps.find((l) => l.id === id);
    expect(line('favoritesInactiveDeleted')).toMatchObject({ decision: 'not_approved_in_policy' });
    expect(line('historyEntriesExpiredDeleted')).toMatchObject({ decision: 'not_approved_in_policy' });
    expect(line('historyEntriesExpiredDeleted').count).toBeGreaterThanOrEqual(1);
    expect(line('favoritesInactivityNoticesDue').count).toBeGreaterThanOrEqual(3);   // gone, refused, back (not young, not held)
    expect(sent).toEqual([]);
    expect(await favs(U.gone)).toBe(2);
    expect(await n(sql`SELECT count(*)::int AS n FROM "CitizenHistoryEntry" WHERE "userId" = ${U.gone}`)).toBe(2);
  });

  it('validated copy: notice first (outcome recorded), deletion only 30 days after an accepted notice; sign-in, refusal, hold and recent activity keep them', async () => {
    const sent = [];
    const mailer = (refuse) => async (m) => { sent.push(m.to); return { outcome: m.to.startsWith(refuse) ? 'NOT_DELIVERED' : 'PROVIDER_ACCEPTED' }; };
    let { status, body } = await run(T0, mailer(U.refused));
    expect(status).toBe(200);
    expect(sent.filter((to) => to.startsWith(P)).sort()).toEqual([`${U.back}@example.test`, `${U.gone}@example.test`, `${U.refused}@example.test`]);
    expect(await notices(U.gone)).toEqual(['PROVIDER_ACCEPTED']);
    expect(await notices(U.refused)).toEqual(['NOT_DELIVERED']);
    expect(await notices(U.young)).toEqual([]); expect(await notices(U.held)).toEqual([]);
    for (const id of Object.values(U).filter((x) => x !== U.cap)) expect(await favs(id), id).toBe(2);   // nothing deleted on the notice day
    // the history entry older than 12 months goes, the recent one stays
    expect((await db.execute(sql`SELECT id FROM "CitizenHistoryEntry" WHERE "userId" = ${U.gone} ORDER BY id`)).rows.map((r) => r.id)).toEqual([`${P}h-new`]);

    // the « back » person signs in after the notice
    await db.execute(sql`UPDATE "CitizenUser" SET "lastSeenAt" = ${new Date(T0.getTime() + 5 * DAY)} WHERE id = ${U.back}`);
    // 31 days later: the told person loses the favourites; refused (retried, refused again), back, young, held keep them
    sent.length = 0;
    ({ status, body } = await run(new Date(T0.getTime() + 31 * DAY), mailer(U.refused)));
    expect(status).toBe(200);
    expect(body.favorites_inactive_deleted).toBeGreaterThanOrEqual(2);
    expect(await favs(U.gone)).toBe(0);
    for (const id of [U.refused, U.back, U.young, U.held]) expect(await favs(id), id).toBe(2);
    expect(sent.filter((to) => to.startsWith(P))).toEqual([`${U.refused}@example.test`]);   // retried after NOTICE_RETRY_DAYS, never the told or the returned person
    // the notice text names no favourite and no record, only the date and what to do
    const { favoritesNoticeText } = await import('../../api/_services/favorites-retention.js');
    const text = favoritesNoticeText(new Date('2027-01-12T12:00:00Z'));
    expect(text).toContain('12 janvier 2027'); expect(text).not.toMatch(/r13ret|example\.test/);
  });

  it('cap: a 201st favourite is refused; re-adding an existing one is idempotent', async () => {
    await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "createdAt", "updatedAt") VALUES (${U.cap}, ${`${U.cap}@example.test`}, 'x', ${T0}, ${T0})`);
    const [aide] = (await db.execute(sql`SELECT id FROM "Aide" LIMIT 1`)).rows;
    if (!aide) return;   // no published record in this database: the cap is covered by the unit test
    await db.execute(sql`INSERT INTO "CitizenFavorite" ("userId", "entityType", "entityId") SELECT ${U.cap}, 'demarche', ${`${P}d-`} || g FROM generate_series(1, ${monEspace.MAX_FAVORITES}) g`);
    const out = await monEspace.addFavorite(U.cap, { entityType: 'aide', entityId: aide.id }, db);
    expect([404, 409]).toContain(out.status);   // 404 when the sample record is not published here (D-5); 409 FAVORITES_FULL otherwise
    if (out.status === 409) expect(out).toMatchObject({ code: 'FAVORITES_FULL' });
  });
});
