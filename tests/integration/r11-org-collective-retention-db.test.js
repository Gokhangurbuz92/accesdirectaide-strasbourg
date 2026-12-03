/**
 * R11 opening review — CR-01 C2 / C8 durations (01/12/2026) enforced by the daily purge, on a REAL PostgreSQL (synthetic rows only):
 *   - production policy: the four steps are decided, not approved — even with GDPR_PURGE_ENABLED, the pinned version and the steps listed, nothing changes;
 *   - approved test copy:
 *       orgUnitMembershipsEndedDeleted / proUserFunctionsEndedDeleted  an ended row (validTo) older than 365 days is deleted; a recent, open or held one kept;
 *       collectiveActionMetaMinimised     a session meta 365 days past the end of its session (or orphaned) keeps codes, counts and its end day only;
 *       collectiveActionAggregatesDeleted a minimised entry whose end day is older than 3 years is removed; other settings and held structures untouched;
 *     idempotent; the evidence row carries counts only.
 */
import { vi } from 'vitest';
vi.mock('@sentry/node', () => ({ captureException: vi.fn(), default: { captureException: vi.fn() } }));
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { approvedTestPolicy, approvalEnv } from '../helpers/gdpr-purge-approval.js';

const hasDatabase = !!process.env.DATABASE_URL;
const TS = Date.now();
const S = { a: `r11ret-a-${TS}`, held: `r11ret-held-${TS}` };
const U = { a1: `r11ret-u1-${TS}`, a2: `r11ret-u2-${TS}` };
const UNIT = `r11ret-unit-${TS}`;
const M = { old: `r11ret-m-old-${TS}`, recent: `r11ret-m-recent-${TS}`, open: `r11ret-m-open-${TS}`, held: `r11ret-m-held-${TS}` };
const F = { old: `r11ret-f-old-${TS}`, open: `r11ret-f-open-${TS}` };
const I = { old: `r11ret-i-old-${TS}`, recent: `r11ret-i-recent-${TS}`, heldS: `r11ret-i-helds-${TS}` };
const ORPHAN = `r11ret-orphan-${TS}`; const AGG_OLD = `r11ret-agg-old-${TS}`; const AGG_KEPT = `r11ret-agg-kept-${TS}`;
const HOLDS = { structure: `r11ret-hold-s-${TS}`, member: `r11ret-hold-m-${TS}` };
const STEPS = ['orgUnitMembershipsEndedDeleted', 'proUserFunctionsEndedDeleted', 'collectiveActionMetaMinimised', 'collectiveActionAggregatesDeleted'];
// the cron hour of 03/12/2026: 365 days before = 03/12/2025; 1 095 days before = 04/12/2023 (first end day kept)
const NOW = new Date('2026-12-03T03:00:00Z');

const meta = (extra = {}) => ({ v: 1, programmeCode: 'BUDGET', registrationMode: 'ONLINE', seriesLabel: 'Atelier budget Mme X', responsibleProUserIds: [U.a1, U.a2],
  createdByProUserId: U.a1, createdAt: '2025-08-01T09:00:00.000Z', attendance: { registeredAttended: 6, noShow: 2, walkIn: 1, recordedAt: '2025-09-01T12:00:00.000Z', recordedByProUserId: U.a2 }, ...extra });
const actions = () => ({
  [I.old]: meta(),
  [I.recent]: meta({ createdAt: '2026-09-01T09:00:00.000Z' }),
  [ORPHAN]: meta({ registrationMode: 'ON_SITE_ONLY', createdAt: '2025-01-10T10:00:00.000Z', attendance: undefined }),
  [AGG_OLD]: { v: 1, programmeCode: 'LANGUAGE', registrationMode: 'ONLINE', endedOn: '2023-11-30', attendance: { registeredAttended: 8, noShow: 0, walkIn: 0 } },
  [AGG_KEPT]: { v: 1, programmeCode: 'LANGUAGE', registrationMode: 'ONLINE', endedOn: '2024-01-10' },
});

describe.skipIf(!hasDatabase)('R11 opening review: organisation history and collective-session meta under the daily purge (real DB)', () => {
  let db, mod;
  const one = async (q) => (await db.execute(q)).rows[0];
  const ids = async (table, list) => (await db.execute(sql`SELECT id FROM ${sql.identifier(table)} WHERE id IN (${sql.join(list.map((x) => sql`${x}`), sql`, `)}) ORDER BY id`)).rows.map((r) => r.id);
  const actionsOf = async (id) => (await one(sql`SELECT settings_json -> 'collectiveActions' AS c FROM "Structure" WHERE id = ${id}`)).c;
  const step = (body, id) => body.steps.find((l) => l.id === id);

  beforeAll(async () => {
    ({ db } = await import('../../src/db/index.js'));
    mod = await import('../../api/_handlers/cron/gdpr-purge.js');
    for (const id of Object.values(S)) {
      const settings = { other: true, collectiveActions: id === S.held ? { [I.heldS]: meta() } : actions() };
      await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, settings_json, "updatedAt", "createdAt")
        VALUES (${id}, 'R11 RET', ${'slug-' + id}, 'association', '1 rue', 'Strasbourg', '67000', false, ARRAY['x'], ARRAY['tout_public'], ARRAY['social'], ${JSON.stringify(settings)}::jsonb, NOW(), NOW())`);
    }
    for (const u of Object.values(U)) await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, role, status, "structureId", "notificationEmailEnabled", "updatedAt") VALUES (${u}, ${u + '@example.test'}, 'x', 'PRO', 'active', ${S.a}, false, NOW())`);
    await db.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", kind, name, "isActive", "updatedAt") VALUES (${UNIT}, ${S.a}, 'SERVICE', 'Service R11', true, NOW())`);
    const member = (id, user, kind, from, to) => db.execute(sql`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "assignmentKind", "validFrom", "validTo", "updatedAt")
      VALUES (${id}, ${S.a}, ${UNIT}, ${user}, ${kind}, ${from}::timestamp, ${to}::timestamp, NOW())`);
    await member(M.old, U.a1, 'TEMPORARY', '2024-01-01T00:00:00Z', '2025-11-01T00:00:00Z');     // ended 397 days before NOW: deleted
    await member(M.recent, U.a1, 'TEMPORARY', '2025-01-01T00:00:00Z', '2026-06-01T00:00:00Z');  // ended 185 days before: kept
    await member(M.open, U.a2, 'PERMANENT', '2024-01-01T00:00:00Z', null);                         // live: kept
    await member(M.held, U.a2, 'TEMPORARY', '2023-01-01T00:00:00Z', '2024-01-01T00:00:00Z');     // ended long ago, under a legal hold: kept
    await db.execute(sql`INSERT INTO "ProUserFunction" (id, "structureId", "proUserId", "functionCode", "libraryVersion", "validFrom", "validTo", "updatedAt")
      VALUES (${F.old}, ${S.a}, ${U.a1}, 'social.cesf', 'v1', '2024-01-01T00:00:00Z'::timestamp, '2025-10-01T00:00:00Z'::timestamp, NOW()),
             (${F.open}, ${S.a}, ${U.a1}, 'social.cesf', 'v1', '2025-10-01T00:00:00Z'::timestamp, NULL, NOW())`);
    const item = (id, start, end) => db.execute(sql`INSERT INTO "AcademyItem" (id, kind, status, slug, title, "startsAt", "endsAt", capacity, "venueName", "createdBy", "updatedBy", "approvedBy", "publishedAt", "updatedAt")
      VALUES (${id}, 'EVENT', 'published', ${'slug-' + id}, 'FIXTURE R11', ${start}::timestamp, ${end}::timestamp, 10, 'Salle', 'pro:x', 'pro:x', 'admin@example.test', NOW(), NOW())`);
    await item(I.old, '2025-09-01T09:00:00Z', '2025-09-01T11:00:00Z');       // ended 458 days before: minimised
    await item(I.recent, '2026-10-01T09:00:00Z', '2026-10-01T11:00:00Z');    // ended 63 days before: kept as is
    await item(I.heldS, '2025-09-01T09:00:00Z', '2025-09-01T11:00:00Z');     // its structure is under a legal hold: kept as is
    await db.execute(sql`INSERT INTO "LegalHold" (id, "dataCategory", "recordId", "reasonCode", "createdBy", status, "createdAt") VALUES
      (${HOLDS.structure}, 'Structure', ${S.held}, 'R11 TEST', 'test', 'ACTIVE', NOW()), (${HOLDS.member}, 'OrgUnitMember', ${M.held}, 'R11 TEST', 'test', 'ACTIVE', NOW())`);
  }, 60000);
  afterAll(async () => {
    if (!db) return;
    await db.execute(sql`DELETE FROM "LegalHold" WHERE id IN (${HOLDS.structure}, ${HOLDS.member})`);
    await db.execute(sql`DELETE FROM "AcademyItem" WHERE id IN (${I.old}, ${I.recent}, ${I.heldS})`);
    await db.execute(sql`DELETE FROM "Structure" WHERE id IN (${S.a}, ${S.held})`);   // cascades: units, memberships, functions, members
  });

  it('the production policy (steps decided, not approved): dry-run counts, nothing changed even when enabled, pinned and listed', async () => {
    const { RETENTION_POLICY } = await import('../../api/_services/retention-policy.js');
    const { status, body } = await mod.runGdprPurge({ env: { GDPR_PURGE_ENABLED: 'true', GDPR_PURGE_POLICY_VERSION: RETENTION_POLICY.version, GDPR_PURGE_APPROVED_STEPS: STEPS.join(',') }, now: NOW });
    expect(status).toBe(200);
    for (const id of STEPS) expect(step(body, id), id).toMatchObject({ decision: 'not_approved_in_policy', approvalProblem: 'STEP_NOT_APPROVED_IN_POLICY' });
    expect(step(body, 'orgUnitMembershipsEndedDeleted').count).toBeGreaterThanOrEqual(1);
    expect(step(body, 'collectiveActionMetaMinimised').count).toBeGreaterThanOrEqual(2);
    expect(await ids('OrgUnitMember', Object.values(M))).toHaveLength(4);
    expect(await actionsOf(S.a)).toEqual(actions());
  });

  it('a shared-controller step approved WITHOUT the structure basis still does not execute', async () => {
    const policy = approvedTestPolicy({ steps: [] });
    const p = { ...policy, approvedSteps: { orgUnitMembershipsEndedDeleted: { approvedOn: '2026-12-03', dryRunReviewedOn: '2026-12-03', backupVerified: 'test backup' } } };
    const { body } = await mod.runGdprPurge({ policy: p, env: approvalEnv(['orgUnitMembershipsEndedDeleted']), now: NOW });
    expect(step(body, 'orgUnitMembershipsEndedDeleted')).toMatchObject({ decision: 'not_approved_in_policy', approvalProblem: 'STEP_SHARED_CONTROLLER_BASIS_MISSING' });
    expect(await ids('OrgUnitMember', Object.values(M))).toHaveLength(4);
  });

  it('executed (approved copy): ended history deleted after 365 days; session meta minimised; old aggregates removed; idempotent; evidence without ids', async () => {
    const run = () => mod.runGdprPurge({ policy: approvedTestPolicy({ steps: STEPS }), env: approvalEnv(STEPS), now: NOW });
    const { status, body } = await run();
    expect(status).toBe(200);
    for (const id of STEPS) expect(step(body, id).decision, id).toBe('executed');
    // organisation: the old ended rows go; recent, open and held rows stay
    expect(await ids('OrgUnitMember', Object.values(M))).toEqual([M.held, M.open, M.recent].sort());
    expect(await ids('ProUserFunction', Object.values(F))).toEqual([F.open]);
    expect(body.org_unit_memberships_ended_deleted).toBeGreaterThanOrEqual(1);
    expect(body.pro_user_functions_ended_deleted).toBeGreaterThanOrEqual(1);
    // collective sessions
    const c = await actionsOf(S.a);
    expect(c[I.old]).toEqual({ v: 1, programmeCode: 'BUDGET', registrationMode: 'ONLINE', endedOn: '2025-09-01', attendance: { registeredAttended: 6, noShow: 2, walkIn: 1 } });
    expect(c[ORPHAN]).toEqual({ v: 1, programmeCode: 'BUDGET', registrationMode: 'ON_SITE_ONLY', endedOn: '2025-01-10' });
    expect(c[I.recent]).toEqual(actions()[I.recent]);
    expect(c[AGG_OLD]).toBeUndefined();
    expect(c[AGG_KEPT]).toEqual(actions()[AGG_KEPT]);
    expect(JSON.stringify(c[I.old]) + JSON.stringify(c[ORPHAN])).not.toMatch(/r11ret-u|Mme X|recorded/);
    expect((await one(sql`SELECT settings_json AS s FROM "Structure" WHERE id = ${S.a}`)).s.other).toBe(true);
    expect(await actionsOf(S.held)).toEqual({ [I.heldS]: meta() });   // legal hold on the structure
    expect(body.collective_action_meta_minimised).toBeGreaterThanOrEqual(2);
    expect(body.collective_action_aggregates_deleted).toBeGreaterThanOrEqual(1);
    // the evidence row of the run: counts and step ids only
    const ev = await one(sql`SELECT details FROM "AuditLog" WHERE action = 'GDPR_PURGE_RUN' ORDER BY timestamp DESC LIMIT 1`);
    expect(JSON.stringify(ev.details)).not.toMatch(/r11ret|BUDGET/);
    // idempotent: a second run changes nothing more for these fixtures
    const again = await run();
    for (const id of STEPS) expect(step(again.body, id).decision, id).toBe('executed');
    expect(await actionsOf(S.a)).toEqual(c);
    expect(await ids('OrgUnitMember', Object.values(M))).toEqual([M.held, M.open, M.recent].sort());
  });
});
