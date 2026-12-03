/**
 * R11 opening review — AIPD R11-2-P (pro.workspace_v2) § 7 and AIPD R11-2-X3 (pro.collective_actions) § 7: the durations DECIDED by CR-01 (01/12/2026; C2 « durée
 * historique 365 j après fin », C8 / 08 § 3 T50 « personnel 365 j, agrégats 3 ans ») had no retention key and no purge step. Unit contracts (no database):
 *   - the keys exist with the decided values and the CR-01 basis; the steps are DECIDED, never APPROVED (dry run until the controller records each one);
 *   - the steps are shared-controller (structure records: the structure is controller, ADA processor) — executing one also needs the structure's basis;
 *   - SQL shape: ended rows only (validTo in the past), legal holds respected, the session meta is minimised to counts, then removed after 3 years.
 */
import { describe, expect, it } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

const { RETENTION_POLICY, CR01_DECIDED_ON, R11_ORG_DECIDED_STEP_IDS, policyDays, stepApprovalProblem } = await import('../../api/_services/retention-policy.js');
const { PURGE_STEPS, heldSql } = await import('../../api/_handlers/cron/gdpr-purge.js');
const { r11OrgSteps } = await import('../../api/_services/gdpr-purge-r11-steps.js');

const IDS = ['orgUnitMembershipsEndedDeleted', 'proUserFunctionsEndedDeleted', 'collectiveActionMetaMinimised', 'collectiveActionAggregatesDeleted'];
const render = (/** @type {any} */ q) => new PgDialect().sqlToQuery(q).sql;
const NOW = new Date('2026-12-03T03:00:00Z');
const ctx = { now: NOW, policy: RETENTION_POLICY, cutoff: (/** @type {string} */ k) => new Date(NOW.getTime() - policyDays(RETENTION_POLICY, k) * 86_400_000) };

describe('R11 organisation / collective actions retention — policy', () => {
  it('the three keys carry the CR-01 decisions (365 days, 365 days, 3 years), with their basis and date; none pending', () => {
    expect(policyDays(RETENTION_POLICY, 'ORG_HISTORY_ENDED_DAYS')).toBe(365);
    expect(policyDays(RETENTION_POLICY, 'COLLECTIVE_ACTION_META_DAYS')).toBe(365);
    expect(policyDays(RETENTION_POLICY, 'COLLECTIVE_AGGREGATE_DAYS')).toBe(1095);
    for (const k of ['ORG_HISTORY_ENDED_DAYS', 'COLLECTIVE_ACTION_META_DAYS', 'COLLECTIVE_AGGREGATE_DAYS']) {
      expect(RETENTION_POLICY.durations[k]).toMatchObject({ decidedOn: CR01_DECIDED_ON, basis: expect.stringMatching(/CR-01/) });
      expect(RETENTION_POLICY.durations[k].pendingApproval).toBeUndefined();
    }
  });
  it('the four steps are decided, NOT approved: the production policy executes none of them', () => {
    expect([...R11_ORG_DECIDED_STEP_IDS]).toEqual(IDS);
    for (const id of IDS) {
      expect(RETENTION_POLICY.decidedSteps[id], id).toMatchObject({ decidedOn: CR01_DECIDED_ON, decision: expect.stringMatching(/CR-01/) });
      expect(RETENTION_POLICY.approvedSteps[id], id).toBeUndefined();
      const step = PURGE_STEPS.find((s) => s.id === id);
      expect(step, id).toBeTruthy();
      expect(stepApprovalProblem(RETENTION_POLICY, /** @type {any} */ (step))).toBe('STEP_NOT_APPROVED_IN_POLICY');
    }
  });
  it('they run before the X04 expansion steps (the session meta is minimised while its event page still dates it) and are shared-controller', () => {
    const at = (/** @type {string} */ id) => PURGE_STEPS.findIndex((s) => s.id === id);
    expect(at('collectiveActionMetaMinimised')).toBeLessThan(at('academyEventsEndedDeleted'));
    for (const id of IDS) {
      const s = /** @type {any} */ (PURGE_STEPS.find((x) => x.id === id));
      expect(s.sharedController, id).toMatch(/structure/);
      expect(s.tables, id).toContain('LegalHold');
      expect(typeof s.count).toBe('function'); expect(typeof s.run).toBe('function');
      // a shared-controller step approved without the structure's written basis still does not execute
      const policy = { ...RETENTION_POLICY, approvedSteps: { [id]: { approvedOn: '2026-12-03', dryRunReviewedOn: '2026-12-03', backupVerified: 'test backup' } } };
      expect(stepApprovalProblem(/** @type {any} */ (policy), s)).toBe('STEP_SHARED_CONTROLLER_BASIS_MISSING');
    }
    expect(PURGE_STEPS.find((s) => s.id === 'orgUnitMembershipsEndedDeleted')).toMatchObject({ kind: 'delete', table: 'OrgUnitMember', durationKey: 'ORG_HISTORY_ENDED_DAYS' });
    expect(PURGE_STEPS.find((s) => s.id === 'proUserFunctionsEndedDeleted')).toMatchObject({ kind: 'delete', table: 'ProUserFunction', durationKey: 'ORG_HISTORY_ENDED_DAYS' });
    expect(PURGE_STEPS.find((s) => s.id === 'collectiveActionMetaMinimised')).toMatchObject({ kind: 'redact', table: 'Structure', durationKey: 'COLLECTIVE_ACTION_META_DAYS' });
    expect(PURGE_STEPS.find((s) => s.id === 'collectiveActionAggregatesDeleted')).toMatchObject({ kind: 'redact', table: 'Structure', durationKey: 'COLLECTIVE_AGGREGATE_DAYS' });
  });
});

describe('R11 organisation / collective actions retention — SQL shape', () => {
  const steps = r11OrgSteps({ heldSql });
  /** @type {any[]} */ const params = [];
  const captured = async (/** @type {string} */ id, /** @type {'count' | 'run'} */ fn) => {
    const seen = []; params.length = 0;
    const db = { execute: async (/** @type {any} */ q) => { const r = new PgDialect().sqlToQuery(q); seen.push(r.sql); params.push(...r.params); return { rows: [{ n: 0 }], rowCount: 0 }; } };
    await /** @type {any} */ (steps.find((s) => s.id === id))[fn](db, ctx);
    return seen.join('\n');
  };
  it('memberships and functions: only rows whose validity ENDED before the cutoff (an open or future-ended row is live), never under a legal hold', async () => {
    for (const [id, table] of [['orgUnitMembershipsEndedDeleted', 'OrgUnitMember'], ['proUserFunctionsEndedDeleted', 'ProUserFunction']]) {
      for (const fn of /** @type {const} */ (['count', 'run'])) {
        const q = await captured(id, fn);
        expect(q).toContain(`"${table}"`);
        expect(q).toMatch(/"validTo" IS NOT NULL AND \w+\."validTo" < \$1/);
        expect(q).toMatch(/NOT EXISTS \(SELECT 1 FROM "LegalHold" h WHERE h\.status = 'ACTIVE'/);
        expect(q).toMatch(/"proUserId"/); expect(q).toMatch(/"structureId"/);
        if (fn === 'run') expect(q).toMatch(/^DELETE FROM/); else expect(q).toMatch(/^SELECT count/);
      }
    }
  });
  it('session meta: minimised to counts (no responsible, creator, recorder or label) once 365 days past the end; the end is kept as a day', async () => {
    const q = await captured('collectiveActionMetaMinimised', 'run');
    expect(q).toMatch(/collectiveActions/); expect(q).toMatch(/LEFT JOIN "AcademyItem"/);
    expect(q).toMatch(/endedOn/); expect(q).toMatch(/registeredAttended/); expect(q).toMatch(/noShow/); expect(q).toMatch(/walkIn/);
    for (const kept of ['responsibleProUserIds', 'createdByProUserId', 'recordedByProUserId', 'seriesLabel']) expect(q, kept).not.toMatch(new RegExp(`'${kept}', `));
    expect(q).toMatch(/"LegalHold"/);
    const c = await captured('collectiveActionMetaMinimised', 'count');
    expect(c).toMatch(/^SELECT count\(\*\)::int AS n FROM \(SELECT s\.id, e\.k/);
  });
  it('aggregates: a minimised entry is removed 3 years after its end day; other keys of the settings untouched', async () => {
    const q = await captured('collectiveActionAggregatesDeleted', 'run');
    expect(q).toMatch(/endedOn/); expect(q).toMatch(/jsonb_set\(s\.settings_json, '\{collectiveActions\}'/);
    expect(q).toMatch(/"LegalHold"/);
    expect(params).toContain('2023-12-04');   // 03/12/2026 − 1 095 days: the first END DAY still kept
  });
});
