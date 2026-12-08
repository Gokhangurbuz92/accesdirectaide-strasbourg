/** R12.3 (L-14): the notice in force and the deletions that run must agree — scripts/release-preflight.mjs retention.notice_matches_running_deletions. */
import { describe, expect, it } from 'vitest';
import { evaluateReleasePreflight } from '../../scripts/release-preflight.mjs';
import { LEGAL_DRAFTS_V21_RUNNING_DELETIONS, LEGAL_DRAFTS_V22_RUNNING_DELETIONS, LEGAL_DRAFTS_V21_NOTICE, LEGAL_DRAFTS_V22_NOTICE } from '../../src/config/legal-drafts.js';
import { approvalEnv, approvedTestPolicy } from '../helpers/gdpr-purge-approval.js';

const V21 = Object.keys(LEGAL_DRAFTS_V21_RUNNING_DELETIONS), V22 = Object.keys(LEGAL_DRAFTS_V22_RUNNING_DELETIONS);
const legal = (n) => `cgu-citoyen@v14-2026-11-24,notice-confidentialite@${n},cgu-professionnel@v16-2026-12-03,conditions-structures@v13-2026-12-03`;
const check = (steps, notice) => evaluateReleasePreflight({ ...approvalEnv(steps), VITE_LEGAL_DOCS_APPROVED_VERSION: legal(notice) },
  { policy: approvedTestPolicy({ a7: 730, steps: V22 }) }).find((r) => r.id === 'retention.notice_matches_running_deletions');

describe('preflight: notice ↔ running deletions', () => {
  it('v22 lists 7 more steps than v21 (testimonials, stories, Mon Parcours)', () => {
    expect(V22.filter((s) => !V21.includes(s)).sort()).toEqual(['parcoursClosedStepsDeleted', 'storiesPendingExpired', 'storyReportsDeleted', 'storySkeletonsDeleted',
      'testimonialReportsDeleted', 'testimonialSkeletonsDeleted', 'testimonialsPendingExpired']);
  });
  it('PASS: v22 in force and every v22 step executes', () => expect(check(V22, LEGAL_DRAFTS_V22_NOTICE).status).toBe('PASS'));
  it('PASS: v21 in force and only the v21 steps execute', () => expect(check(V21, LEGAL_DRAFTS_V21_NOTICE).status).toBe('PASS'));
  it('FAIL: v22 in force but a listed step does not execute', () => {
    const r = check(V22.filter((s) => s !== 'parcoursClosedStepsDeleted'), LEGAL_DRAFTS_V22_NOTICE);
    expect(r.status).toBe('FAIL'); expect(r.detail).toMatch(/parcoursClosedStepsDeleted/);
  });
  it('FAIL: a new step executes while v21 (which says it is not active) is in force', () => {
    const r = check([...V21, 'testimonialsPendingExpired'], LEGAL_DRAFTS_V21_NOTICE);
    expect(r.status).toBe('FAIL'); expect(r.detail).toMatch(/testimonialsPendingExpired/);
  });
});
