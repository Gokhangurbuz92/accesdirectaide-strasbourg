// @ts-check
/**
 * R12.1 D1-§11B-01 (CC:OPP-08, GPT:O008/O011/O021) — DUAL POSITIONING: ADA Pro works standalone, AND an organisation that keeps its own tool can integrate
 * instead of switching. The integration-first layer is the versioned adapter contract `ada.partner-referral/1` (./contract.js: stable identifiers, deep
 * link `proUrl`, Idempotency-Key + idempotent retry, signed webhooks both ways with secret rotation, data minimisation) completed here by the parts a
 * partner integration needs to be safe and reversible — pure functions, no I/O, nothing opened (capability partner.referral_adapter stays closed):
 *
 *   source of truth   who owns each fact; ADA never overwrites a fact it does not own, and a partner never overwrites ADA's (SOURCE_OF_TRUTH);
 *   semantic mapping  the partner's own codes → the contract's closed codes, declared per partner and VALIDATED (every partner code maps to exactly one
 *                     known ADA code; an unmapped code is refused — never guessed);
 *   role mapping      partner roles → ADA Pro roles: at most « PRO »; an administrator role is never granted through a mapping (an ADA administrator
 *                     invites one); an unknown role maps to nothing;
 *   reconciliation    compare ADA's referral states with the partner's view: in sync / only on one side / diverging — a REPORT for a person to review,
 *                     never an automatic fix (ADA's state, the consented one, prevails for the status);
 *   exit path         the partner's own referral events in the contract format (identifiers, states, dates, codes — no personal data), so that an
 *                     organisation can leave the adapter or ADA with its history; ADA Pro's own export stays the workspace export (pro/workspace).
 * Imports into ADA (a partner pushing its cases) are NOT part of v1: ADA only receives the receiver's answers on referrals the person authorised.
 */
import { INBOUND_DECLINE_CODES, INBOUND_OUTCOMES, PARTNER_CONTRACT } from './contract.js';

export const INTEGRATION_PROFILE = 'ada.integration-profile/1';
/** fact → owner. ADA: consented, ADA-held state. PARTNER: the receiver's own answer. PERSON: only the person changes it. */
export const SOURCE_OF_TRUTH = Object.freeze({
  'referral.id': 'ADA', 'referral.status': 'ADA', 'referral.consent': 'PERSON', 'referral.reasonCode': 'ADA', 'referral.dueAt': 'ADA',
  'referral.receiverAnswer': 'PARTNER', 'referral.outcome': 'PARTNER', 'partner.caseContent': 'PARTNER', 'person.identity': 'PERSON',
});
/** the ADA Pro roles a mapping may give: never STRUCTURE_ADMIN */
export const MAPPABLE_ROLES = Object.freeze(['PRO']);
const VOCABULARIES = Object.freeze({ responseCode: INBOUND_DECLINE_CODES, outcome: INBOUND_OUTCOMES });
const CODE = /^[A-Za-z0-9_.:-]{1,64}$/;

/**
 * may `writer` change `fact`?
 * @param {string} fact @param {'ADA' | 'PARTNER' | 'PERSON'} writer
 */
export const mayWrite = (fact, writer) => /** @type {Record<string, string>} */ (SOURCE_OF_TRUTH)[fact] === writer;

/**
 * validate a partner's semantic map for one vocabulary
 * @param {'responseCode' | 'outcome'} vocabulary @param {unknown} map { partnerCode: adaCode }
 * @returns {{ ok: true, map: Record<string, string> } | { ok: false, problems: string[] }}
 */
export function validateSemanticMap(vocabulary, map) {
  const allowed = /** @type {readonly string[] | undefined} */ (/** @type {any} */ (VOCABULARIES)[vocabulary]);
  if (!allowed) return { ok: false, problems: ['vocabulary'] };
  if (!map || typeof map !== 'object' || Array.isArray(map)) return { ok: false, problems: ['map'] };
  /** @type {string[]} */ const problems = [];
  const entries = Object.entries(/** @type {Record<string, unknown>} */ (map));
  if (!entries.length) problems.push('empty');
  for (const [k, v] of entries) {
    if (!CODE.test(k)) problems.push(`partner-code:${k.slice(0, 64)}`);
    if (typeof v !== 'string' || !allowed.includes(v)) problems.push(`ada-code:${k.slice(0, 64)}`);
  }
  return problems.length ? { ok: false, problems } : { ok: true, map: /** @type {Record<string, string>} */ (Object.fromEntries(entries)) };
}

/** a partner code → the ADA code, or null (unmapped: the event is refused, never guessed) @param {unknown} code @param {Record<string, string>} map */
export const translateCode = (code, map) => (typeof code === 'string' && Object.prototype.hasOwnProperty.call(map, code) ? map[code] : null);

/**
 * partner role → ADA Pro role (at most PRO), or null
 * @param {unknown} partnerRole @param {Record<string, string>} roleMap { partnerRole: 'PRO' }
 */
export function mapRole(partnerRole, roleMap) {
  if (typeof partnerRole !== 'string' || !roleMap || !Object.prototype.hasOwnProperty.call(roleMap, partnerRole)) return null;
  const r = roleMap[partnerRole];
  return MAPPABLE_ROLES.includes(r) ? r : null;
}

/**
 * reconciliation report (never a fix): ADA's consented state prevails for the status; a divergence is listed for a person to review
 * @param {{ id: string, status: string }[]} ada the referrals ADA sent to this partner
 * @param {{ id: string, status: string }[]} partner the partner's view of the same referrals
 */
export function reconcile(ada, partner) {
  const a = new Map((ada || []).map((x) => [String(x.id), String(x.status)]));
  const p = new Map((partner || []).map((x) => [String(x.id), String(x.status)]));
  const inSync = []; const diverging = []; const onlyInAda = []; const onlyInPartner = [];
  for (const [id, s] of a) { if (!p.has(id)) onlyInAda.push(id); else if (p.get(id) === s) inSync.push(id); else diverging.push({ id, ada: s, partner: p.get(id), prevails: 'ADA' }); }
  for (const id of p.keys()) if (!a.has(id)) onlyInPartner.push(id);
  return { inSync, diverging, onlyInAda, onlyInPartner, autoFixed: 0 };
}

/**
 * the exit package of a partner: its referral events in the contract format, minimised (no message, no summary, no person)
 * @param {{ eventId: string, type: string, occurredAt: string, referral: { id: string, status: string, reasonCode?: string | null, dueAt?: string | null } }[]} events
 * @param {string} partnerId @param {string} exportedAt ISO
 */
export function exitPackage(events, partnerId, exportedAt) {
  return {
    profile: INTEGRATION_PROFILE, contract: PARTNER_CONTRACT, partnerId, exportedAt,
    events: (events || []).map((e) => ({ eventId: e.eventId, type: e.type, occurredAt: e.occurredAt,
      referral: { id: e.referral.id, status: e.referral.status, reasonCode: e.referral.reasonCode || null, dueAt: e.referral.dueAt || null } })),
  };
}
