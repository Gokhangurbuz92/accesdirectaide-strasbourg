/**
 * R12.1 D3-J22-31 — §22 family 31 « other critical journeys from the register », enumerated and tested end to end on SYNTHETIC data (never live
 * citizen data). The register rows that describe a journey not already covered by families 1–30 (docs/qa/R11_JOURNEY_COVERAGE.md §2) are:
 *   31a moving to another territory      (D1-§11A-14) re-check every step, authority never assumed, own valid documents only, portable plan
 *   31b limited energy / time            (D1-§11B-17) the person's own rhythm, every official deadline still shown
 *   31c telling one organisation a change (D1-§11B-13) closed codes, preview + confirmation, one organisation, LAB-only capability
 *   31d proving a referral was received  (D1-§11B-18) distinct delivered / acknowledged / accepted receipts, verifiable without identity
 *   31e community help → a professional  (D1-§11B-20) a volunteer claiming a professional role is flagged; the person is sent to a structure
 *   31f organisation keeping its tool    (D1-§11B-01) integration profile: ADA's consented state prevails, never an administrator by mapping
 *   31g a document to sign               (D1-§8-18)   no signature feature switches itself on; only the native acknowledgement exists
 * Each journey is chained here as one person's / one organisation's path; the per-feature detail and UI checks live in the r121-*.test.* files and
 * the real-database part (ownership, other person, other organisation, withdrawal, receipt for her own referral) in
 * tests/integration/r121-citizen-sharing-db.test.js. This is a synthetic test: it says nothing about real-user comprehension or legal acceptance.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { throw new Error('database touched'); } }) }));

const { documentReuse, portablePlan, recheckAfter } = await import('../../src/lib/lifeEventPortability.js');
const { effortPlan } = await import('../../src/lib/effortBudget.js');
const { CHANGE_CODES, readChanges } = await import('../../src/lib/changeSharing.js');
const { issueReceipt, receiptKey, verifyReceipt } = await import('../../api/lib/referral-receipt.js');
const { noteProblems } = await import('../../api/_services/entraide.js');
const { mapRole, mayWrite, reconcile } = await import('../../api/lib/partner-adapter/integration-profile.js');
const { CAPABILITIES, capabilityState } = await import('../../api/_utils/capabilities.js');
const { DOCUMENT_TYPES, UNAVAILABLE_TYPES } = await import('../../src/lib/caseDocumentPolicy.js');

const TODAY = '2026-12-07';
const PROD = { VERCEL_ENV: 'production' };
// one synthetic person (no real data): job loss, then a move from Strasbourg to another département
const STEPS = [
  { id: 's1', title: 'Demande de logement social', stepType: 'DEMANDE_LOGEMENT_SOCIAL', status: 'TODO', dueDate: '2026-12-15', dueSourceUrl: 'https://www.service-public.fr/particuliers/vosdroits/F869', userId: 'u-synthetic' },
  { id: 's2', title: 'Inscription France Travail', stepType: 'X', status: 'TODO', followup: { priority: 'HIGH' } },
  { id: 's3', title: 'Prime d’activité', stepType: 'X', status: 'TODO', dueDate: '2027-02-01' },
  { id: 's4', title: 'Carte Vitale', stepType: 'X', status: 'CLOSED' },
];

describe('31 — other critical journeys from the register (synthetic, end to end)', () => {
  it('31a + 31b: she moves; every open step is re-checked, her old proof of address is not reused, she leaves with her plan at her own pace', () => {
    const recheck = recheckAfter('territory_change', STEPS);
    expect(recheck.map((r) => r.id)).toEqual(['s1', 's2', 's3']);
    expect(recheck.every((r) => r.authority === 'TO_CONFIRM' && r.recheck)).toBe(true);
    const reuse = (doc) => documentReuse(doc, 'territory_change', TODAY).reuse;
    expect(reuse({ category: 'identite', expiresAt: '2031-01-01' })).toBe('VALID');
    expect(reuse({ category: 'logement', expiresAt: '2031-01-01' })).toBe('OUTDATED_BY_CHANGE');
    expect(reuse({ category: 'sante' })).toBe('NOT_SUGGESTED');
    expect(reuse({ category: 'identite', source: 'STRUCTURE' })).toBe('NOT_YOURS');
    const file = portablePlan(STEPS, TODAY);
    expect(JSON.stringify(file)).not.toMatch(/u-synthetic|"id"/);
    expect(file.steps).toHaveLength(4);
    const plan = effortPlan(STEPS, { perSession: 1 }, TODAY);
    expect(plan.now).toHaveLength(1);
    expect(plan.deadlines.map((d) => [d.id, d.urgent])).toEqual([['s1', true], ['s3', false]]);   // the urgent deadline is never hidden by the chunk
  });

  it('31c: she tells her accompanying organisation only « address changed », after the preview; nothing free-text; never open in Production', () => {
    expect(readChanges({ changes: ['ADDRESS'] })).toEqual({ ok: false, code: 'PREVIEW_NOT_CONFIRMED' });
    expect(readChanges({ changes: ['ADDRESS'], confirm: true })).toEqual({ ok: true, changes: ['ADDRESS'] });
    expect(readChanges({ changes: ['Je suis malade'], confirm: true }).ok).toBe(false);
    expect(CHANGE_CODES).toContain('ADDRESS');
    expect(capabilityState('citizen.change_sharing', { ...PROD, ADA_CAPABILITIES_OPEN: 'citizen.change_sharing' }).open).toBe(false);
  });

  it('31d: her new housing referral was delivered then accepted; she shows a receipt that proves it without saying who she is', () => {
    const key = receiptKey({ ADA_ENCRYPTION_KEY: 'k'.repeat(64) });
    const delivered = issueReceipt({ eventId: 'ev-synthetic-1', toStatus: 'SENT', createdAt: '2026-12-03T08:00:00Z' }, key);
    const accepted = issueReceipt({ eventId: 'ev-synthetic-2', toStatus: 'ACCEPTED', createdAt: '2026-12-05T08:00:00Z' }, key);
    expect(verifyReceipt(delivered.receipt, key)).toEqual({ valid: true, kind: 'DELIVERED', day: '2026-12-03' });
    expect(verifyReceipt(accepted.receipt, key)).toEqual({ valid: true, kind: 'ACCEPTED', day: '2026-12-05' });
    expect(verifyReceipt(delivered.receipt.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), key).valid).toBe(false);
    expect(receiptKey({})).toBeNull();   // no key: nothing issued
    expect(CAPABILITIES['citizen.referral_receipts']).toMatchObject({ aipd: 'out' });
    expect(capabilityState('citizen.referral_receipts', PROD).open).toBe(false);
  });

  it('31e: a volunteer offering help claims to be a social worker; it is flagged, and the page sends her to a structure that decides', () => {
    expect(noteProblems('Je suis assistante sociale, je peux regarder votre dossier')).toContain('EXPERT_ROLE_CLAIM');
    expect(noteProblems('Je peux vous accompagner à la mairie mardi')).not.toContain('EXPERT_ROLE_CLAIM');
    const page = readFileSync('src/pages/CompteEntraide.jsx', 'utf8');
    expect(page).toMatch(/to=\{HUMAN_HELP_DIRECTORY\}/);
    expect(page).toMatch(/\/par-ou-commencer/);
  });

  it('31f: the receiving organisation keeps its own tool; its view diverges, ADA’s consented state prevails and nothing is fixed silently', () => {
    expect(mayWrite('referral.status', 'PARTNER')).toBe(false);
    expect(mayWrite('referral.receiverAnswer', 'PARTNER')).toBe(true);
    expect(mapRole('directeur', { directeur: 'STRUCTURE_ADMIN' })).toBeNull();
    expect(reconcile([{ id: 'r1', status: 'ACCEPTED' }], [{ id: 'r1', status: 'DECLINED' }])).toMatchObject({ diverging: [{ id: 'r1', prevails: 'ADA' }], autoFixed: 0 });
  });

  it('31g: a document to sign: no signature product can switch itself on; the institution form stays unavailable', () => {
    expect(UNAVAILABLE_TYPES).toContain('FORMULAIRE_INSTITUTION');
    expect(DOCUMENT_TYPES.FORMULAIRE_INSTITUTION).toBeUndefined();   // not creatable at all
    expect(Object.keys(CAPABILITIES).filter((c) => /sign/i.test(c))).toEqual([]);
  });

  it('every journey of family 31 has its dedicated test file', () => {
    for (const f of ['r121-life-event-portability.test.jsx', 'r121-effort-budget.test.jsx', 'r121-change-sharing.test.jsx', 'r121-referral-receipt.test.js',
      'r121-community-handoff.test.jsx', 'r121-dual-positioning.test.js', 'r121-signature-never-auto-enabled.test.js']) expect(existsSync(`tests/unit/${f}`)).toBe(true);
    expect(existsSync('tests/integration/r121-citizen-sharing-db.test.js')).toBe(true);
  });
});
