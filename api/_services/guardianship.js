// @ts-nocheck
/**
 * C05 (R30) — the link between a minor's account and a legal guardian's account. Public rights information never depends on it (all ages); it only
 * matters for the account features the age policy marks GUARDIAN_CONSENT_REQUIRED (api/lib/agePolicy.js, ageGate in citizen-account.js).
 *
 *   DECLARED ──(the guardian confirms, with a verified e-mail)──▶ EMAIL_VERIFIED ──(the guardian asks for the strong check)──▶
 *   STRONGER_VERIFICATION_REQUIRED ──(a verifier records a method the policy allows)──▶ VERIFIED_STRONG          any state ──(either person)──▶ REVOKED
 *
 * What this code does NOT decide: which strong methods prove a guardianship, and what a verified guardian may do (scopes). Both come from the age
 * policy configured by the DPO (ADA_AGE_POLICY_JSON.guardianVerification); by default no method is allowed, so no link can reach VERIFIED_STRONG and
 * nothing a minor can do changes. An e-mail confirmation is never treated as proof of guardianship.
 * No account enumeration: declaring a guardian answers the same whether or not the address belongs to an adult's account.
 * Every step is written to the append-only consent ledger (purpose GUARDIAN_LINK, guardian_involved).
 *
 * R12 / B12 (owner decision 30/11/2026; ADR docs/adr/R12-minors-b12.md) — the verification is an EVIDENCE REVIEW by an administrator (named session with
 * MFA) OUTSIDE the platform, like P27 (legal-protection.js): no document is received, stored or read by any model; the administrator records the FACTS the
 * examined evidence confirms (authority kind, joint / sole exercise, kind of evidence, method, the minor's majority date, an earlier end) in the columns of
 * migration 0069 (raw SQL behind guardianFactsInstalled: without 0069 nothing can be verified). The B12 lifecycle seen by people (lifecycleOf):
 *   DECLARED (DECLARED, EMAIL_VERIFIED) → UNDER_REVIEW (STRONGER_VERIFICATION_REQUIRED) → VERIFIED (VERIFIED_STRONG, before validUntil / majorityOn)
 *   REFUSED (administrator) · CONTESTED (the minor, or the administrator on information received outside the platform: every effect stops at once)
 *   EXPIRED (validUntil passed) · ENDED_MAJORITY (majorityOn reached, C. civ. art. 414: the link ends, the person alone controls the account)
 *   ENDED (administrator: emancipation, authority withdrawn, decision changed, deceased, contest upheld, other) · REVOKED (either person)
 * Each holder of the authority is verified INDEPENDENTLY (separated parents: two links, two reviews); the platform never decides between them — a verified
 * SOLE authority next to another live link, or a contest, is HELD for an administrator (minorHolds) and a held link has no effect.
 * What a verified, non-held guardian may see is scoped by purpose (GUARDIAN_PURPOSES, from the DPO policy, closed vocabulary): never health, Mon Coffre,
 * messages, the account's security, export, deletion or delegations (NEVER_PURPOSES: each needs its own gate). That view is capability
 * citizen.guardian_access, NOT openable by a switch until the legal validation listed in the ADR.
 */
import crypto from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { capabilityOpen } from '../_utils/capabilities.js';

export const GUARDIAN_STATES = ['DECLARED', 'EMAIL_VERIFIED', 'STRONGER_VERIFICATION_REQUIRED', 'VERIFIED_STRONG', 'REVOKED', 'REFUSED', 'CONTESTED', 'EXPIRED', 'ENDED'];
/** B12: states with no way back (a renewal or a correction is a new declaration) */
export const TERMINAL_STATES = Object.freeze(['REVOKED', 'REFUSED', 'EXPIRED', 'ENDED']);
/** B12: the lifecycle the people and the administrator see */
export const B12_LIFECYCLE = Object.freeze(['DECLARED', 'UNDER_REVIEW', 'VERIFIED', 'REFUSED', 'EXPIRED', 'CONTESTED', 'REVOKED', 'ENDED_MAJORITY', 'ENDED']);
/**
 * the closed vocabulary of strong methods a policy may allow (none is allowed by default). B12 adds the three ways an administrator examines evidence
 * OUTSIDE the platform (as P27: legal-protection.js VERIFICATION_METHODS) — the document itself never reaches the platform.
 */
export const STRONG_METHODS = ['PROFESSIONAL_ATTESTATION', 'IDENTITY_DOCUMENT_CHECK', 'OFFICIAL_IDENTITY_SERVICE', 'ORIGINAL_SHOWN', 'CERTIFIED_COPY_EXAMINED', 'COURT_CONFIRMATION'];
/** B12: the authority the examined evidence establishes (C. civ. art. 371-1 ss, 390 ss, 376 ss — references to verify, ADR §3) */
export const AUTHORITY_KINDS = Object.freeze(['AUTORITE_PARENTALE', 'TUTELLE_MINEUR', 'DELEGATION_AUTORITE_PARENTALE']);
/** B12: exercise of the authority as the evidence states it: in common by both parents, or by this holder alone */
export const EXERCISES = Object.freeze(['JOINT', 'SOLE']);
/** B12: the KIND of evidence examined (never its content) and the authority kinds each may establish */
export const EVIDENCE_KINDS = Object.freeze({
  ACTE_NAISSANCE: ['AUTORITE_PARENTALE'], LIVRET_FAMILLE: ['AUTORITE_PARENTALE'], JUGEMENT_JAF: ['AUTORITE_PARENTALE'],
  DECISION_TUTELLE: ['TUTELLE_MINEUR'], JUGEMENT_DELEGATION: ['DELEGATION_AUTORITE_PARENTALE'],
});
export const END_REASONS = Object.freeze(['MAJORITY', 'EMANCIPATION', 'AUTHORITY_WITHDRAWN', 'DECISION_CHANGED', 'DECEASED', 'CONTEST_UPHELD', 'OTHER']);
/** B12: what a verified, non-held guardian may see or do — by purpose; the DPO policy chooses among these, nothing else is ever granted */
export const GUARDIAN_PURPOSES = Object.freeze(['ACCOUNT_STATUS', 'RDV_READ', 'CONSENT_CO_SIGN']);
/** B12: never reachable through a guardian link, whatever a policy says — each needs its own gate (health / HDS, vault, secrecy of correspondence, security) */
export const NEVER_PURPOSES = Object.freeze(['HEALTH', 'VAULT', 'MESSAGES', 'PARCOURS_SENSITIVE', 'SECURITY', 'EXPORT', 'DELETION', 'DELEGATIONS', 'DOCUMENTS']);
export const GUARDIAN_ACCESS_CAPABILITY = 'citizen.guardian_access';
/** B12: the civil majority (C. civ. art. 414, read 01/12/2026) and the age of digital consent in France (loi 78-17 art. 45, read 01/12/2026; RGPD art. 8.1) */
export const MAJORITY_AGE = 18;
export const DIGITAL_CONSENT_AGE_FR = 15;
/**
 * B12: the official sources read for the age thresholds (« vérifié » = the page was opened on Légifrance / CNIL on the date given). Anything not here is
 * « non vérifié » and is listed in the ADR as a legal point to validate.
 */
export const MINOR_LEGAL_REFERENCES = Object.freeze([
  Object.freeze({ id: 'LIL-45', text: 'Loi n° 78-17 du 6 janvier 1978, art. 45', url: 'https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000037823135', inForceSince: '2019-06-01', readOn: '2026-12-01',
    rule: 'à compter de 15 ans, un mineur peut consentir seul à un traitement fondé sur le consentement pour l’offre directe de services de la société de l’information ; en dessous, consentement conjoint du mineur et du ou des titulaires de l’autorité parentale' }),
  Object.freeze({ id: 'CNIL-REC4', text: 'CNIL, recommandation 4 (mineurs en ligne)', url: 'https://cnil.fr/fr/recommandation-4-rechercher-le-consentement-dun-parent-pour-les-mineurs-de-moins-de-15-ans', inForceSince: '2021-06-09', readOn: '2026-12-01',
    rule: 'l’accord d’un seul parent suffit en principe (acte usuel), l’autre peut s’y opposer ; vise le consentement non contractuel' }),
  Object.freeze({ id: 'CC-414', text: 'Code civil, art. 414', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006427400', inForceSince: '2009-01-01', readOn: '2026-12-01', rule: 'majorité à 18 ans accomplis' }),
  Object.freeze({ id: 'CC-372-2', text: 'Code civil, art. 372-2', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006426534', inForceSince: '2002-03-05', readOn: '2026-12-01',
    rule: 'à l’égard des tiers de bonne foi, chaque parent est réputé agir avec l’accord de l’autre pour un acte usuel' }),
]);
export const MAX_ACTIVE_GUARDIANS = 2;
export const NEUTRAL_DECLARE = 'Si cette adresse correspond au compte d’un adulte, cette personne verra votre demande dans son espace.';
/**
 * G14-R3 (release-3 package, 24/11/2026): a link is declared FROM a minor's account. While minors' own accounts are closed (capability
 * citizen.minor_accounts, never openable: R42-A07 age policy), no new link may be created, even by an account whose profile says « moins-de-18 »
 * (such an account can only exist by a later change of an adult-declared account, or from before R42): opening citizen.guardians then serves the
 * guardian side of links that already exist (confirm, strong-check request, revocation) and the verifier's list — nothing that collects a minor's data.
 * The LAB (capability enforcement off) keeps the full flow for its tests.
 */
export const MINOR_ACCOUNTS_CLOSED = Object.freeze({ ok: false, status: 409, code: 'MINOR_ACCOUNTS_CLOSED',
  message: 'Les comptes de personnes mineures ne sont pas ouverts sur ce service : aucun nouveau lien avec un représentant légal ne peut être créé. Un lien existant peut être retiré à tout moment.' });

const bad = (code, message, status = 400) => ({ ok: false, status, code, message });
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

/** the guardian part of the age policy; empty unless the DPO configured it @param {Record<string, string | undefined>} [env] */
export function loadGuardianPolicy(env = process.env) {
  try {
    const p = JSON.parse(env.ADA_AGE_POLICY_JSON || 'null');
    const g = p && p.status === 'CONFIGURED' ? p.guardianVerification : null;
    if (g && Array.isArray(g.strongMethods)) {
      return Object.freeze({ configured: true, strongMethods: g.strongMethods.filter((m) => STRONG_METHODS.includes(m)), scopes: Array.isArray(g.scopes) ? g.scopes.map(String) : [] });
    }
  } catch { /* the safe default below */ }
  return Object.freeze({ configured: false, strongMethods: [], scopes: [] });
}

/**
 * The state machine, without storage. @param {string} state @param {'CONFIRM'|'REQUIRE_STRONG'|'STRONG_PASSED'|'REVOKE'} event
 * @param {{ method?: string, policy?: ReturnType<typeof loadGuardianPolicy> }} [opts] @returns {{ ok: true, next: string } | { ok: false, code: string }}
 */
export function transition(state, event, opts = {}) {
  const policy = opts.policy ?? loadGuardianPolicy();
  if (state === 'REVOKED') return { ok: false, code: 'ALREADY_REVOKED' };
  if (TERMINAL_STATES.includes(state)) return { ok: false, code: 'LINK_ENDED' };
  if (event === 'REVOKE') return { ok: true, next: 'REVOKED' };
  if (state === 'CONTESTED') return { ok: false, code: 'INVALID_STATE' };   // only the administrator moves a contested link (reinstate, refuse, end)
  if (event === 'CONFIRM') return state === 'DECLARED' ? { ok: true, next: 'EMAIL_VERIFIED' } : { ok: false, code: 'INVALID_STATE' };
  if (event === 'REQUIRE_STRONG') {
    if (state !== 'EMAIL_VERIFIED') return { ok: false, code: 'INVALID_STATE' };
    return policy.strongMethods.length ? { ok: true, next: 'STRONGER_VERIFICATION_REQUIRED' } : { ok: false, code: 'POLICY_PENDING' };
  }
  if (event === 'STRONG_PASSED') {
    if (state !== 'STRONGER_VERIFICATION_REQUIRED') return { ok: false, code: 'INVALID_STATE' };
    if (!policy.strongMethods.length) return { ok: false, code: 'POLICY_PENDING' };
    return policy.strongMethods.includes(opts.method) ? { ok: true, next: 'VERIFIED_STRONG' } : { ok: false, code: 'METHOD_NOT_ALLOWED' };
  }
  return { ok: false, code: 'UNKNOWN_EVENT' };
}

const POLICY_PENDING_MESSAGE = 'La façon de vérifier un représentant légal n’est pas encore fixée : le lien reste enregistré, sans effet sur le compte.';
const refusal = (code) => ({
  ALREADY_REVOKED: bad('ALREADY_REVOKED', 'Ce lien a déjà été retiré.', 409),
  INVALID_STATE: bad('INVALID_STATE', 'Cette étape n’est pas possible pour ce lien.', 409),
  POLICY_PENDING: bad('POLICY_PENDING', POLICY_PENDING_MESSAGE, 409),
  METHOD_NOT_ALLOWED: bad('METHOD_NOT_ALLOWED', 'Cette méthode de vérification n’est pas prévue par la politique en vigueur.', 409),
  LINK_ENDED: bad('LINK_ENDED', 'Ce lien a pris fin : une nouvelle déclaration est nécessaire.', 409),
  CHANGED: bad('INVALID_STATE', 'Ce lien a changé entre-temps : rien n’a été enregistré.', 409),
}[code] || bad(code, 'Action impossible.', 409));

/* ───────────────────────────────────────────────────────────── B12: pure rules (no storage) */

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (v) => DATE.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const addDays = (d, n) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);
const addYears = (d, y) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCFullYear(x.getUTCFullYear() + y); return x.toISOString().slice(0, 10); };
/** the calendar date in Strasbourg (a link ends at the start of a day, French civil calendar) @param {number} [now] */
export const parisToday = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
/** the short reference a guardian gives the administrator who examines the evidence outside the platform (no name, no e-mail) */
export const referenceOf = (id) => String(id || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase();
const clean = (v, max) => [...String(v ?? '').normalize('NFC')].map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? ' ' : c)).join('').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * The B12 lifecycle of one link on a given Paris day (pure). A verification without the B12 facts (recorded before migration 0069) has no effect: EXPIRED,
 * a new review is needed (fail-closed). The majority date wins over everything that is still live.
 * @param {{ status: string, verifiedAt?: unknown, validUntil?: string | null, majorityOn?: string | null, endReason?: string | null }} r @param {string} today YYYY-MM-DD
 */
export function lifecycleOf(r, today) {
  const st = r.status;
  if (st === 'REVOKED') return 'REVOKED';
  if (st === 'REFUSED') return 'REFUSED';
  if (st === 'ENDED') return r.endReason === 'MAJORITY' ? 'ENDED_MAJORITY' : 'ENDED';
  if (r.majorityOn && today >= r.majorityOn) return 'ENDED_MAJORITY';
  if (st === 'EXPIRED') return 'EXPIRED';
  if (st === 'CONTESTED') return 'CONTESTED';
  if (st === 'VERIFIED_STRONG') return !r.verifiedAt || !r.validUntil || today > r.validUntil ? 'EXPIRED' : 'VERIFIED';
  if (st === 'STRONGER_VERIFICATION_REQUIRED') return 'UNDER_REVIEW';
  return 'DECLARED';
}
const LIVE_LIFECYCLE = ['DECLARED', 'UNDER_REVIEW', 'VERIFIED', 'CONTESTED'];

/**
 * Conflicts between the links of ONE minor, held for an administrator, never resolved by the platform (pure):
 *   CONTESTED                  a contested link (the minor, or information received outside the platform)
 *   AUTHORITY_CONFLICT         a verified SOLE authority next to another live link, or two verified links of different authority kinds
 *   SEPARATED_PARENTS_PENDING  two holders, at least one not verified yet: each is verified separately (informative; an unverified link has no effect anyway)
 * @param {Array<any>} links @param {string} today @returns {{ code: string, refs: string[], humanStep: string }[]}
 */
export function minorHolds(links, today) {
  const live = links.map((l) => ({ l, lc: lifecycleOf(l, today) })).filter((x) => LIVE_LIFECYCLE.includes(x.lc));
  const holds = [];
  for (const x of live) if (x.lc === 'CONTESTED') holds.push({ code: 'CONTESTED', refs: [x.l.id], humanStep: 'ADMIN_REVIEW' });
  const verified = live.filter((x) => x.lc === 'VERIFIED');
  for (const x of verified) {
    const others = live.filter((y) => y.l.id !== x.l.id);
    if (x.l.exercise === 'SOLE' && others.length) holds.push({ code: 'AUTHORITY_CONFLICT', refs: [x.l.id, ...others.map((y) => y.l.id)], humanStep: 'ADMIN_REVIEW' });
  }
  for (let i = 0; i < verified.length; i += 1) {
    for (let j = i + 1; j < verified.length; j += 1) {
      if (verified[i].l.authorityKind !== verified[j].l.authorityKind) holds.push({ code: 'AUTHORITY_CONFLICT', refs: [verified[i].l.id, verified[j].l.id], humanStep: 'ADMIN_REVIEW' });
    }
  }
  const pending = live.filter((x) => x.lc === 'DECLARED' || x.lc === 'UNDER_REVIEW');
  if (live.length > 1 && pending.length) holds.push({ code: 'SEPARATED_PARENTS_PENDING', refs: pending.map((x) => x.l.id), humanStep: 'EACH_HOLDER_VERIFIED_SEPARATELY' });
  return holds;
}
const heldIn = (holds, id) => holds.some((h) => h.refs.includes(id));

/** is this link effective today: verified, unexpired, before the majority date, not contested and not held @param {any} link @param {any[]} links all links of the same minor */
export function isEffective(link, links, today) {
  return lifecycleOf(link, today) === 'VERIFIED' && !heldIn(minorHolds(links, today), link.id);
}

/** the purposes a policy may grant a verified guardian: the closed vocabulary only, never a NEVER_PURPOSES entry @param {unknown} scopes */
export const allowedPurposes = (scopes) => (Array.isArray(scopes) ? scopes : []).map(String).filter((x, i, a) => GUARDIAN_PURPOSES.includes(x) && !NEVER_PURPOSES.includes(x) && a.indexOf(x) === i);

/**
 * Who must consent (loi 78-17 art. 45, read 01/12/2026), as INFORMATION for the DPO's policy — never applied to a real account while minors' accounts are
 * closed. The platform collects no age (only the band « moins-de-18 »), so the 15-year threshold cannot be applied: UNKNOWN_AGE. Art. 45 concerns processing
 * based on consent for the direct offer of information society services; any other legal basis is the DPO's decision (POLICY_PENDING).
 * @param {{ age?: number | null, basis: string }} q
 */
export function consentRequirement(q) {
  if (q?.basis !== 'CONSENT') return { rule: 'POLICY_PENDING', refs: ['LIL-45'] };
  if (typeof q.age !== 'number' || !Number.isInteger(q.age) || q.age < 0) return { rule: 'UNKNOWN_AGE', refs: ['LIL-45'] };
  if (q.age >= MAJORITY_AGE) return { rule: 'ADULT', refs: ['CC-414'] };
  return q.age >= DIGITAL_CONSENT_AGE_FR ? { rule: 'MINOR_ALONE', refs: ['LIL-45'] } : { rule: 'MINOR_AND_HOLDER_JOINTLY', refs: ['LIL-45', 'CNIL-REC4'] };
}

/**
 * The outcome of a JOINT consent (minor + holder(s)) — pure. One holder's agreement is enough in principle (CNIL recommendation 4: acte usuel, C. civ. art.
 * 372-2), but an objection of any holder, or the minor's refusal, stops it; an objection is held for a human step, never overridden by the platform.
 * @param {{ minor: boolean | null, holders: Array<boolean | null> }} d
 */
export function jointConsentOutcome(d) {
  if (d?.minor === false) return 'REFUSED_BY_MINOR';
  if ((d?.holders || []).some((h) => h === false)) return 'OBJECTED_BY_HOLDER';
  if (d?.minor === true && (d.holders || []).some((h) => h === true)) return 'GIVEN';
  return 'PENDING';
}

/**
 * The facts an administrator records after examining the evidence outside the platform (pure validation).
 * @param {any} input @param {string} today @param {ReturnType<typeof loadGuardianPolicy>} policy
 */
export function verificationFacts(input, today, policy) {
  const b = input && typeof input === 'object' ? input : {};
  const note = clean(b.note ?? b.reason, 500);
  if (note.length < 10 || /[<>]/.test(String(b.note ?? b.reason ?? ''))) return bad('reason_required', 'Indiquez comment la vérification a été faite (10 à 500 caractères, texte simple).');
  if (!policy.strongMethods.length) return bad('POLICY_PENDING', POLICY_PENDING_MESSAGE, 409);
  if (!AUTHORITY_KINDS.includes(b.authorityKind)) return bad('INVALID_AUTHORITY', 'Indiquez l’autorité établie par la pièce examinée.');
  if (!EXERCISES.includes(b.exercise)) return bad('INVALID_EXERCISE', 'Indiquez si l’autorité est exercée en commun ou par cette personne seule.');
  if (b.authorityKind === 'TUTELLE_MINEUR' && b.exercise !== 'SOLE') return bad('INVALID_EXERCISE', 'Une tutelle est enregistrée comme exercée par la personne désignée seule.');
  if (!Object.prototype.hasOwnProperty.call(EVIDENCE_KINDS, b.evidenceKind) || !EVIDENCE_KINDS[b.evidenceKind].includes(b.authorityKind)) {
    return bad('INVALID_EVIDENCE', 'Ce type de pièce ne correspond pas à l’autorité indiquée.');
  }
  if (!STRONG_METHODS.includes(b.method) || !policy.strongMethods.includes(b.method)) return bad('METHOD_NOT_ALLOWED', 'Cette méthode de vérification n’est pas prévue par la politique en vigueur.', 409);
  if (!validDate(b.majorityOn) || b.majorityOn <= today || b.majorityOn > addYears(today, MAJORITY_AGE)) {
    return bad('INVALID_MAJORITY_DATE', 'La date des 18 ans lue sur la pièce doit être postérieure à aujourd’hui et d’au plus 18 ans.');
  }
  const eve = addDays(b.majorityOn, -1);
  const validUntil = b.validUntil == null || b.validUntil === '' ? eve : b.validUntil;
  if (!validDate(validUntil) || validUntil < today || validUntil > eve) return bad('INVALID_END_DATE', 'La date de fin doit être comprise entre aujourd’hui et la veille des 18 ans.');
  return { ok: true, facts: { authorityKind: b.authorityKind, exercise: b.exercise, evidenceKind: b.evidenceKind, verificationMethod: b.method, validUntil, majorityOn: b.majorityOn }, note };
}

/* ───────────────────────────────────────────────────────────── C05 flows (with a store) */

/** settle the computed ends of the given links (majority, expiry) into the store, once; returns the links as they are now @param {any[]} rows */
async function settle(rows, store, today) {
  const out = [];
  for (const r of rows) {
    const lc = lifecycleOf(r, today);
    if (lc === 'ENDED_MAJORITY' && r.status !== 'ENDED' && store.factsInstalled && (await store.factsInstalled())) {
      const n = await store.updateRelationship(r.id, { status: 'ENDED', endReason: 'MAJORITY', endedAt: new Date(), scopes: [] }, [r.status]);
      if (n) { await store.audit(r.minorId, 'GUARDIAN_LINK_ENDED:MAJORITY', false); await store.log?.(r.minorId, 'system', 'GUARDIAN_LINK_ENDED_MAJORITY', { linkId: r.id }); }
      out.push({ ...r, status: 'ENDED', endReason: 'MAJORITY', scopes: [] });
    } else if (lc === 'EXPIRED' && r.status !== 'EXPIRED') {
      const n = await store.updateRelationship(r.id, { status: 'EXPIRED', scopes: [] }, [r.status]);
      if (n) await store.audit(r.minorId, 'GUARDIAN_LINK_EXPIRED', false);
      out.push({ ...r, status: 'EXPIRED', scopes: [] });
    } else out.push(r);
  }
  return out;
}

/** the view of a link for one of its two people (never the other person's e-mail) */
const view = (r, me, names = {}, today = parisToday(), holds = []) => {
  const lifecycle = lifecycleOf(r, today);
  const held = heldIn(holds, r.id);
  return { id: r.id, reference: referenceOf(r.id), role: r.minorId === me ? 'minor' : 'guardian', status: r.status, lifecycle,
    scopes: lifecycle === 'VERIFIED' && !held ? allowedPurposes(r.scopes) : [], effective: lifecycle === 'VERIFIED' && !held,
    // the hold codes are told to the minor only: a guardian learns that a human review is pending, never that another holder exists
    held, holds: r.minorId === me ? holds.filter((h) => h.refs.includes(r.id)).map((h) => h.code) : [],
    authorityKind: lifecycle === 'VERIFIED' ? r.authorityKind || null : null, exercise: lifecycle === 'VERIFIED' ? r.exercise || null : null,
    validUntil: lifecycle === 'VERIFIED' ? r.validUntil || null : null,
    other: names[r.minorId === me ? r.guardianId : r.minorId] || null, createdAt: r.createdAt };
};

/** A minor declares a guardian by e-mail. Same answer whatever the address is (no account enumeration). @param {string} minorId @param {{ guardianEmail?: string }} input @param {ReturnType<typeof drizzleGuardianStore>} store */
export async function declareGuardian(minorId, input, store) {
  const email = String(input?.guardianEmail || '').trim().toLowerCase();
  if (!EMAIL.test(email)) return bad('INVALID_EMAIL', 'Adresse e-mail invalide.');
  if ((await store.ageBandOf(minorId)) !== 'moins-de-18') return bad('NOT_A_MINOR', 'Cette démarche concerne les comptes de personnes mineures.', 409);
  const active = (await store.relationshipsOf(minorId)).filter((r) => r.minorId === minorId && !TERMINAL_STATES.includes(r.status));
  if (active.length >= MAX_ACTIVE_GUARDIANS) return bad('TOO_MANY_GUARDIANS', `Un compte peut être lié à ${MAX_ACTIVE_GUARDIANS} représentants légaux au plus.`, 409);
  const guardian = await store.findUserByEmail(email);
  const eligible = guardian && guardian.id !== minorId && (await store.ageBandOf(guardian.id)) && (await store.ageBandOf(guardian.id)) !== 'moins-de-18'
    && !active.some((r) => r.guardianId === guardian.id);
  if (eligible) {
    await store.insertRelationship({ minorId, guardianId: guardian.id, status: 'DECLARED', scopes: [] });
    await store.audit(minorId, 'GUARDIAN_LINK_DECLARED', true);
  }
  return { ok: true, status: 202, message: NEUTRAL_DECLARE };
}

/** both sides' links (ended ones are not listed; computed ends are settled first) @param {string} userId */
export async function listGuardianships(userId, store, now = Date.now()) {
  const today = parisToday(now);
  const rows = (await settle(await store.relationshipsOf(userId), store, today)).filter((r) => !['REVOKED', 'REFUSED', 'ENDED', 'EXPIRED'].includes(r.status) || lifecycleOf(r, today) === 'ENDED_MAJORITY');
  // the holds of a link are computed over ALL the minor's links; a guardian learns only the codes on their own link, never the other holder
  const holdsByMinor = {};
  for (const minorId of [...new Set(rows.map((r) => r.minorId))]) holdsByMinor[minorId] = minorHolds(await store.relationshipsOf(minorId), today);
  const names = await store.displayNames([...new Set(rows.flatMap((r) => [r.minorId, r.guardianId]))].filter((id) => id !== userId));
  const policy = store.policy();
  return { ok: true, status: 200, guardianships: rows.filter((r) => !TERMINAL_STATES.includes(r.status)).map((r) => view(r, userId, names, today, holdsByMinor[r.minorId])),
    ended: rows.filter((r) => r.status === 'ENDED').map((r) => ({ id: r.id, role: r.minorId === userId ? 'minor' : 'guardian', lifecycle: 'ENDED_MAJORITY' })),
    policy: { strongVerification: policy.strongMethods.length ? 'CONFIGURED' : 'POLICY_PENDING' } };
}

async function step(userId, id, event, who, store, opts = {}) {
  const r = await store.relationship(String(id || ''));
  const mine = r && (who === 'guardian' ? r.guardianId === userId : who === 'either' ? (r.guardianId === userId || r.minorId === userId) : false);
  if (!mine) return bad('NOT_FOUND', 'Lien introuvable.', 404);
  const t = transition(r.status, event, { policy: store.policy(), method: opts.method });
  if (!t.ok) return refusal(t.code);
  const n = await store.updateRelationship(r.id, { status: t.next, ...(t.next === 'VERIFIED_STRONG' ? { scopes: allowedPurposes(store.policy().scopes) } : {}), ...(t.next === 'REVOKED' ? { scopes: [] } : {}) }, [r.status]);
  if (n === 0) return refusal('CHANGED');
  await store.audit(r.minorId, `GUARDIAN_LINK_${t.next}`, t.next !== 'REVOKED');
  return { ok: true, status: 200, guardianship: { id: r.id, status: t.next } };
}

/** the guardian accepts the request; their own e-mail must be verified (an e-mail is never a proof of guardianship) */
export async function confirmAsGuardian(guardianId, id, store) {
  if (!(await store.emailVerified(guardianId))) return bad('EMAIL_NOT_VERIFIED', 'Vérifiez d’abord votre adresse e-mail.', 409);
  return step(guardianId, id, 'CONFIRM', 'guardian', store);
}
/** the guardian asks for the review of their evidence; refused while the policy names no method */
export const requestStrongVerification = (guardianId, id, store) => step(guardianId, id, 'REQUIRE_STRONG', 'guardian', store);
/** either person withdraws the link at any time; the gate closes at once */
export const revokeGuardianship = (userId, id, store) => step(userId, id, 'REVOKE', 'either', store);

/**
 * B12: the MINOR contests a link (« ce n'est pas / plus mon représentant légal ») — every effect stops at once and an administrator reviews it (reinstated,
 * refused or ended). Unlike a revocation, the link stays for that review. Only the minor of that link; anyone else gets 404.
 */
export async function contestAsMinor(minorId, id, store) {
  const r = await store.relationship(String(id || ''));
  if (!r || r.minorId !== minorId) return bad('NOT_FOUND', 'Lien introuvable.', 404);
  if (TERMINAL_STATES.includes(r.status)) return refusal(r.status === 'REVOKED' ? 'ALREADY_REVOKED' : 'LINK_ENDED');
  if (r.status === 'CONTESTED') return { ok: true, status: 200, guardianship: { id: r.id, status: 'CONTESTED' } };
  if (!(await guardianFactsReady(store))) return VERIFICATION_NOT_INSTALLED;
  const n = await store.updateRelationship(r.id, { status: 'CONTESTED', contestedAt: new Date(), scopes: [] }, [r.status]);
  if (n === 0) return refusal('CHANGED');
  await store.audit(r.minorId, 'GUARDIAN_LINK_CONTESTED', false);
  await store.log?.(r.minorId, minorId, 'GUARDIAN_LINK_CONTESTED_BY_MINOR', { linkId: r.id });
  return { ok: true, status: 200, guardianship: { id: r.id, status: 'CONTESTED' } };
}

const VERIFICATION_NOT_INSTALLED = Object.freeze(bad('VERIFICATION_NOT_INSTALLED', 'La vérification des représentants légaux n’est pas encore disponible sur ce service : rien n’a été enregistré.', 503));
const guardianFactsReady = async (store) => (store.factsInstalled ? Boolean(await store.factsInstalled()) : false);

/**
 * The older C05 entry point (a verifier records a method only) is retired by B12: a link is verified only with the facts of the examined evidence
 * (adminVerify). Kept so that a caller gets an explicit refusal instead of a silent verification without a majority date or an end.
 * @param {{ verifierId: string, isVerifier: boolean }} actor @param {string} id @param {any} input
 */
export async function recordStrongVerification(actor, id, input, store, now = Date.now()) {
  if (!actor?.isVerifier) return bad('FORBIDDEN', 'Action réservée aux personnes habilitées.', 403);
  return adminVerify(String(actor.verifierId || ''), { ...(input || {}), id }, store, now);
}

/* ───────────────────────────────────────────────────────────── B12: the administrator (named session with MFA, checked by the caller) */

/**
 * The review queue: links under review, contested links and verified links held by a conflict — an id, a reference, a date, the lifecycle, the hold codes
 * and how many other live links the same minor has. Never a name, an e-mail or an account id (the evidence is examined outside the platform).
 */
export async function adminQueue(store, now = Date.now()) {
  const today = parisToday(now);
  const policy = store.policy();
  const rows = await store.reviewRows();
  const byMinor = {};
  for (const r of rows) (byMinor[r.minorId] ||= []).push(r);
  const items = [];
  for (const links of Object.values(byMinor)) {
    const holds = minorHolds(links, today);
    const live = links.filter((l) => LIVE_LIFECYCLE.includes(lifecycleOf(l, today)));
    for (const l of live) {
      const lc = lifecycleOf(l, today);
      const codes = holds.filter((h) => h.refs.includes(l.id)).map((h) => h.code);
      if (lc === 'UNDER_REVIEW' || lc === 'CONTESTED' || (lc === 'VERIFIED' && codes.length)) {
        items.push({ id: l.id, reference: referenceOf(l.id), createdAt: l.createdAt, lifecycle: lc, holds: codes, otherLiveLinks: live.length - 1,
          ...(lc === 'VERIFIED' || l.verifiedAt ? { authorityKind: l.authorityKind || null, exercise: l.exercise || null, validUntil: l.validUntil || null } : {}) });
      }
    }
  }
  items.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return { ok: true, status: 200, installed: await guardianFactsReady(store),
    pending: items.filter((x) => x.lifecycle === 'UNDER_REVIEW'), contested: items.filter((x) => x.lifecycle === 'CONTESTED'), held: items.filter((x) => x.lifecycle === 'VERIFIED'),
    policy: { strongVerification: policy.strongMethods.length ? 'CONFIGURED' : 'POLICY_PENDING', methods: policy.strongMethods, purposes: allowedPurposes(policy.scopes) },
    vocabulary: { authorityKinds: AUTHORITY_KINDS, exercises: EXERCISES, evidenceKinds: Object.keys(EVIDENCE_KINDS), endReasons: END_REASONS.filter((x) => x !== 'MAJORITY') } };
}

async function adminLoad(id, store) {
  if (!(await guardianFactsReady(store))) return { refusal: VERIFICATION_NOT_INSTALLED };
  const r = await store.relationship(String(id || ''));
  return r ? { r } : { refusal: bad('NOT_FOUND', 'Lien introuvable.', 404) };
}
const adminNote = (b) => {
  const raw = String(b?.note ?? b?.reason ?? '');
  const note = clean(raw, 500);
  return note.length >= 10 && !/[<>]/.test(raw) ? note : null;
};
const NOTE_REQUIRED = Object.freeze(bad('reason_required', 'Indiquez ce qui a été examiné ou reçu (10 à 500 caractères, texte simple).'));

/** UNDER_REVIEW → VERIFIED with the facts of the examined evidence (the note goes to the audit trail only; the majority date never does) */
export async function adminVerify(adminId, body, store, now = Date.now()) {
  const today = parisToday(now);
  const { r, refusal: no } = await adminLoad(body?.id, store); if (no) return no;
  if (TERMINAL_STATES.includes(r.status)) return refusal(r.status === 'REVOKED' ? 'ALREADY_REVOKED' : 'LINK_ENDED');
  if (r.status !== 'STRONGER_VERIFICATION_REQUIRED') return refusal('INVALID_STATE');
  const v = verificationFacts(body, today, store.policy()); if (!v.ok) return v;
  const scopes = allowedPurposes(store.policy().scopes);
  const n = await store.updateRelationship(r.id, { status: 'VERIFIED_STRONG', scopes, ...v.facts, verifiedAt: new Date(), contestedAt: null }, ['STRONGER_VERIFICATION_REQUIRED']);
  if (n === 0) return refusal('CHANGED');
  await store.audit(r.minorId, `GUARDIAN_LINK_VERIFIED_STRONG:${v.facts.verificationMethod}`, true);
  await store.log?.(r.minorId, adminId, 'guardian.verification_recorded', { linkId: r.id, authorityKind: v.facts.authorityKind, exercise: v.facts.exercise, evidenceKind: v.facts.evidenceKind,
    method: v.facts.verificationMethod, validUntil: v.facts.validUntil, purposes: scopes, note: v.note });
  return { ok: true, status: 200, guardianship: { id: r.id, status: 'VERIFIED_STRONG', lifecycle: 'VERIFIED', validUntil: v.facts.validUntil } };
}

/** → REFUSED (the evidence does not establish the authority): no effect; a new declaration is needed */
export async function adminRefuse(adminId, body, store) {
  const { r, refusal: no } = await adminLoad(body?.id, store); if (no) return no;
  const note = adminNote(body); if (!note) return NOTE_REQUIRED;
  if (!['DECLARED', 'EMAIL_VERIFIED', 'STRONGER_VERIFICATION_REQUIRED', 'CONTESTED'].includes(r.status)) return refusal(r.status === 'REVOKED' ? 'ALREADY_REVOKED' : TERMINAL_STATES.includes(r.status) ? 'LINK_ENDED' : 'INVALID_STATE');
  const n = await store.updateRelationship(r.id, { status: 'REFUSED', scopes: [] }, [r.status]);
  if (n === 0) return refusal('CHANGED');
  await store.audit(r.minorId, 'GUARDIAN_LINK_REFUSED', false);
  await store.log?.(r.minorId, adminId, 'guardian.verification_refused', { linkId: r.id, note });
  return { ok: true, status: 200, guardianship: { id: r.id, status: 'REFUSED' } };
}

/** → CONTESTED on information received outside the platform (e.g. the other holder): every effect stops at once until the review */
export async function adminContest(adminId, body, store) {
  const { r, refusal: no } = await adminLoad(body?.id, store); if (no) return no;
  const note = adminNote(body); if (!note) return NOTE_REQUIRED;
  if (!['STRONGER_VERIFICATION_REQUIRED', 'VERIFIED_STRONG'].includes(r.status)) return refusal(r.status === 'REVOKED' ? 'ALREADY_REVOKED' : TERMINAL_STATES.includes(r.status) ? 'LINK_ENDED' : 'INVALID_STATE');
  const n = await store.updateRelationship(r.id, { status: 'CONTESTED', contestedAt: new Date(), scopes: [] }, [r.status]);
  if (n === 0) return refusal('CHANGED');
  await store.audit(r.minorId, 'GUARDIAN_LINK_CONTESTED', false);
  await store.log?.(r.minorId, adminId, 'guardian.link_contested', { linkId: r.id, note });
  return { ok: true, status: 200, guardianship: { id: r.id, status: 'CONTESTED' } };
}

/** CONTESTED reviewed and kept: back to VERIFIED if it had been verified and is still within its dates, otherwise back to the review queue */
export async function adminReinstate(adminId, body, store, now = Date.now()) {
  const today = parisToday(now);
  const { r, refusal: no } = await adminLoad(body?.id, store); if (no) return no;
  const note = adminNote(body); if (!note) return NOTE_REQUIRED;
  if (r.status !== 'CONTESTED') return refusal(r.status === 'REVOKED' ? 'ALREADY_REVOKED' : TERMINAL_STATES.includes(r.status) ? 'LINK_ENDED' : 'INVALID_STATE');
  const back = r.verifiedAt && r.validUntil && today <= r.validUntil && !(r.majorityOn && today >= r.majorityOn);
  const next = back ? 'VERIFIED_STRONG' : 'STRONGER_VERIFICATION_REQUIRED';
  const n = await store.updateRelationship(r.id, { status: next, contestedAt: null, scopes: back ? allowedPurposes(store.policy().scopes) : [] }, ['CONTESTED']);
  if (n === 0) return refusal('CHANGED');
  await store.audit(r.minorId, `GUARDIAN_LINK_REINSTATED:${next}`, back);
  await store.log?.(r.minorId, adminId, 'guardian.link_reinstated', { linkId: r.id, next, note });
  return { ok: true, status: 200, guardianship: { id: r.id, status: next } };
}

/** → ENDED with a reason (emancipation, authority withdrawn, decision changed, deceased, contest upheld, other); the majority ends a link by itself */
export async function adminEnd(adminId, body, store) {
  const { r, refusal: no } = await adminLoad(body?.id, store); if (no) return no;
  const note = adminNote(body); if (!note) return NOTE_REQUIRED;
  if (!END_REASONS.includes(body?.reason) || body.reason === 'MAJORITY') return bad('INVALID_REASON', 'Motif de fin invalide.');
  if (TERMINAL_STATES.includes(r.status)) return refusal(r.status === 'REVOKED' ? 'ALREADY_REVOKED' : 'LINK_ENDED');
  const n = await store.updateRelationship(r.id, { status: 'ENDED', endReason: body.reason, endedAt: new Date(), scopes: [] }, [r.status]);
  if (n === 0) return refusal('CHANGED');
  await store.audit(r.minorId, `GUARDIAN_LINK_ENDED:${body.reason}`, false);
  await store.log?.(r.minorId, adminId, 'guardian.link_ended', { linkId: r.id, reason: body.reason, note });
  return { ok: true, status: 200, guardianship: { id: r.id, status: 'ENDED' } };
}

/* ───────────────────────────────────────────────────────────── B12: what a verified guardian may see (capability citizen.guardian_access) */

/**
 * The read-only view of ONE effective link for ITS guardian, limited to the link's purposes. ACCOUNT_STATUS: the link's state and its end; RDV_READ: the
 * minor's appointments (date, state, structure name — never a note, a reason, a message or a document). Nothing of NEVER_PURPOSES exists here. Another
 * person's link, a held, contested, expired or ended link → 404 / 409 without content. Every view is traced for the minor (AuditLog GUARDIAN_VIEWED).
 * @param {string} guardianId @param {string} id
 */
export async function guardianView(guardianId, id, store, now = Date.now()) {
  const today = parisToday(now);
  const r0 = await store.relationship(String(id || ''));
  if (!r0 || r0.guardianId !== guardianId) return bad('NOT_FOUND', 'Lien introuvable.', 404);
  const [r] = await settle([r0], store, today);
  const links = await store.relationshipsOf(r.minorId);
  if (!isEffective(r, links.map((l) => (l.id === r.id ? r : l)), today)) {
    return bad('LINK_NOT_EFFECTIVE', 'Ce lien n’est pas vérifié, a pris fin ou attend une vérification humaine : aucune information n’est affichée.', 409);
  }
  const purposes = allowedPurposes(r.scopes);
  const out = { id: r.id, purposes, accountStatus: null, appointments: null };
  if (purposes.includes('ACCOUNT_STATUS')) out.accountStatus = { lifecycle: 'VERIFIED', validUntil: r.validUntil, minorAccountsOpen: capabilityOpen('citizen.minor_accounts') };
  if (purposes.includes('RDV_READ')) out.appointments = await store.appointmentsOf(r.minorId);
  await store.log?.(r.minorId, guardianId, 'GUARDIAN_VIEWED', { linkId: r.id, purposes });
  return { ok: true, status: 200, view: out };
}

/** does this minor have an effective guardian today (the age gate: citizen-account.js ageGate) @param {any[]} links all links of the minor */
export const hasEffectiveGuardian = (links, now = Date.now()) => { const today = parisToday(now); return links.some((l) => isEffective(l, links, today)); };

/* ───────────────────────────────────────────────────────────── the production store (drizzle; B12 facts by raw SQL behind a presence check) */

const presence = new WeakMap();
/** does this database have the B12 columns (migration 0069) — read at most once a minute per client; a failed read is not remembered */
export async function guardianFactsInstalled(db) {
  const hit = presence.get(db);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  try {
    const r = await db.execute(sql`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'GuardianRelationship' AND column_name = 'majorityOn') AS ok`);
    const value = Boolean((r.rows || r)[0]?.ok);
    presence.set(db, { at: Date.now(), value });
    return value;
  } catch { return false; }
}
const rowsOf = (r) => r?.rows || r || [];
const FACT_COLUMNS = sql`, "authorityKind", exercise, "evidenceKind", "verificationMethod", "verifiedAt", "validUntil"::text AS "validUntil", "majorityOn"::text AS "majorityOn", "contestedAt", "endedAt", "endReason"`;
const BASE_COLUMNS = sql`id, "minorId", "guardianId", status, scopes, "createdAt", "updatedAt"`;
/** the columns a patch may set, and how */
const PATCHABLE = Object.freeze({ status: 'text', scopes: 'jsonb', authorityKind: 'text', exercise: 'text', evidenceKind: 'text', verificationMethod: 'text', verifiedAt: 'ts', validUntil: 'date',
  majorityOn: 'date', contestedAt: 'ts', endedAt: 'ts', endReason: 'text' });
const BASE_PATCH = ['status', 'scopes'];

/** the production store (drizzle) */
export function drizzleGuardianStore(db, { GuardianRelationship, CitizenUser, CitizenProfile }, appendConsent, env = process.env) {
  const installed = () => guardianFactsInstalled(db);
  const select = async (where) => rowsOf(await db.execute(sql`SELECT ${BASE_COLUMNS}${(await installed()) ? FACT_COLUMNS : sql``} FROM "GuardianRelationship" WHERE ${where}`));
  return {
    policy: () => loadGuardianPolicy(env),
    factsInstalled: installed,
    ageBandOf: async (userId) => (await db.select({ b: CitizenProfile.ageBand }).from(CitizenProfile).where(eq(CitizenProfile.userId, userId)).limit(1))[0]?.b ?? null,
    findUserByEmail: async (email) => (await db.select({ id: CitizenUser.id }).from(CitizenUser).where(eq(CitizenUser.email, email)).limit(1))[0] || null,
    emailVerified: async (userId) => Boolean((await db.select({ v: CitizenUser.emailVerifiedAt }).from(CitizenUser).where(eq(CitizenUser.id, userId)).limit(1))[0]?.v),
    displayNames: async (ids) => {
      const out = {};
      for (const id of ids) out[id] = (await db.select({ n: CitizenProfile.displayName }).from(CitizenProfile).where(eq(CitizenProfile.userId, id)).limit(1))[0]?.n || null;
      return out;
    },
    relationshipsOf: (userId) => select(sql`"minorId" = ${userId} OR "guardianId" = ${userId}`),
    relationship: async (id) => (await select(sql`id = ${id}`))[0] || null,
    /** the links of every minor that has one in the review queue (under review, contested, or verified next to another live link) */
    reviewRows: () => select(sql`"minorId" IN (SELECT "minorId" FROM "GuardianRelationship" WHERE status IN ('STRONGER_VERIFICATION_REQUIRED', 'CONTESTED', 'VERIFIED_STRONG')) LIMIT 1000`),
    insertRelationship: (row) => db.insert(GuardianRelationship).values(row).returning(),
    /** a conditional write: only while the link is still in one of `from` (null: any) — answers the number of rows changed */
    updateRelationship: async (id, patch, from = null) => {
      const keys = Object.keys(patch).filter((k) => Object.prototype.hasOwnProperty.call(PATCHABLE, k));
      if (!(await installed()) && keys.some((k) => !BASE_PATCH.includes(k))) throw Object.assign(new Error('GuardianRelationship B12 columns are not installed (migration 0069)'), { code: 'VERIFICATION_NOT_INSTALLED' });
      const sets = keys.map((k) => {
        const v = patch[k]; const col = sql.raw(`"${k}"`);
        if (PATCHABLE[k] === 'jsonb') return sql`${col} = ${JSON.stringify(v ?? [])}::jsonb`;
        if (PATCHABLE[k] === 'date') return sql`${col} = ${v ?? null}::date`;
        if (PATCHABLE[k] === 'ts') return sql`${col} = ${v ? new Date(v).toISOString() : null}::timestamp`;
        return sql`${col} = ${v ?? null}`;
      });
      sets.push(sql`"updatedAt" = now()`);
      const guard = from ? sql` AND status IN (${sql.join(from.map((x) => sql`${x}`), sql`, `)})` : sql``;
      const r = await db.execute(sql`UPDATE "GuardianRelationship" SET ${sql.join(sets, sql`, `)} WHERE id = ${id}${guard} RETURNING id`);
      return rowsOf(r).length;
    },
    appointmentsOf: async (minorId) => rowsOf(await db.execute(sql`SELECT a."startAt", a.status, s.nom AS "structureName" FROM "ProAppointment" a LEFT JOIN "Structure" s ON s.id = a."structureId"
      WHERE a."citizenUserId" = ${minorId} ORDER BY a."startAt" DESC LIMIT 50`)).map((x) => ({ startAt: x.startAt, status: x.status, structureName: x.structureName || null })),
    audit: (minorId, purpose, decision) => appendConsent({ userId: minorId, purpose, decision, guardianInvolved: true }, db),
    /** the AuditLog row, entity = the minor's account (her history shows it) */
    log: (minorId, actor, action, details) => db.execute(sql`INSERT INTO "AuditLog" (id, action, actor, actor_id, entity, entity_id, details, timestamp)
      VALUES (${crypto.randomUUID()}, ${action}, ${String(actor)}, ${String(actor)}, 'CitizenUser', ${minorId}, ${JSON.stringify(details || {})}::jsonb, now())`),
  };
}
