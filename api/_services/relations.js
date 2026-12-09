// @ts-nocheck
/**
 * R11-X M01 / §18 — « Mes proches et mes représentants » (docs/adr/R11-crosscutting-mechanisms.md §2). ONE coherent reading of five EXISTING mechanisms,
 * each still owned by its own service and still read only while ITS capability is open:
 *   household (C03, citizen-account.js)       people of the household: relation + age band only — no account, no access, no authority
 *   guardians (C05, guardianship.js)          minor ↔ legal guardian link; minors' own accounts stay CLOSED (citizen.minor_accounts never opens)
 *   trusted persons (C23, delegation.js)      a separate account with read-only, purpose-specific scopes, an expiry and independent revocation
 *   legal protection (P27, legal-protection.js) a representative under a court measure VERIFIED by an administrator (declared ≠ verified)
 *   assisted mode (assisted-mode.js)          a helper next to the person, ≤ 2 h, chosen areas, never the account's security
 * Rules made explicit here (never a new access):
 *   - distinct identities: every relation is its own row with its own source; nothing is merged, nothing is inferred from a family tie
 *     (« lien familial ≠ représentation légale », secrecy matrix §2);
 *   - authority: only a VERIFIED, unexpired, uncontested legal-protection link is « représentation vérifiée »; a trusted person whose ROLE claims a legal
 *     title (tuteur, curateur, représentant) without such a link is put ON HOLD (« titre non vérifié »): read-only scopes only, never representation;
 *   - conflicts are HELD with a human step, never resolved by the platform: two live representations of different people over the same area, a contested
 *     link, an expired measure or delegation, two guardians (separated parents) while minors' accounts are closed;
 *   - protected communications: the person's own choice (consent ledger, purpose RELATIONS_PROTECTED_COMMS) — a structure that follows her is told to
 *     reach her only through her own account, never through relatives;
 *   - disclosure to a structure: a VERIFIED representation is made known to a structure that follows the person ONLY with her agreement, per structure
 *     and per link (purpose RELATION_DISCLOSURE:<structureId>:<mandateId>), withdrawable at any time, every view by the structure traced and shown to her;
 *   - no access to other household members' confidential information: the view returns the person's own links only; another member's data is never read.
 * Every write is a consent-ledger row (append-only) and an AuditLog row.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { AuditLog, CitizenProfile, CitizenUser, GuardianRelationship } from '../../src/db/schema.js';
import { capabilityOpen } from '../_utils/capabilities.js';
import { appendConsent, currentConsent, getAccount } from './citizen-account.js';
import { drizzleGuardianStore, listGuardianships } from './guardianship.js';
import { listDelegations } from './delegation.js';
import { legalProtectionInstalled, listMine, parisToday, stateOf } from './legal-protection.js';
import { assistOverview } from './assisted-mode.js';
import { caseRecordAccessSql } from '../_utils/share-access.js';

export const PROTECTED_COMMS_PURPOSE = 'RELATIONS_PROTECTED_COMMS';
export const DISCLOSURE_PREFIX = 'RELATION_DISCLOSURE:';
export const VIEW_AUDIT = 'RELATIONS_VIEWED_BY_STRUCTURE';
/** a trusted person's role that claims a legal title (delegation.js DELEGATION_ROLES minus AIDANT) */
export const LEGAL_TITLE_ROLES = Object.freeze(['TUTEUR', 'CURATEUR', 'REPRESENTANT']);
export const HOLD_CODES = Object.freeze(['AUTHORITY_CLAIM_UNVERIFIED', 'CONFLICTING_AUTHORITY', 'CONTESTED', 'EXPIRED', 'SEPARATED_PARENTS_PENDING', 'AWAITING_VERIFICATION', 'AUTHORITY_CONFLICT']);
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const bad = (code, message, status = 400) => ({ ok: false, status, code, message });
const rowsOf = (r) => r?.rows || r || [];
export const disclosurePurpose = (structureId, mandateId) => `${DISCLOSURE_PREFIX}${structureId}:${mandateId}`;

/* ------------------------------------------------------------------------------------------------------------------------- pure rules */

/** the authority of a legal-protection link as the people see it @param {any} m view of legal-protection.js @param {number} [now] */
export function authorityOf(m, now = Date.now()) {
  const st = m.state || stateOf(m, now);
  if (st === 'VERIFIED') return 'VERIFIED';
  if (st === 'SUSPENDED') return 'SUSPENDED';
  if (st === 'EXPIRED') return 'EXPIRED';
  if (st === 'DECLARED') return 'DECLARED';
  return 'ENDED';
}

/**
 * Conflicts and holds over the person's relations (pure). Each hold says what, why and the human step; nothing is resolved here.
 * @param {{ legal: any[], trusted: any[], guardians: any[] }} r the person's own links (as the protected person / principal / minor)
 * @param {number} [now]
 * @returns {{ code: string, refs: string[], humanStep: string }[]}
 */
export function detectHolds(r, now = Date.now()) {
  const holds = [];
  const live = (r.legal || []).filter((m) => ['VERIFIED', 'DECLARED', 'SUSPENDED'].includes(authorityOf(m, now)));
  // two representatives over the same area (or a verified one and another declared one): the administrator reviews, the platform never chooses
  for (let i = 0; i < live.length; i += 1) {
    for (let j = i + 1; j < live.length; j += 1) {
      const a = live[i]; const b = live[j];
      const overlap = (a.areas || []).some((x) => (b.areas || []).includes(x)) || (a.scopePerson && b.scopePerson) || (a.scopeAssets && b.scopeAssets);
      if (overlap && (authorityOf(a, now) === 'VERIFIED' || authorityOf(b, now) === 'VERIFIED')) holds.push({ code: 'CONFLICTING_AUTHORITY', refs: [`lp:${a.id}`, `lp:${b.id}`], humanStep: 'ADMIN_REVIEW' });
    }
  }
  for (const m of r.legal || []) {
    const a = authorityOf(m, now);
    if (a === 'SUSPENDED' || m.contested) holds.push({ code: 'CONTESTED', refs: [`lp:${m.id}`], humanStep: 'ADMIN_REVIEW' });
    else if (a === 'EXPIRED') holds.push({ code: 'EXPIRED', refs: [`lp:${m.id}`], humanStep: 'RENEWED_DECISION' });
    else if (a === 'DECLARED') holds.push({ code: 'AWAITING_VERIFICATION', refs: [`lp:${m.id}`], humanStep: 'ADMIN_VERIFICATION' });
  }
  const verifiedReps = new Set((r.legal || []).filter((m) => authorityOf(m, now) === 'VERIFIED').map((m) => m.representativeUserId).filter(Boolean));
  for (const d of r.trusted || []) {
    if (d.status === 'EXPIRED') holds.push({ code: 'EXPIRED', refs: [`dg:${d.id}`], humanStep: 'NEW_INVITATION' });
    else if (LEGAL_TITLE_ROLES.includes(d.role) && ['ACTIVE', 'PROOF_REQUIRED', 'INVITED'].includes(d.status) && !(d.delegateUserId && verifiedReps.has(d.delegateUserId))) {
      holds.push({ code: 'AUTHORITY_CLAIM_UNVERIFIED', refs: [`dg:${d.id}`], humanStep: 'DECLARE_AND_VERIFY_MEASURE' });
    }
  }
  const guardiansOfMe = (r.guardians || []).filter((g) => g.role === 'minor');
  if (guardiansOfMe.some((g) => Array.isArray(g.holds))) {
    // R12 / B12: the guardian service computes the holds over all the minor's links (guardianship.js minorHolds); each holder is verified independently,
    // so two VERIFIED holders of a joint authority are no conflict — a sole authority next to another link, a contest or a pending holder is
    const byCode = {};
    for (const g of guardiansOfMe) for (const c of g.holds || []) (byCode[c] ||= []).push(`gd:${g.id}`);
    for (const [code, refs] of Object.entries(byCode)) holds.push({ code, refs, humanStep: code === 'SEPARATED_PARENTS_PENDING' ? 'BOTH_GUARDIANS_VERIFIED_OUTSIDE' : 'ADMIN_REVIEW' });
  } else if (guardiansOfMe.length > 1) holds.push({ code: 'SEPARATED_PARENTS_PENDING', refs: guardiansOfMe.map((g) => `gd:${g.id}`), humanStep: 'BOTH_GUARDIANS_VERIFIED_OUTSIDE' });
  return holds;
}

/** is this link held (any hold names it) @param {{ refs: string[] }[]} holds @param {string} ref */
export const isHeld = (holds, ref) => holds.some((h) => h.refs.includes(ref));

/* ------------------------------------------------------------------------------------------------------------------------- reading */

async function safe(fn, fallback) { try { return await fn(); } catch (e) { if (e && e.code === 'CAPABILITY_NOT_OPEN') return fallback; throw e; } }

/** structures that follow the person (own case records: shared dossier or case anchor) — names only; never another member's */
export async function followingStructures(userId, db = defaultDb) {
  if (!capabilityOpen('pro.case_management')) return [];
  return rowsOf(await db.execute(sql`SELECT DISTINCT s.id, s.nom AS name FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" JOIN "Structure" s ON s.id = c."structureId"
    WHERE d."ownerCitizenId" = ${userId} ORDER BY s.nom LIMIT 50`));
}

/** the person's current disclosures (latest decision per purpose = true) */
async function disclosuresOf(userId, db) {
  const rows = rowsOf(await db.execute(sql`SELECT DISTINCT ON (purpose) purpose, decision, created_at FROM "ConsentLog" WHERE subject_id = ${userId} AND purpose LIKE ${DISCLOSURE_PREFIX + '%'}
    ORDER BY purpose, created_at DESC`));
  return rows.filter((r) => r.decision === true).map((r) => { const [structureId, mandateId] = r.purpose.slice(DISCLOSURE_PREFIX.length).split(':'); return { structureId, mandateId, since: r.created_at }; });
}

/**
 * The whole view of the person. Each source is read only while its capability is open (`sources[x] = false` otherwise: « non disponible ici »,
 * never an empty list presented as « aucun »).
 * @param {{ id: string, email?: string, assist?: object | null }} citizen
 */
export async function relationsOverview(citizen, deps = {}) {
  const db = deps.db || defaultDb; const now = deps.now || Date.now();
  const open = deps.isOpen || ((c) => capabilityOpen(c));
  const sources = { household: open('citizen.household'), guardians: open('citizen.guardians'), trusted: open('citizen.delegations'), legal: open('citizen.legal_protection'), assisted: open('citizen.assisted_mode') };
  const household = sources.household ? (await getAccount(citizen.id, db)).household : [];
  const g = sources.guardians ? await listGuardianships(citizen.id, drizzleGuardianStore(db, { GuardianRelationship, CitizenUser, CitizenProfile }, (x) => appendConsent(x, db))) : { guardianships: [] };
  const d = sources.trusted ? await listDelegations(citizen.id, db) : { granted: [], received: [] };
  const lp = sources.legal && (await legalProtectionInstalled(db)) ? await listMine(citizen.id, { db, now }) : { installed: false, asPerson: [], asRepresentative: [] };
  const a = sources.assisted ? await safe(() => assistOverview(citizen, db, now), { sessions: [] }) : { sessions: [] };
  // the delegate account ids of my trusted persons are needed to tell a verified representative (the browser never receives them)
  const delegateIds = d.granted.length ? Object.fromEntries(rowsOf(await db.execute(sql`SELECT id, "delegateUserId" FROM "CitizenDelegation" WHERE "principalUserId" = ${citizen.id}`)).map((x) => [x.id, x.delegateUserId])) : {};
  const repIds = lp.asPerson.length ? Object.fromEntries(rowsOf(await db.execute(sql`SELECT id, "representativeUserId" FROM "LegalProtectionMandate" WHERE "protectedUserId" = ${citizen.id}`)).map((x) => [x.id, x.representativeUserId])) : {};
  const legal = lp.asPerson.map((m) => ({ ...m, representativeUserId: repIds[m.id] || null }));
  const trusted = d.granted.map((x) => ({ ...x, delegateUserId: delegateIds[x.id] || null }));
  const holds = detectHolds({ legal, trusted, guardians: g.guardianships }, now);
  const disclosures = sources.legal ? await disclosuresOf(citizen.id, db) : [];
  const structures = sources.legal ? await followingStructures(citizen.id, db) : [];
  const views = sources.legal ? rowsOf(await db.execute(sql`SELECT timestamp AS at, details FROM "AuditLog" WHERE entity = 'CitizenUser' AND entity_id = ${citizen.id} AND action = ${VIEW_AUDIT}
    ORDER BY timestamp DESC LIMIT 50`)).map((r) => ({ at: r.at, structureId: r.details?.structureId || null, structureName: structures.find((s) => s.id === r.details?.structureId)?.name || null, shown: r.details?.shown ?? 0 })) : [];
  const relations = [
    ...household.map((h) => ({ ref: `hh:${h.id}`, source: 'household', id: h.id, direction: 'mine', identity: 'NO_ACCOUNT', label: h.label || null, relation: h.relation, ageBand: h.ageBand,
      authority: 'NONE', purposes: [], expiresAt: null, state: 'RECORDED', manage: '/compte/profil' })),
    ...g.guardianships.map((x) => ({ ref: `gd:${x.id}`, source: 'guardians', id: x.id, direction: x.role === 'minor' ? 'received' : 'granted', identity: 'ACCOUNT', label: x.other || null,
      // R12 / B12: « vérifié » only for an EFFECTIVE link (verified facts, within its dates, not contested, not held)
      authority: x.effective ? 'VERIFIED' : x.lifecycle === 'CONTESTED' ? 'SUSPENDED' : x.lifecycle === 'EXPIRED' ? 'EXPIRED' : 'DECLARED', purposes: x.scopes || [],
      expiresAt: x.validUntil || null, state: x.lifecycle || x.status, manage: '/compte/profil' })),
    ...trusted.map((x) => ({ ref: `dg:${x.id}`, source: 'trusted', id: x.id, direction: 'granted', identity: 'ACCOUNT', label: x.inviteEmail || null, role: x.role,
      authority: LEGAL_TITLE_ROLES.includes(x.role) ? 'CLAIMED' : 'NONE', purposes: x.scopes || [], expiresAt: x.expiresAt, state: x.status, manage: '/compte/delegations' })),
    ...d.received.map((x) => ({ ref: `dr:${x.id}`, source: 'trusted', id: x.id, direction: 'received', identity: 'ACCOUNT', label: x.principalEmail || null, role: x.role,
      authority: 'NONE', purposes: x.scopes || [], expiresAt: x.expiresAt, state: x.status, manage: '/compte/delegations' })),
    ...legal.map((m) => ({ ref: `lp:${m.id}`, source: 'legal', id: m.id, direction: 'received', identity: 'ACCOUNT', label: m.representativeKind === 'MJPM' ? (m.structureName || null) : (m.representativeEmail || null),
      measure: m.measure, mode: m.mode, authority: authorityOf(m, now), purposes: m.areas || [], expiresAt: m.validUntil || m.measureEndsOn || null, state: m.state, manage: '/compte/protection-juridique',
      disclosedTo: disclosures.filter((x) => x.mandateId === m.id).map((x) => x.structureId) })),
    ...lp.asRepresentative.map((m) => ({ ref: `lr:${m.id}`, source: 'legal', id: m.id, direction: 'granted', identity: 'ACCOUNT', label: m.personEmail || null, measure: m.measure, mode: m.mode,
      authority: authorityOf(m, now), purposes: m.areas || [], expiresAt: m.validUntil || m.measureEndsOn || null, state: m.state, manage: '/compte/protection-juridique' })),
    ...a.sessions.slice(0, 10).map((s) => ({ ref: `as:${s.sid}`, source: 'assisted', id: s.sid, direction: 'granted', identity: s.helper?.verifiedPro || s.helper?.verifiedRepresentative ? 'ACCOUNT' : 'NO_ACCOUNT',
      label: s.helper?.name || null, role: s.helper?.role || null, authority: s.helper?.verifiedRepresentative ? 'VERIFIED' : 'NONE', purposes: s.areas || [], expiresAt: s.until, state: s.live ? 'LIVE' : 'ENDED', manage: '/compte/accompagnement' })),
  ].map((x) => ({ ...x, held: isHeld(holds, x.ref) }));
  return { ok: true, status: 200, sources, relations, holds, protectedComms: (await currentConsent(citizen.id, PROTECTED_COMMS_PURPOSE, db)) === true,
    disclosure: { structures, views }, minorAccountsClosed: !open('citizen.minor_accounts'), today: parisToday(now) };
}

/* ------------------------------------------------------------------------------------------------------------------------- writes */

const audit = (db, action, userId, details) => db.insert(AuditLog).values({ action, actor: userId, actor_id: userId, entity: 'CitizenUser', entity_id: userId, details });

/** the person switches « communications protégées » on / off (her own session, never an assisted one) */
export async function setProtectedComms(citizen, input, deps = {}) {
  const db = deps.db || defaultDb;
  if (citizen.assist) return bad('ASSIST_NOT_ALLOWED', 'Ce choix se fait depuis votre propre session, sans accompagnant.', 403);
  if (typeof input?.on !== 'boolean') return bad('INVALID_CHOICE', 'Choix invalide.');
  await appendConsent({ userId: citizen.id, purpose: PROTECTED_COMMS_PURPOSE, decision: input.on }, db);
  await audit(db, input.on ? 'RELATIONS_PROTECTED_COMMS_ON' : 'RELATIONS_PROTECTED_COMMS_OFF', citizen.id, {});
  return { ok: true, status: 200, protectedComms: input.on };
}

/**
 * The person makes ONE verified representation known to ONE structure that follows her (on) or withdraws it (off). Refused while the link is held
 * (conflict, contest, expiry, awaiting verification): a held authority is never disclosed. Withdrawal is always accepted.
 */
export async function setDisclosure(citizen, input, deps = {}) {
  const db = deps.db || defaultDb; const now = deps.now || Date.now();
  if (citizen.assist) return bad('ASSIST_NOT_ALLOWED', 'Ce choix se fait depuis votre propre session, sans accompagnant.', 403);
  const mandateId = String(input?.mandateId || ''); const structureId = String(input?.structureId || '');
  if (!ID.test(mandateId) || !ID.test(structureId) || typeof input?.on !== 'boolean') return bad('INVALID_CHOICE', 'Choix invalide.');
  if (!input.on) {
    await appendConsent({ userId: citizen.id, purpose: disclosurePurpose(structureId, mandateId), decision: false }, db);
    await audit(db, 'RELATION_DISCLOSURE_WITHDRAWN', citizen.id, { structureId, mandateId });
    return { ok: true, status: 200, disclosed: false };
  }
  const ov = await relationsOverview(citizen, { db, now });
  const m = ov.relations.find((r) => r.ref === `lp:${mandateId}`);
  if (!m) return bad('NOT_FOUND', 'Lien introuvable.', 404);
  if (m.authority !== 'VERIFIED' || m.held) return bad('RELATION_ON_HOLD', 'Ce lien n’est pas vérifié ou fait l’objet d’une vérification humaine : il ne peut pas être communiqué à une structure pour le moment.', 409);
  if (!ov.disclosure.structures.some((s) => s.id === structureId)) return bad('STRUCTURE_NOT_FOLLOWING', 'Cette structure ne vous accompagne pas.', 404);
  await appendConsent({ userId: citizen.id, purpose: disclosurePurpose(structureId, mandateId), decision: true }, db);
  await audit(db, 'RELATION_DISCLOSURE_GIVEN', citizen.id, { structureId, mandateId });
  return { ok: true, status: 200, disclosed: true };
}

/* ------------------------------------------------------------------------------------------------------------------------- professional side */

/**
 * What a member of a structure may see about the person of a case it may OPEN (caseRecordAccessSql): the representations the person chose to make
 * known to THIS structure (verified, unexpired, not held) and her protected-communications choice. Nothing else: no household, no guardian, no trusted
 * person, no representative e-mail (an MJPM service is named). Each view is traced and shown to the person.
 * @param {string} caseId @param {{ structureId: string, userId: string, role?: string }} ctx
 */
export async function proRelations(caseId, ctx, deps = {}) {
  const db = deps.db || defaultDb; const now = deps.now || Date.now();
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (!ID.test(String(caseId || ''))) return bad('not_found', 'Dossier introuvable.', 404);
  const [c] = rowsOf(await db.execute(sql`SELECT c.id, d."ownerCitizenId" AS owner FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
    WHERE c.id = ${String(caseId)} AND c."structureId" = ${ctx.structureId} AND ${caseRecordAccessSql(sql`c."sharedDiagnosticId"`, ctx)}`));
  if (!c || !c.owner) return bad('not_found', 'Dossier introuvable.', 404);
  const protectedComms = (await currentConsent(c.owner, PROTECTED_COMMS_PURPOSE, db)) === true;
  let representations = []; let hold = false;
  if (await legalProtectionInstalled(db)) {
    const disclosed = (await disclosuresOf(c.owner, db)).filter((x) => x.structureId === ctx.structureId).map((x) => x.mandateId);
    if (disclosed.length) {
      const all = rowsOf(await db.execute(sql`SELECT m.*, s.nom AS "structureName" FROM "LegalProtectionMandate" m LEFT JOIN "Structure" s ON s.id = m."structureId" WHERE m."protectedUserId" = ${c.owner}`));
      const legal = all.map((m) => ({ ...m, state: stateOf(m, now), contested: Boolean(m.personContestedAt) }));
      const holds = detectHolds({ legal, trusted: [], guardians: [] }, now);
      for (const m of legal.filter((x) => disclosed.includes(x.id))) {
        if (m.state !== 'VERIFIED' || isHeld(holds, `lp:${m.id}`)) { hold = true; continue; }
        representations.push({ id: m.id, measure: m.measure, mode: m.mode, representativeKind: m.representativeKind, mjpmService: m.representativeKind === 'MJPM' ? (m.structureName || null) : null,
          areas: m.areas || [], scopePerson: m.scopePerson, scopeAssets: m.scopeAssets, validUntil: m.validUntil || m.measureEndsOn || null, verifiedAt: m.verifiedAt });
      }
    }
  }
  await db.insert(AuditLog).values({ action: VIEW_AUDIT, actor: ctx.userId, actor_id: ctx.userId, entity: 'CitizenUser', entity_id: c.owner,
    details: { structureId: ctx.structureId, caseId: c.id, shown: representations.length } });
  return { ok: true, status: 200, protectedComms, representations, hold,
    rule: 'Lien familial ≠ représentation légale : seules les représentations vérifiées que la personne a choisi de vous communiquer sont listées.' };
}
