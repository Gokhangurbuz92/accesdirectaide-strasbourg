/**
 * R13 closure — the owner's retention PROPOSAL of 10/12/2026 for C10 / C11 / A18, as implemented:
 *   - C10 favourites: 200 at most (a 201st is refused, nothing old dropped); 12 months of inactivity, advance notice 30 days before — pending validation;
 *   - C11 history: opt-in, 200 entries at most, 12 months per entry — pending validation; sensitive / identifying searches never recorded (r13-history-privacy);
 *   - A18 audience counters: 396 days, aggregated counters only (decided 09/12/2026, not approved);
 *   - nothing pending can execute: stepApprovalProblem says DURATION_PENDING_APPROVAL even with an approval record.
 */
import { describe, expect, it } from 'vitest';
import { RETENTION_POLICY, R13_PENDING, policyDays, stepApprovalProblem } from '../../api/_services/retention-policy.js';
import { PURGE_STEPS } from '../../api/_handlers/cron/gdpr-purge.js';
import { MAX_FAVORITES, MAX_HISTORY, addFavorite } from '../../api/_services/mon-espace.js';
import { NOTICE_ACCEPTED, favoritesNoticeText, noticeOutcome } from '../../api/_services/favorites-retention.js';
import { mailText } from '../../api/_utils/mail-catalogue.js';
import { approvedTestPolicy, TEST_STEP_APPROVAL } from '../helpers/gdpr-purge-approval.js';

describe('R13 closure — C10 / C11 / A18 retention', () => {
  it('the proposed durations: favourites 365 days of inactivity + 30-day notice, history 365 days per entry — all pending validation', () => {
    expect(policyDays(RETENTION_POLICY, 'FAVORITE_INACTIVE_DAYS')).toBe(365);
    expect(policyDays(RETENTION_POLICY, 'FAVORITE_NOTICE_LEAD_DAYS')).toBe(30);
    expect(policyDays(RETENTION_POLICY, 'HISTORY_ENTRY_DAYS')).toBe(365);
    for (const k of ['FAVORITE_INACTIVE_DAYS', 'FAVORITE_NOTICE_LEAD_DAYS', 'HISTORY_ENTRY_DAYS']) expect(RETENTION_POLICY.durations[k].pendingApproval, k).toBe(R13_PENDING);
    expect(MAX_FAVORITES).toBe(200);
    expect(MAX_HISTORY).toBe(200);
  });
  it('A18: 396 days (≈ 13 months, under the CNIL 25-month ceiling), counters only (no person), decided not approved', () => {
    expect(policyDays(RETENTION_POLICY, 'AUDIENCE_COUNTER_DAYS')).toBe(396);
    expect(RETENTION_POLICY.durations.AUDIENCE_COUNTER_DAYS.pendingApproval).toBeUndefined();
    expect(Object.keys(RETENTION_POLICY.approvedSteps)).not.toContain('audienceCountersDeleted');
  });
  it('no pending step can execute, even with an approval record (dry run only); the report step never executes', () => {
    const withRecord = approvedTestPolicy();
    for (const id of ['favoritesInactiveDeleted', 'historyEntriesExpiredDeleted']) {
      const step = PURGE_STEPS.find((s) => s.id === id);
      expect(step, id).toBeTruthy();
      expect(step.kind).toBe('delete');
      expect(stepApprovalProblem(withRecord, step), id).toBe('DURATION_PENDING_APPROVAL');
      expect(Object.keys(RETENTION_POLICY.approvedSteps)).not.toContain(id);
      expect(RETENTION_POLICY.decidedSteps[id]).toBeUndefined();
    }
    expect(PURGE_STEPS.find((s) => s.id === 'favoritesInactivityNoticesDue').kind).toBe('report');
    // the notices are sent only by the executing deletion step (its `before` hook), never by a dry run
    expect(typeof PURGE_STEPS.find((s) => s.id === 'favoritesInactiveDeleted').before).toBe('function');
    expect(TEST_STEP_APPROVAL.approvedOn).toMatch(/^\d{4}-/);
  });
  it('a notice counts only when a provider accepted it (or the LAB test outbox): never a sandbox validation, a noop or a refusal', () => {
    expect(NOTICE_ACCEPTED).toEqual(['PROVIDER_ACCEPTED', 'TEST_RECORDED']);
    expect(noticeOutcome({ outcome: 'SANDBOX_VALIDATED' })).toBe('SANDBOX_VALIDATED');
    expect(NOTICE_ACCEPTED).not.toContain(noticeOutcome({ outcome: 'NOT_SENT' }));
    expect(noticeOutcome({ delivered: true })).toBe('PROVIDER_ACCEPTED');
    expect(noticeOutcome(undefined)).toBe('NOT_DELIVERED');
  });
  it('the notice names no record, only the date and how to keep them; its subject discloses nothing', () => {
    const text = favoritesNoticeText(new Date('2027-01-12T12:00:00Z'));
    expect(text).toContain('12 janvier 2027');
    expect(text).toMatch(/connecter avant cette date/);
    for (const lang of ['fr', 'en', 'tr', 'ar', 'de', 'uk']) expect(mailText('favorites_inactivity_notice', lang).subject).toContain('Accès Direct Aide');
  });
  it('the cap: a 201st favourite is refused with FAVORITES_FULL; an existing one is re-added idempotently', async () => {
    const inserted = [];
    const dbWith = (count, has) => ({
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ id: 'a1', slug: 'a1', titre: 'Aide', statut: 'publie', launch_eligible: true, verification_status: 'VERIFIED',
        verified_by: 'x', territory_verified: true, data_origin: 'official_source', date_verification: new Date(), source_url: 'https://www.service-public.gouv.fr/x' }] }) }) }),
      execute: async () => ({ rows: [{ n: count, has }] }),
      insert: () => ({ values: () => ({ onConflictDoNothing: async () => { inserted.push(1); } }) }),
    });
    const full = await addFavorite('u1', { entityType: 'aide', entityId: 'a1' }, /** @type {any} */ (dbWith(200, false)));
    expect(full).toMatchObject({ ok: false, status: 409, code: 'FAVORITES_FULL' });
    expect(inserted).toHaveLength(0);
    expect(await addFavorite('u1', { entityType: 'aide', entityId: 'a1' }, /** @type {any} */ (dbWith(200, true)))).toMatchObject({ ok: true });
    expect(await addFavorite('u1', { entityType: 'aide', entityId: 'a1' }, /** @type {any} */ (dbWith(199, false)))).toMatchObject({ ok: true });
    expect(inserted).toHaveLength(2);
  });
});
