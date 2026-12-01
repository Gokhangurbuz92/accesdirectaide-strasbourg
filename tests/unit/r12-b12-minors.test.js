/**
 * R12 / B12 (owner decision 30/11/2026) — minors and legal guardian verification, on synthetic data only (docs/adr/R12-minors-b12.md).
 * Pure rules (lifecycle, holds between separated parents, scope limits, consent thresholds, the administrator's facts), the flows on an in-memory store
 * (verification lifecycle, contest, revocation, majority transition, cross-family attempts), the closed capability, migration 0069 and the public
 * information that stays reachable without an account at every age. The same flows on PostgreSQL: tests/integration/r12-b12-minors-db.test.js.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import {
  lifecycleOf, minorHolds, isEffective, allowedPurposes, consentRequirement, jointConsentOutcome, verificationFacts, loadGuardianPolicy, parisToday, referenceOf,
  declareGuardian, confirmAsGuardian, requestStrongVerification, revokeGuardianship, contestAsMinor, listGuardianships, guardianView, hasEffectiveGuardian,
  adminQueue, adminVerify, adminRefuse, adminContest, adminReinstate, adminEnd, recordStrongVerification,
  GUARDIAN_PURPOSES, NEVER_PURPOSES, MINOR_LEGAL_REFERENCES, MAJORITY_AGE, DIGITAL_CONSENT_AGE_FR, STRONG_METHODS, EVIDENCE_KINDS,
} from '../../api/_services/guardianship.js';
import { CAPABILITIES, capabilityState, capabilitiesOfRoute } from '../../api/_utils/capabilities.js';
import { detectHolds } from '../../api/_services/relations.js';
import { isAllowedInPublicBeta } from '../../api/_utils/public-beta.js';

const NOW = Date.parse('2026-12-01T10:00:00Z');
const TODAY = '2026-12-01';
const POLICY = Object.freeze({ configured: true, strongMethods: ['ORIGINAL_SHOWN', 'CERTIFIED_COPY_EXAMINED'], scopes: ['ACCOUNT_STATUS', 'RDV_READ', 'VAULT', 'HEALTH', 'MESSAGES'] });
const FACTS = Object.freeze({ authorityKind: 'AUTORITE_PARENTALE', exercise: 'JOINT', evidenceKind: 'LIVRET_FAMILLE', method: 'ORIGINAL_SHOWN', majorityOn: '2030-03-15', note: 'Livret de famille synthétique présenté en personne' });
const verified = (o = {}) => ({ id: 'a', status: 'VERIFIED_STRONG', verifiedAt: new Date(NOW), validUntil: '2030-03-14', majorityOn: '2030-03-15', authorityKind: 'AUTORITE_PARENTALE', exercise: 'JOINT', ...o });

/** synthetic accounts and links in memory (no real person): two families, an adult with no link */
function memoryStore(policy = POLICY) {
  const users = {
    minor: { email: 'mineur.a@example.test', band: 'moins-de-18', verified: true, name: 'Mineur A' },
    mother: { email: 'parent.a1@example.test', band: '25-59', verified: true, name: 'Parent A1' },
    father: { email: 'parent.a2@example.test', band: '25-59', verified: true, name: 'Parent A2' },
    minorB: { email: 'mineur.b@example.test', band: 'moins-de-18', verified: true, name: 'Mineur B' },
    parentB: { email: 'parent.b@example.test', band: '25-59', verified: true, name: 'Parent B' },
    stranger: { email: 'adulte.c@example.test', band: '25-59', verified: true, name: 'Adulte C' },
  };
  const rel = []; const audits = []; const logs = []; let n = 0;
  return { rel, audits, logs,
    policy: () => policy,
    factsInstalled: async () => true,
    ageBandOf: async (id) => users[id]?.band ?? null,
    findUserByEmail: async (e) => { const k = Object.keys(users).find((u) => users[u].email === e); return k ? { id: k } : null; },
    emailVerified: async (id) => Boolean(users[id]?.verified),
    displayNames: async (ids) => Object.fromEntries(ids.map((i) => [i, users[i]?.name || null])),
    relationshipsOf: async (id) => rel.filter((r) => r.minorId === id || r.guardianId === id).map((r) => ({ ...r })),
    relationship: async (id) => { const r = rel.find((x) => x.id === id); return r ? { ...r } : null; },
    reviewRows: async () => rel.map((r) => ({ ...r })),
    insertRelationship: async (row) => { const r = { id: `g${(n += 1)}`, createdAt: new Date('2026-11-01T10:00:00Z'), ...row }; rel.push(r); return [r]; },
    updateRelationship: async (id, patch, from = null) => { const r = rel.find((x) => x.id === id); if (!r || (from && !from.includes(r.status))) return 0; Object.assign(r, patch); return 1; },
    appointmentsOf: async (minorId) => (minorId === 'minor' ? [{ startAt: '2026-12-10T09:00:00.000Z', status: 'confirmed', structureName: 'Structure fictive' }] : []),
    audit: async (minorId, purpose, decision) => { audits.push({ minorId, purpose, decision }); },
    log: async (minorId, actor, action, details) => { logs.push({ minorId, actor, action, details }); },
  };
}
/** declare → confirm → ask for the review, for one guardian of one minor */
async function toReview(s, minor, guardian) {
  await declareGuardian(minor, { guardianEmail: `${guardian === 'mother' ? 'parent.a1' : guardian === 'father' ? 'parent.a2' : 'parent.b'}@example.test` }, s);
  const id = s.rel.at(-1).id;
  await confirmAsGuardian(guardian, id, s);
  await requestStrongVerification(guardian, id, s);
  return id;
}

describe('B12 — legal thresholds read on official sources (no rule from memory)', () => {
  it('majority 18 (C. civ. art. 414) and digital consent 15 (loi 78-17 art. 45) carry their Légifrance / CNIL source, identifier and read date', () => {
    expect(MAJORITY_AGE).toBe(18);
    expect(DIGITAL_CONSENT_AGE_FR).toBe(15);
    const byId = Object.fromEntries(MINOR_LEGAL_REFERENCES.map((r) => [r.id, r]));
    expect(byId['LIL-45'].url).toBe('https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000037823135');
    expect(byId['CC-414'].url).toMatch(/LEGIARTI000006427400$/);
    for (const r of MINOR_LEGAL_REFERENCES) {
      expect(r.url).toMatch(/^https:\/\/(www\.legifrance\.gouv\.fr|cnil\.fr)\//);
      expect(r.readOn).toBe('2026-12-01');
      expect(r.inForceSince).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
  it('the 15-year rule applies only to consent-based processing and cannot be applied without an age the platform does not collect', () => {
    expect(consentRequirement({ basis: 'CONSENT', age: 14 }).rule).toBe('MINOR_AND_HOLDER_JOINTLY');
    expect(consentRequirement({ basis: 'CONSENT', age: 15 }).rule).toBe('MINOR_ALONE');
    expect(consentRequirement({ basis: 'CONSENT', age: 18 }).rule).toBe('ADULT');
    expect(consentRequirement({ basis: 'CONSENT' }).rule).toBe('UNKNOWN_AGE');   // only the band « moins-de-18 » exists
    expect(consentRequirement({ basis: 'CONTRACT', age: 12 }).rule).toBe('POLICY_PENDING');   // not settled by art. 45: the DPO decides
  });
  it('joint consent: one holder is enough in principle, any holder objection or the minor’s refusal stops it', () => {
    expect(jointConsentOutcome({ minor: true, holders: [true, null] })).toBe('GIVEN');
    expect(jointConsentOutcome({ minor: true, holders: [true, false] })).toBe('OBJECTED_BY_HOLDER');
    expect(jointConsentOutcome({ minor: false, holders: [true, true] })).toBe('REFUSED_BY_MINOR');
    expect(jointConsentOutcome({ minor: null, holders: [true] })).toBe('PENDING');
  });
});

describe('B12 — lifecycle (pure)', () => {
  it('maps the stored states to declared, under review, verified, refused, expired, contested, revoked, ended (majority or other)', () => {
    expect(lifecycleOf({ status: 'DECLARED' }, TODAY)).toBe('DECLARED');
    expect(lifecycleOf({ status: 'EMAIL_VERIFIED' }, TODAY)).toBe('DECLARED');
    expect(lifecycleOf({ status: 'STRONGER_VERIFICATION_REQUIRED' }, TODAY)).toBe('UNDER_REVIEW');
    expect(lifecycleOf(verified(), TODAY)).toBe('VERIFIED');
    expect(lifecycleOf({ status: 'REFUSED' }, TODAY)).toBe('REFUSED');
    expect(lifecycleOf({ status: 'CONTESTED' }, TODAY)).toBe('CONTESTED');
    expect(lifecycleOf({ status: 'REVOKED' }, TODAY)).toBe('REVOKED');
    expect(lifecycleOf({ status: 'ENDED', endReason: 'EMANCIPATION' }, TODAY)).toBe('ENDED');
    expect(lifecycleOf({ status: 'ENDED', endReason: 'MAJORITY' }, TODAY)).toBe('ENDED_MAJORITY');
  });
  it('expiry and majority are computed on the Paris calendar day: the end day is the last effective day, the 18th birthday ends everything', () => {
    expect(lifecycleOf(verified({ validUntil: '2027-01-31' }), '2027-01-31')).toBe('VERIFIED');
    expect(lifecycleOf(verified({ validUntil: '2027-01-31' }), '2027-02-01')).toBe('EXPIRED');
    expect(lifecycleOf(verified(), '2030-03-14')).toBe('VERIFIED');
    expect(lifecycleOf(verified(), '2030-03-15')).toBe('ENDED_MAJORITY');
    expect(lifecycleOf({ status: 'STRONGER_VERIFICATION_REQUIRED', majorityOn: '2030-03-15' }, '2030-03-15')).toBe('ENDED_MAJORITY');
    // a verification recorded before 0069 (no facts) has no effect: a new review is needed
    expect(lifecycleOf({ status: 'VERIFIED_STRONG' }, TODAY)).toBe('EXPIRED');
    expect(parisToday(Date.parse('2026-12-31T23:30:00Z'))).toBe('2027-01-01');   // already 1 January in Strasbourg
  });
});

describe('B12 — separated parents and conflicts are held, never decided by the platform (pure)', () => {
  it('two holders of a joint authority, each verified independently: both effective, no hold', () => {
    const links = [verified({ id: 'a' }), verified({ id: 'b' })];
    expect(minorHolds(links, TODAY)).toEqual([]);
    expect(isEffective(links[0], links, TODAY) && isEffective(links[1], links, TODAY)).toBe(true);
  });
  it('one verified, the other still declared: the verified one is effective, the other is « each verified separately »', () => {
    const links = [verified({ id: 'a' }), { id: 'b', status: 'EMAIL_VERIFIED' }];
    expect(minorHolds(links, TODAY)).toEqual([{ code: 'SEPARATED_PARENTS_PENDING', refs: ['b'], humanStep: 'EACH_HOLDER_VERIFIED_SEPARATELY' }]);
    expect(isEffective(links[0], links, TODAY)).toBe(true);
    expect(isEffective(links[1], links, TODAY)).toBe(false);
  });
  it('a SOLE authority next to another live link, or two different authority kinds, holds both until an administrator decides', () => {
    const sole = [verified({ id: 'a', exercise: 'SOLE' }), { id: 'b', status: 'STRONGER_VERIFICATION_REQUIRED' }];
    expect(minorHolds(sole, TODAY).find((h) => h.code === 'AUTHORITY_CONFLICT')).toEqual({ code: 'AUTHORITY_CONFLICT', refs: ['a', 'b'], humanStep: 'ADMIN_REVIEW' });
    expect(isEffective(sole[0], sole, TODAY)).toBe(false);
    const kinds = [verified({ id: 'a' }), verified({ id: 'b', authorityKind: 'DELEGATION_AUTORITE_PARENTALE' })];
    expect(minorHolds(kinds, TODAY).map((h) => h.code)).toEqual(['AUTHORITY_CONFLICT']);
    expect(hasEffectiveGuardian(kinds, NOW)).toBe(false);
    // the conflict disappears with the other link: a revoked or ended link is not live
    expect(minorHolds([sole[0], { id: 'b', status: 'REVOKED' }], TODAY)).toEqual([]);
  });
  it('a contested link is held and has no effect; the relations view shows the codes the guardian service computed', () => {
    const links = [{ ...verified({ id: 'a' }), status: 'CONTESTED' }, verified({ id: 'b' })];
    expect(minorHolds(links, TODAY)).toEqual([{ code: 'CONTESTED', refs: ['a'], humanStep: 'ADMIN_REVIEW' }]);
    expect(isEffective(links[1], links, TODAY)).toBe(true);
    const holds = detectHolds({ legal: [], trusted: [], guardians: [{ id: 'a', role: 'minor', holds: ['CONTESTED'] }, { id: 'b', role: 'minor', holds: [] }] });
    expect(holds).toEqual([{ code: 'CONTESTED', refs: ['gd:a'], humanStep: 'ADMIN_REVIEW' }]);
  });
});

describe('B12 — scope limits: purposes only, never health, vault, messages or security', () => {
  it('a policy can only grant the closed vocabulary; NEVER_PURPOSES are dropped whatever the policy says', () => {
    expect(allowedPurposes(POLICY.scopes)).toEqual(['ACCOUNT_STATUS', 'RDV_READ']);
    expect(allowedPurposes(['VAULT', 'HEALTH', 'SECURITY', 'EXPORT', 'DELETION', 'DELEGATIONS', 'MESSAGES', 'PARCOURS_SENSITIVE', 'DOCUMENTS'])).toEqual([]);
    expect(allowedPurposes('ACCOUNT_STATUS')).toEqual([]);
    for (const p of GUARDIAN_PURPOSES) expect(NEVER_PURPOSES).not.toContain(p);
    const env = { ADA_AGE_POLICY_JSON: JSON.stringify({ status: 'CONFIGURED', version: 'dpo-test', guardianVerification: { strongMethods: ['ORIGINAL_SHOWN', 'SELFIE'], scopes: ['RDV_READ', 'VAULT'] } }) };
    expect(loadGuardianPolicy(env).strongMethods).toEqual(['ORIGINAL_SHOWN']);
    expect(allowedPurposes(loadGuardianPolicy(env).scopes)).toEqual(['RDV_READ']);
  });
});

describe('B12 — the administrator’s facts (examined outside the platform; pure validation)', () => {
  const v = (o) => verificationFacts({ ...FACTS, ...o }, TODAY, POLICY);
  it('accepts consistent facts; the end defaults to the eve of the 18th birthday; nothing about the document itself is kept', () => {
    expect(v({})).toEqual({ ok: true, facts: { authorityKind: 'AUTORITE_PARENTALE', exercise: 'JOINT', evidenceKind: 'LIVRET_FAMILLE', verificationMethod: 'ORIGINAL_SHOWN', validUntil: '2030-03-14', majorityOn: '2030-03-15' },
      note: 'Livret de famille synthétique présenté en personne' });
    expect(v({ validUntil: '2028-06-30' }).facts.validUntil).toBe('2028-06-30');
  });
  it('refuses: no policy, an unknown or disallowed method, evidence that does not establish the authority, a joint tutelle, impossible dates, no note', () => {
    expect(verificationFacts(FACTS, TODAY, loadGuardianPolicy({})).code).toBe('POLICY_PENDING');
    expect(v({ method: 'PROFESSIONAL_ATTESTATION' }).code).toBe('METHOD_NOT_ALLOWED');
    expect(v({ method: 'SELFIE' }).code).toBe('METHOD_NOT_ALLOWED');
    expect(v({ evidenceKind: 'DECISION_TUTELLE' }).code).toBe('INVALID_EVIDENCE');
    expect(v({ authorityKind: 'TUTELLE_MINEUR', evidenceKind: 'DECISION_TUTELLE' }).code).toBe('INVALID_EXERCISE');
    expect(v({ authorityKind: 'TUTELLE_MINEUR', evidenceKind: 'DECISION_TUTELLE', exercise: 'SOLE' }).ok).toBe(true);
    expect(v({ majorityOn: TODAY }).code).toBe('INVALID_MAJORITY_DATE');   // already 18
    expect(v({ majorityOn: '2045-01-01' }).code).toBe('INVALID_MAJORITY_DATE');   // more than 18 years away
    expect(v({ majorityOn: '2030-02-30' }).code).toBe('INVALID_MAJORITY_DATE');
    expect(v({ validUntil: '2030-03-15' }).code).toBe('INVALID_END_DATE');
    expect(v({ validUntil: '2026-11-30' }).code).toBe('INVALID_END_DATE');
    expect(v({ note: 'court' }).code).toBe('reason_required');
    expect(v({ note: 'Pièce <b>vue</b> en personne' }).code).toBe('reason_required');
    expect(STRONG_METHODS).toEqual(expect.arrayContaining(['ORIGINAL_SHOWN', 'CERTIFIED_COPY_EXAMINED', 'COURT_CONFIRMATION']));
    expect(Object.keys(EVIDENCE_KINDS)).toEqual(['ACTE_NAISSANCE', 'LIVRET_FAMILLE', 'JUGEMENT_JAF', 'DECISION_TUTELLE', 'JUGEMENT_DELEGATION']);
  });
});

describe('B12 — flows on synthetic accounts (in memory)', () => {
  it('verification lifecycle: declared → under review → verified (with facts) → the guardian sees only the granted purposes; every step is traced', async () => {
    const s = memoryStore();
    const id = await toReview(s, 'minor', 'mother');
    expect((await listGuardianships('minor', s, NOW)).guardianships[0]).toMatchObject({ lifecycle: 'UNDER_REVIEW', effective: false, reference: referenceOf(id) });
    expect((await guardianView('mother', id, s, NOW)).code).toBe('LINK_NOT_EFFECTIVE');
    expect((await adminVerify('admin@example.test', { id, ...FACTS }, s, NOW)).guardianship).toMatchObject({ status: 'VERIFIED_STRONG', validUntil: '2030-03-14' });
    expect((await adminVerify('admin@example.test', { id, ...FACTS }, s, NOW)).code).toBe('INVALID_STATE');   // only once
    const seen = await guardianView('mother', id, s, NOW);
    expect(seen.view).toEqual({ id, purposes: ['ACCOUNT_STATUS', 'RDV_READ'], accountStatus: { lifecycle: 'VERIFIED', validUntil: '2030-03-14', minorAccountsOpen: true },
      appointments: [{ startAt: '2026-12-10T09:00:00.000Z', status: 'confirmed', structureName: 'Structure fictive' }] });
    expect(JSON.stringify(seen)).not.toMatch(/vault|coffre|health|sant|message|@example/i);
    expect(s.logs.map((l) => l.action)).toEqual(['guardian.verification_recorded', 'GUARDIAN_VIEWED']);
    expect(s.logs[0].details).not.toHaveProperty('majorityOn');   // the birthday never goes to the audit trail
    expect(s.audits.map((a) => a.purpose)).toEqual(['GUARDIAN_LINK_DECLARED', 'GUARDIAN_LINK_EMAIL_VERIFIED', 'GUARDIAN_LINK_STRONGER_VERIFICATION_REQUIRED', 'GUARDIAN_LINK_VERIFIED_STRONG:ORIGINAL_SHOWN']);
    expect(hasEffectiveGuardian(await s.relationshipsOf('minor'), NOW)).toBe(true);
    // the retired method-only entry point refuses instead of verifying without facts
    expect((await recordStrongVerification({ verifierId: 'x', isVerifier: true }, id, { method: 'ORIGINAL_SHOWN' }, s, NOW)).code).toBe('INVALID_STATE');
  });
  it('separated parents: each holder verified independently; a SOLE authority beside the other parent is held for both, the admin decides', async () => {
    const s = memoryStore();
    const a = await toReview(s, 'minor', 'mother');
    const b = await toReview(s, 'minor', 'father');
    await adminVerify('admin@example.test', { id: a, ...FACTS }, s, NOW);
    let minorView = await listGuardianships('minor', s, NOW);
    expect(minorView.guardianships.find((g) => g.id === b).holds).toEqual(['SEPARATED_PARENTS_PENDING']);
    expect(minorView.guardianships.find((g) => g.id === a).effective).toBe(true);
    // the father's evidence says he exercises the authority alone: both links are held, nothing is decided by the platform
    await adminVerify('admin@example.test', { id: b, ...FACTS, exercise: 'SOLE', evidenceKind: 'JUGEMENT_JAF', method: 'CERTIFIED_COPY_EXAMINED' }, s, NOW);
    minorView = await listGuardianships('minor', s, NOW);
    expect(minorView.guardianships.every((g) => g.held && !g.effective && g.scopes.length === 0)).toBe(true);
    expect((await guardianView('mother', a, s, NOW)).code).toBe('LINK_NOT_EFFECTIVE');
    // the guardian learns that a review is pending, never that another holder exists
    const motherView = await listGuardianships('mother', s, NOW);
    expect(motherView.guardianships[0]).toMatchObject({ held: true, holds: [], effective: false });
    const q = await adminQueue(s, NOW);
    expect(q.held.map((x) => x.id).sort()).toEqual([a, b].sort());
    expect(q.held.every((x) => x.holds.includes('AUTHORITY_CONFLICT') && x.otherLiveLinks === 1)).toBe(true);
    expect(JSON.stringify(q)).not.toMatch(/@example|Parent A|Mineur/);
    // the administrator ends the mother's link (authority withdrawn, read on the JAF decision): the father's sole authority becomes effective
    expect((await adminEnd('admin@example.test', { id: a, reason: 'AUTHORITY_WITHDRAWN', note: 'Décision JAF synthétique examinée' }, s)).guardianship.status).toBe('ENDED');
    expect((await guardianView('father', b, s, NOW)).ok).toBe(true);
    expect((await guardianView('mother', a, s, NOW)).code).toBe('LINK_NOT_EFFECTIVE');
  });
  it('contest by the minor stops every effect at once; the administrator reinstates (still within dates) or refuses', async () => {
    const s = memoryStore();
    const id = await toReview(s, 'minor', 'mother');
    await adminVerify('admin@example.test', { id, ...FACTS }, s, NOW);
    expect((await contestAsMinor('mother', id, s)).status).toBe(404);   // only the minor of that link
    expect((await contestAsMinor('minor', id, s)).guardianship.status).toBe('CONTESTED');
    expect((await guardianView('mother', id, s, NOW)).code).toBe('LINK_NOT_EFFECTIVE');
    expect(hasEffectiveGuardian(await s.relationshipsOf('minor'), NOW)).toBe(false);
    expect((await revokeGuardianship('mother', id, s)).guardianship.status).toBe('REVOKED');   // withdrawal stays possible at any time
    const id2 = await toReview(s, 'minor', 'father');
    await adminVerify('admin@example.test', { id: id2, ...FACTS }, s, NOW);
    await adminContest('admin@example.test', { id: id2, note: 'Appel synthétique de l’autre parent reçu' }, s);
    expect((await adminReinstate('admin@example.test', { id: id2, note: 'Pièces revues, lien maintenu' }, s, NOW)).guardianship.status).toBe('VERIFIED_STRONG');
    expect((await guardianView('father', id2, s, NOW)).ok).toBe(true);
    await contestAsMinor('minor', id2, s);
    expect((await adminRefuse('admin@example.test', { id: id2, note: 'Contestation fondée, lien refusé' }, s)).guardianship.status).toBe('REFUSED');
    expect((await adminReinstate('admin@example.test', { id: id2, note: 'Tentative après refus' }, s, NOW)).code).toBe('LINK_ENDED');
    expect((await adminRefuse('admin@example.test', { id: id2, note: 'x' }, s)).code).toBe('reason_required');
  });
  it('revocation by either person and expiry close the gate; a revoked link cannot be revived', async () => {
    const s = memoryStore();
    const id = await toReview(s, 'minor', 'mother');
    await adminVerify('admin@example.test', { id, ...FACTS, validUntil: '2027-01-31' }, s, NOW);
    expect(hasEffectiveGuardian(await s.relationshipsOf('minor'), Date.parse('2027-01-31T12:00:00Z'))).toBe(true);
    const later = Date.parse('2027-02-01T08:00:00Z');
    expect((await listGuardianships('minor', s, later)).guardianships).toEqual([]);   // settled: EXPIRED is no longer listed
    expect(s.rel[0].status).toBe('EXPIRED');
    expect(s.audits.at(-1)).toEqual({ minorId: 'minor', purpose: 'GUARDIAN_LINK_EXPIRED', decision: false });
    expect((await guardianView('mother', id, s, later)).code).toBe('LINK_NOT_EFFECTIVE');
    expect((await revokeGuardianship('minor', id, s)).code).toBe('LINK_ENDED');
  });
  it('majority transition: on the 18th birthday the link ends by itself (persisted once, traced) and the person alone controls the account', async () => {
    const s = memoryStore();
    const id = await toReview(s, 'minor', 'mother');
    await adminVerify('admin@example.test', { id, ...FACTS }, s, NOW);
    const birthday = Date.parse('2030-03-15T00:30:00+01:00');
    expect((await guardianView('mother', id, s, birthday)).code).toBe('LINK_NOT_EFFECTIVE');
    expect(s.rel[0]).toMatchObject({ status: 'ENDED', endReason: 'MAJORITY', scopes: [] });
    const out = await listGuardianships('minor', s, birthday);
    expect(out.guardianships).toEqual([]);
    expect(out.ended).toEqual([{ id, role: 'minor', lifecycle: 'ENDED_MAJORITY' }]);
    expect(s.audits.filter((a) => a.purpose === 'GUARDIAN_LINK_ENDED:MAJORITY')).toHaveLength(1);
    expect(hasEffectiveGuardian(await s.relationshipsOf('minor'), birthday)).toBe(false);
    expect((await adminReinstate('admin@example.test', { id, note: 'Tentative après majorité' }, s, birthday)).code).toBe('LINK_ENDED');
  });
  it('cross-family attempts: a parent of another family, a stranger or the other minor get 404 and no content, on every action', async () => {
    const s = memoryStore();
    const a = await toReview(s, 'minor', 'mother');
    await adminVerify('admin@example.test', { id: a, ...FACTS }, s, NOW);
    const b = await toReview(s, 'minorB', 'parentB');
    await adminVerify('admin@example.test', { id: b, ...FACTS }, s, NOW);
    for (const who of ['parentB', 'stranger', 'minorB', 'father']) {
      expect((await guardianView(who, a, s, NOW)).status, who).toBe(404);
      expect((await revokeGuardianship(who, a, s)).status, who).toBe(404);
      expect((await contestAsMinor(who, a, s)).status, who).toBe(404);
      expect((await confirmAsGuardian(who, a, s)).status, who).toBe(404);
      expect((await requestStrongVerification(who, a, s)).status, who).toBe(404);
      expect(JSON.stringify(await listGuardianships(who, s, NOW))).not.toMatch(/Mineur A|Parent A1/);
    }
    expect((await guardianView('minor', a, s, NOW)).status).toBe(404);   // the minor is not the guardian of her own link
    expect((await guardianView('mother', 'g-unknown', s, NOW)).status).toBe(404);
    expect(s.logs.filter((l) => l.action === 'GUARDIAN_VIEWED')).toEqual([]);
  });
});

describe('B12 — gating: sensitive operations closed, truthful « pas encore ouvert »', () => {
  const PROD = { VERCEL_ENV: 'production' };
  it('citizen.guardian_access and citizen.minor_accounts never open by a switch in Production; citizen.guardians stays closed until listed', () => {
    expect(CAPABILITIES['citizen.guardian_access']).toMatchObject({ openable: false, aipd: 'out', requiresHds: false });
    expect(capabilityState('citizen.guardian_access', { ...PROD, ADA_CAPABILITIES_OPEN: 'citizen.guardian_access' }).reason).toBe('NOT_OPENABLE');
    expect(capabilityState('citizen.minor_accounts', { ...PROD, ADA_CAPABILITIES_OPEN: 'citizen.minor_accounts' }).reason).toBe('NOT_OPENABLE');
    expect(capabilityState('citizen.guardians', PROD).open).toBe(false);
    expect(capabilitiesOfRoute('citizen/guardians')).toEqual(['citizen.guardians']);
    expect(capabilitiesOfRoute('admin/guardianships')).toEqual(['citizen.guardians']);
  });
  it('the handler answers the guardian view with a truthful closed state and keeps refusing new links while minors’ accounts are closed', () => {
    const src = fs.readFileSync('api/_handlers/citizen/guardians.js', 'utf8');
    expect(src).toMatch(/capabilityOpen\(GUARDIAN_ACCESS_CAPABILITY\) \? guardianView/);
    expect(src).toMatch(/pas encore ouverte sur ce service/);
    expect(src).toMatch(/capabilityOpen\('citizen\.minor_accounts'\) \? declareGuardian/);
  });
});

describe('B12 — public information for young people stays reachable without an account (no blanket ban)', () => {
  it('the public API answers are not behind a capability, an account or the age policy', () => {
    for (const r of ['aides', 'aides/rsa', 'structures', 'demarches', 'search', 'guides', 'tools', 'dispositifs']) expect(capabilitiesOfRoute(r), r).toEqual([]);
    for (const r of ['aides', 'structures', 'demarches']) expect(isAllowedInPublicBeta('GET', r, { ADA_PUBLIC_BETA_RESTRICTED: '1' }), r).toBe(true);
    for (const f of ['api/_handlers/aides.js', 'api/_handlers/structures.js', 'api/_handlers/demarches.js', 'api/_handlers/search.js']) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/ageGate|evaluateAge|agePolicy|age-policy|isAdultAccount|ageBand/);
    }
  });
  it('the public pages are plain routes (no account guard) and the minors’ notice links them; the age policy keeps public information for all ages', async () => {
    const routes = fs.readFileSync('src/pages/index.jsx', 'utf8');
    for (const p of ['/aides', '/besoins', '/outils', '/structures', '/recherche', '/glossaire', '/questions-frequentes']) {
      expect(routes, p).toMatch(new RegExp(`<Route path="${p}" element={<[A-Za-z]+ />} />`));
    }
    const auth = fs.readFileSync('src/pages/AuthRdvAccess.jsx', 'utf8');
    for (const p of ['/aides', '/besoins', '/outils', '/structures']) expect(auth).toContain(`to="${p}"`);
    expect(auth).toMatch(/Accessible sans compte, à tout âge/);
    const { DEFAULT_AGE_POLICY, evaluateAge } = await import('../../api/lib/agePolicy.js');
    expect(DEFAULT_AGE_POLICY.publicInformation).toBe('ALL_AGES');
    expect(evaluateAge('moins-de-18')).toMatchObject({ publicInformation: true, allowed: false });
  });
});

describe('B12 — migration 0069 (additive, rollback, raw SQL behind a presence check)', () => {
  it('adds columns, CHECKs and indexes only; the rollback refuses to lose recorded facts and forgets its journal row', () => {
    const up = fs.readFileSync('drizzle/0069_r12_minor_guardian_verification.sql', 'utf8');
    const down = fs.readFileSync('drizzle/rollback/0069_down.sql', 'utf8');
    expect(up).not.toMatch(/DROP |DELETE FROM|UPDATE "|ALTER COLUMN|RENAME/);
    expect(up.match(/ADD COLUMN/g)).toHaveLength(10);
    expect(up).toMatch(/"validUntil" < "majorityOn"/);
    expect(down).toMatch(/0069_down refused: a guardian link carries recorded verification, contest or end facts/);
    expect(down).toMatch(/0069_down refused: a guardian link is refused, contested, expired or ended/);
    expect(down).toMatch(/DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1795110000000/);
    const journal = JSON.parse(fs.readFileSync('drizzle/meta/_journal.json', 'utf8')).entries;
    expect(journal.at(-1)).toMatchObject({ idx: 69, when: 1795110000000, tag: '0069_r12_minor_guardian_verification' });
    const snap = JSON.parse(fs.readFileSync('drizzle/meta/0069_snapshot.json', 'utf8'));
    expect(snap.prevId).toBe(JSON.parse(fs.readFileSync('drizzle/meta/0068_snapshot.json', 'utf8')).id);
    // never declared in the Drizzle schema: a database without 0069 keeps working (nothing can be verified there)
    const schema = fs.readFileSync('src/db/schema.ts', 'utf8');
    const block = schema.slice(schema.indexOf("export const GuardianRelationship = pgTable("), schema.indexOf('export const DSRRequest = pgTable('));
    expect(block).not.toMatch(/majorityOn|validUntil|authorityKind|verifiedAt/);
  });
  it('without the 0069 columns no link can be verified or contested (fail-closed)', async () => {
    const s = { ...memoryStore(), factsInstalled: async () => false };
    await declareGuardian('minor', { guardianEmail: 'parent.a1@example.test' }, s);
    expect((await adminVerify('a', { id: 'g1', ...FACTS }, s, NOW)).code).toBe('VERIFICATION_NOT_INSTALLED');
    expect((await contestAsMinor('minor', 'g1', s)).code).toBe('VERIFICATION_NOT_INSTALLED');
    expect((await adminQueue(s, NOW)).installed).toBe(false);
  });
});
