// @ts-nocheck
/**
 * PKG-4 / E02 E05 E08 — Espace Structure profile. A structure's administrators PROPOSE changes to their public record (address, hours, contact, accessibility, FALC summary,
 * service area); nothing they type is published by itself (D-5): an ADA reviewer with an MFA admin session accepts or rejects each proposal, and only an accepted proposal
 * writes the Structure row. One pending proposal per field (a newer one withdraws the older). Provenance: author, time, previous value, reviewer, decision note.
 * The organization export (E08) contains the organization's own records only — never a citizen's dossier content. Closing the organization's space and erasing its
 * own data is requested here and decided by two ADA reviewers (api/_services/org-closure.js).
 */
import { and, desc, eq, sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { snapshotRow } from './content-versions.js';
import { AuditLog, ProUser, Structure, StructureProposal } from '../../src/db/schema.js';
import { evidenceUrlAllowed } from './content-verification.js';
import { closureState, requestClosure } from './org-closure.js';

/** D-5: fields whose change moves WHERE the organization serves — accepting one without confirming the territory withdraws territory_verified (fail-closed). */
export const GEOGRAPHY_FIELDS = ['adresse', 'code_postal', 'ville', 'service_area'];

const text = (max) => (v) => { const s = String(v ?? '').trim(); return s.length >= 1 && s.length <= max ? s : null; };
const INSEE = /^(\d{5}|2[AB]\d{3})$/;
export const FIELDS = {
  adresse: text(300),
  code_postal: (v) => (/^\d{5}$/.test(String(v ?? '').trim()) ? String(v).trim() : null),
  ville: text(120),
  horaires: text(1000),
  telephone: (v) => { const s = String(v ?? '').trim(); return /^[0-9 +().-]{6,25}$/.test(s) ? s : null; },
  email: (v) => { const s = String(v ?? '').trim().toLowerCase(); return s.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null; },
  site_web: (v) => { try { const u = new URL(String(v ?? '').trim()); return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null; } catch { return null; } },
  accessibilite_pmr: (v) => (['true', 'false'].includes(String(v)) ? String(v) : null),
  summary_falc: text(2000),
  service_area: (v) => {
    const codes = [...new Set((Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/)).map((c) => String(c).trim().toUpperCase()).filter(Boolean))];
    return codes.length >= 1 && codes.length <= 300 && codes.every((c) => INSEE.test(c)) ? codes.sort().join(',') : null;
  },
};
const COLUMN = { service_area: 'insee_codes' };
const bad = (code, message, status = 400) => ({ ok: false, status, code, message });
export const isStructureAdmin = (ctx) => ['structure_admin', 'STRUCTURE_ADMIN'].includes(String(ctx.role || ''));

const currentValue = (s, field) => {
  const v = s[field === 'service_area' ? 'insee_codes' : field];
  if (Array.isArray(v)) return [...v].sort().join(',') || null;
  if (typeof v === 'boolean') return String(v);
  return v ?? null;
};
const PUBLIC_COLUMNS = ['nom', 'adresse', 'code_postal', 'ville', 'horaires', 'telephone', 'email', 'site_web', 'accessibilite_pmr', 'summary_falc', 'insee_codes', 'verification_status', 'statut', 'date_verification'];
const pick = (s) => Object.fromEntries(PUBLIC_COLUMNS.map((k) => [k, s[k] ?? null]));
const viewProposal = (p) => ({ id: p.id, field: p.field, proposedValue: p.proposedValue, previousValue: p.previousValue, status: p.status, createdAt: p.createdAt, reviewedAt: p.reviewedAt, reviewNote: p.reviewNote });

/**
 * R18: the organization's OWN space (its record, its proposals, its data export, its closure request) is open to its active members while ADA has not activated it yet
 * ('brouillon': a self-registered organization must be able to send the information ADA needs to verify it) or has suspended it (export and closure stay rights of the
 * organization). Citizen dossiers, the case queue and referrals keep requiring an ACTIVE organization (activeMemberSql). A closed (archived) organization has no space.
 */
async function member(ctx, db) {
  const [row] = (await db.execute(sql`SELECT 1 AS ok WHERE EXISTS (SELECT 1 FROM "ProUser" u JOIN "Structure" s ON s.id = u."structureId" WHERE u.id = ${ctx.userId}
    AND u."structureId" = ${ctx.structureId} AND u.status = 'active' AND upper(u.role) IN ('PRO', 'STRUCTURE_ADMIN') AND s.statut IN ('actif', 'brouillon', 'suspendu'))`)).rows;
  return Boolean(row);
}

/** GET profile: the organization's current record + its proposals. Any active member. */
export async function getProfile(ctx, db = defaultDb) {
  if (!(await member(ctx, db))) return bad('forbidden', 'Accès refusé.', 403);
  const s = await db.query.Structure.findFirst({ where: eq(Structure.id, ctx.structureId) });
  if (!s) return bad('not_found', 'Structure introuvable.', 404);
  const proposals = await db.select().from(StructureProposal).where(eq(StructureProposal.structureId, ctx.structureId)).orderBy(desc(StructureProposal.createdAt)).limit(100);
  const closure = isStructureAdmin(ctx) ? (await closureState(ctx.structureId, db, ctx.userId)).request : undefined;
  return { ok: true, structure: pick(s), proposals: proposals.map(viewProposal), canPropose: isStructureAdmin(ctx), fields: Object.keys(FIELDS), ...(closure !== undefined ? { closure } : {}) };
}

/** PKG-11 / E08 — the organization's administrator asks ADA to close the space and erase the organization's own data (two ADA reviewers decide).
 * R12 T4: { waiveRestitutionWindow: true } — « export effectué, effacement immédiat demandé » — at the request or later, by the administrator who asked. */
export async function requestOrganizationClosure(input, ctx, db = defaultDb) {
  if (!isStructureAdmin(ctx) || !(await member(ctx, db))) return bad('forbidden', 'Accès refusé.', 403);
  return requestClosure(ctx.structureId, input, { proUserId: ctx.userId }, db);
}

/** POST proposal (administrators of the organization). Replaces the field's pending proposal. */
export async function propose(input, ctx, db = defaultDb) {
  if (!isStructureAdmin(ctx) || !(await member(ctx, db))) return bad('forbidden', 'Seul·e un·e administrateur·rice de la structure peut proposer une modification.', 403);
  const field = String(input?.field || '');
  if (!FIELDS[field]) return bad('invalid_field', 'Champ non modifiable.');
  const value = FIELDS[field](input?.value);
  if (value === null) return bad('invalid_value', 'Valeur invalide pour ce champ.');
  const s = await db.query.Structure.findFirst({ where: eq(Structure.id, ctx.structureId) });
  if (!s) return bad('not_found', 'Structure introuvable.', 404);
  const previous = currentValue(s, field);
  if (previous === value) return bad('unchanged', 'Cette valeur est déjà celle de la fiche.');
  try {
    const created = await db.transaction(async (tx) => {
      await tx.update(StructureProposal).set({ status: 'WITHDRAWN' }).where(and(eq(StructureProposal.structureId, ctx.structureId), eq(StructureProposal.field, field), eq(StructureProposal.status, 'PENDING')));
      const [p] = await tx.insert(StructureProposal).values({ structureId: ctx.structureId, proposedByProUserId: ctx.userId, field, proposedValue: value, previousValue: previous }).returning();
      return p;
    });
    return { ok: true, status: 201, proposal: viewProposal(created) };
  } catch (err) {
    if (String(err?.code || err?.cause?.code) === '23505') return bad('conflict', 'Une autre proposition vient d’être enregistrée pour ce champ.', 409);
    throw err;
  }
}

export async function withdraw(id, ctx, db = defaultDb) {
  if (!isStructureAdmin(ctx) || !(await member(ctx, db))) return bad('forbidden', 'Accès refusé.', 403);
  const rows = await db.update(StructureProposal).set({ status: 'WITHDRAWN' })
    .where(and(eq(StructureProposal.id, String(id || '')), eq(StructureProposal.structureId, ctx.structureId), eq(StructureProposal.status, 'PENDING'))).returning({ id: StructureProposal.id });
  return rows.length ? { ok: true } : bad('not_found', 'Proposition introuvable.', 404);
}

export const EXPORT_JOURNAL_LIMIT = 2000;
/** journal details in an export: identifiers and short scalar values only (never a nested object, never the organization id repeated on every line) */
const journalDetails = (d) => Object.fromEntries(Object.entries(d && typeof d === 'object' ? d : {})
  .filter(([k, v]) => k !== 'structureId' && (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 120))));

/**
 * E08 — the organization's own data (administrators). No citizen dossier content, no secrets, no tokens.
 * A15: beside the public record, the team and the proposals, the export now holds what the organization itself configured or produced: its appointment
 * services, booking settings and opening hours, its absences (a member's absence: dates only — a reason can be a health fact about an employee; a closure of the whole structure keeps its reason), its orientation
 * selections (references to public records and need codes — the sealed label and reasons, which may describe a person's situation, stay out), the team's
 * notification preferences and the organization's journal (newest EXPORT_JOURNAL_LIMIT lines, identifiers only, no address hash).
 */
/**
 * R12 T4 (GDPR art. 28(3)(g): return of the data at the end of the services) — the role-3 data ADA processes on the structure's behalf, so that the export
 * the structure takes back before its closure is complete. Each block is read only where its table exists (empty before its migration). What is IN, and why:
 *   - organisation: the units (OrgUnit), the unit memberships with their dates and roles (OrgUnitMember) and the members' functions with their dates and
 *     confirmation (ProUserFunction) — the structure's own staff organisation, entered by its administrators about its own members (members by their
 *     professional address, as in « team »);
 *   - receptionCounts: the walk-in counters (Structure.settings_json.receptionCounts) — anonymous aggregates per day × unit × channel × purpose;
 *   - collectiveActions: each session the structure runs (its record: programme, registration mode, responsible members, attendance COUNTS) with the
 *     session's own fields (title, dates, place, capacity, status) — never a participant: the persons' registrations (EventRegistration) are their own
 *     account data in ADA's controller role, not the structure's;
 *   - allocation: the booking rules and members' capacities (settings_json.rdvBooking), the members' own hours (rdvMemberHours), the v2 allocation records
 *     (AppointmentAllocation: mode, candidates as member ids with reason codes, chosen member — the record names an appointment by its id only), the
 *     shared resources (StructureResource) and their reservations (AppointmentResource, appointment id only);
 *   - pilotageAbsSnapshots: the frozen ABS exports (PilotageAbsSnapshot) — anonymous aggregate lines the structure already received;
 *   - workspacePreferences: each member's workspace layout and saved views (ProWorkspacePreference — codes only, never a name typed by the member).
 * What is OUT, and why: the content of the persons' dossiers, cases and notes (they belong to the persons; erasable through their own requests), the
 * request actions of the persons' appointments (sealed texts addressed to the person), secrets and tokens (passwords, MFA, Outlook links), and any data of
 * a person's own ADA account. memberIds maps the structure's member ids (used in these blocks) to their professional address.
 */
async function role3Export(sid, db) {
  const rows = async (q) => (await db.execute(q)).rows;
  const has = async (table) => (await rows(sql`SELECT to_regclass(${'"' + table + '"'}) IS NOT NULL AS ok`))[0]?.ok === true;
  const [st] = await rows(sql`SELECT coalesce(settings_json, '{}'::jsonb) AS s FROM "Structure" WHERE id = ${sid}`);
  const settings = st?.s && typeof st.s === 'object' ? st.s : {};
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const memberIds = await rows(sql`SELECT id, email FROM "ProUser" WHERE "structureId" = ${sid} ORDER BY "createdAt", id`);
  const out = { memberIds, organisation: { units: [], memberships: [], functions: [] }, receptionCounts: obj(settings.receptionCounts), collectiveActions: [],
    allocation: { bookingConfiguration: settings.rdvBooking ?? null, memberHours: settings.rdvMemberHours ?? null, records: [], resources: [], reservations: [] },
    pilotageAbsSnapshots: [], workspacePreferences: [] };
  // a member's address is joined inside the structure only (u."structureId" = the structure): never an address of another organisation
  const email = (col) => sql`(SELECT u.email FROM "ProUser" u WHERE u.id = ${sql.raw(col)} AND u."structureId" = ${sid})`;
  if (await has('OrgUnit')) {
    out.organisation.units = await rows(sql`SELECT id, "parentId", kind, name, siret, "finessEt", "isActive", "createdAt", "updatedAt" FROM "OrgUnit" WHERE "structureId" = ${sid} ORDER BY "createdAt", id`);
    out.organisation.memberships = await rows(sql`SELECT m.id, m."orgUnitId", m."proUserId", ${email('m."proUserId"')} AS member, m."roleInUnit", m."assignmentKind", m."replacesProUserId",
      ${email('m."replacesProUserId"')} AS replaces, m."validFrom", m."validTo", ${email('m."createdByProUserId"')} AS "createdBy", m."createdAt" FROM "OrgUnitMember" m WHERE m."structureId" = ${sid} ORDER BY m."validFrom", m.id`);
    out.organisation.functions = await rows(sql`SELECT f.id, f."proUserId", ${email('f."proUserId"')} AS member, f."functionCode", f."libraryVersion", f."isPrimary", ${email('f."confirmedByProUserId"')} AS "confirmedBy",
      f."confirmedAt", f."validFrom", f."validTo", f."createdAt" FROM "ProUserFunction" f WHERE f."structureId" = ${sid} ORDER BY f."validFrom", f.id`);
    out.allocation.records = await rows(sql`SELECT id, "appointmentId", mode, "ruleVersion", candidates, "candidateCount", "eligibleCount", "chosenProUserId", "reasonCodes", continuity,
      "capacityBasis", "capacityWindowDays", "decidedByProUserId", "supersedesAllocationId", "createdAt" FROM "AppointmentAllocation" WHERE "structureId" = ${sid} ORDER BY "createdAt", id`);
    out.allocation.resources = await rows(sql`SELECT id, "orgUnitId", kind, label, capacity, "languageCodes", "stepFreeAccess", "isActive", "createdAt", "updatedAt" FROM "StructureResource" WHERE "structureId" = ${sid} ORDER BY kind, label`);
    out.allocation.reservations = await rows(sql`SELECT "appointmentId", "resourceId", "unitsReserved", "createdAt" FROM "AppointmentResource" WHERE "structureId" = ${sid} ORDER BY "createdAt"`);
    out.workspacePreferences = await rows(sql`SELECT p."proUserId", ${email('p."proUserId"')} AS member, p."templateKey", p."templateVersion", p.layout, p."savedViews", p."createdAt", p."updatedAt"
      FROM "ProWorkspacePreference" p WHERE p."structureId" = ${sid} ORDER BY p."createdAt"`);
  }
  if (await has('PilotageAbsSnapshot')) out.pilotageAbsSnapshots = await rows(sql`SELECT period, schema, classification, lines, "frozenAt" FROM "PilotageAbsSnapshot" WHERE "structureId" = ${sid} ORDER BY period, schema`);
  const sessions = obj(settings.collectiveActions);
  const ids = Object.keys(sessions);
  const items = ids.length && (await has('AcademyItem')) ? new Map((await rows(sql`SELECT id, status, title, summary, "startsAt", "endsAt", "registrationClosesAt", "venueName", "venueAddress", "venueCommune",
    capacity, "publishedAt", "cancelledAt", "createdAt", "updatedAt" FROM "AcademyItem" WHERE kind = 'EVENT' AND id IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)})`)).map((r) => [r.id, r])) : new Map();
  out.collectiveActions = ids.map((id) => {
    const m = obj(sessions[id]);
    return { id, programmeCode: m.programmeCode ?? null, seriesLabel: m.seriesLabel ?? null, registrationMode: m.registrationMode ?? null,
      responsibleProUserIds: Array.isArray(m.responsibleProUserIds) ? m.responsibleProUserIds : [], createdByProUserId: m.createdByProUserId ?? null, createdAt: m.createdAt ?? null,
      attendance: m.attendance ? { registeredAttended: m.attendance.registeredAttended, noShow: m.attendance.noShow, walkIn: m.attendance.walkIn, recordedAt: m.attendance.recordedAt } : null,
      session: items.get(id) || null };
  });
  return out;
}

export async function exportOrganization(ctx, db = defaultDb) {
  if (!isStructureAdmin(ctx) || !(await member(ctx, db))) return bad('forbidden', 'Accès refusé.', 403);
  const s = await db.query.Structure.findFirst({ where: eq(Structure.id, ctx.structureId) });
  if (!s) return bad('not_found', 'Structure introuvable.', 404);
  const sid = ctx.structureId;
  const team = await db.select({ email: ProUser.email, role: ProUser.role, status: ProUser.status, createdAt: ProUser.createdAt,
    notificationEmailEnabled: ProUser.notificationEmailEnabled, notificationPrefs: ProUser.notificationPrefs }).from(ProUser).where(eq(ProUser.structureId, ctx.structureId));
  const rows = async (q) => (await db.execute(q)).rows;
  const services = await rows(sql`SELECT name, "durationMinutes", "bufferBeforeMinutes", "bufferAfterMinutes", modes, "isActive", "guestBookable", "createdAt", "updatedAt" FROM "ProRdvService" WHERE "structureId" = ${sid} ORDER BY name`);
  const [bookingSettings = null] = await rows(sql`SELECT "isPublished", "publishedAt", "allowGuestBooking", "contactEmail", "contactPhone", "updatedAt" FROM "StructureRdvSettings" WHERE "structureId" = ${sid}`);
  const openingHours = await rows(sql`SELECT weekday, "startTime", "endTime", timezone, modes, "isActive" FROM "ProAvailabilityRule" WHERE "structureId" = ${sid} ORDER BY weekday, "startTime"`);
  // a closure of the whole structure keeps its reason (« fermeture annuelle »); a member's absence is exported with its dates only
  const absences = await rows(sql`SELECT CASE WHEN t."proUserId" IS NULL THEN 'structure' ELSE 'member' END AS scope, u.email AS member, t."startAt", t."endAt",
      CASE WHEN t."proUserId" IS NULL THEN t.reason END AS reason, t."createdAt"
    FROM "ProTimeOff" t LEFT JOIN "ProUser" u ON u.id = t."proUserId" AND u."structureId" = t."structureId" WHERE t."structureId" = ${sid} ORDER BY t."startAt"`);
  const selections = (await rows(sql`SELECT b.id, u.email AS owner, b.status, b."needCodes", b.items, b."caseId", b."sharedAt", b."createdAt", b."updatedAt" FROM "ProOrientationBasket" b
    LEFT JOIN "ProUser" u ON u.id = b."ownerProUserId" AND u."structureId" = b."structureId" WHERE b."structureId" = ${sid} ORDER BY b."createdAt"`)).map((b) => ({ id: b.id, owner: b.owner, status: b.status, needCodes: b.needCodes || [],
    items: (Array.isArray(b.items) ? b.items : []).map((i) => ({ kind: i.kind, refId: i.refId, followUp: i.followUp, addedAt: i.addedAt })), linkedToCase: Boolean(b.caseId), sharedAt: b.sharedAt, createdAt: b.createdAt, updatedAt: b.updatedAt }));
  const journalTotal = Number((await rows(sql`SELECT count(*)::int AS n FROM "AuditLog" WHERE details->>'structureId' = ${sid}`))[0]?.n || 0);
  const journal = (await rows(sql`SELECT a.action, a."timestamp" AS at, u.email AS actor, a.details FROM "AuditLog" a LEFT JOIN "ProUser" u ON u.id = a.actor_id AND u."structureId" = ${sid}
    WHERE a.details->>'structureId' = ${sid} ORDER BY a."timestamp" DESC LIMIT ${EXPORT_JOURNAL_LIMIT}`)).map((j) => ({ action: j.action, at: j.at, actor: j.actor || null, details: journalDetails(j.details) }));
  const proposals = await db.select().from(StructureProposal).where(eq(StructureProposal.structureId, ctx.structureId)).orderBy(desc(StructureProposal.createdAt));
  const counts = (await db.execute(sql`SELECT
      (SELECT count(*)::int FROM "ProCase" WHERE "structureId" = ${ctx.structureId}) AS cases,
      (SELECT count(*)::int FROM "ProCase" WHERE "structureId" = ${ctx.structureId} AND status = 'CLOSED') AS "casesClosed",
      (SELECT count(*)::int FROM "Referral" WHERE "fromStructureId" = ${ctx.structureId}) AS "referralsSent",
      (SELECT count(*)::int FROM "Referral" WHERE "toStructureId" = ${ctx.structureId}) AS "referralsReceived"`)).rows[0] || {};
  const role3 = await role3Export(sid, db);   // R12 T4
  return { ok: true, export: { generatedAt: new Date().toISOString(), structure: pick(s), team, proposals: proposals.map(viewProposal), activity: counts,
    services, bookingSettings, openingHours, absences, selections, ...role3, journal, journalTotal, journalTruncated: journalTotal > journal.length,
    note: 'Export des données de la structure : fiche, équipe et préférences de notification, propositions, services de rendez-vous, réglages et horaires, absences (dates ; le motif d’une absence individuelle n’est pas exporté), sélections d’orientation (références et codes, sans le libellé ni les raisons), organisation interne (unités, rattachements et fonctions avec leurs dates), compteurs d’accueil, actions collectives (fiches et comptages, sans participant), attribution des rendez-vous (règles, capacités, horaires des membres, traces d’attribution, ressources), exports Pilotage figés, préférences des espaces de travail, journal de la structure. Les dossiers des personnes accompagnées n’y figurent pas (ils appartiennent aux personnes). Fermeture de l’espace et effacement des données de la structure : demande depuis « Ma structure », examinée par ADA ; l’effacement intervient au plus tôt 30 jours après la demande, sauf effacement immédiat demandé par l’administrateur·rice qui l’a demandée.' } };
}

/** ADA review queue (any admin may read; deciding requires the MFA admin session — checked by the handler). */
export async function reviewQueue(db = defaultDb, { status = 'PENDING' } = {}) {
  const rows = await db.select({ p: StructureProposal, nom: Structure.nom }).from(StructureProposal).innerJoin(Structure, eq(Structure.id, StructureProposal.structureId))
    .where(eq(StructureProposal.status, ['PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN'].includes(status) ? status : 'PENDING')).orderBy(StructureProposal.createdAt).limit(200);
  return { ok: true, proposals: rows.map(({ p, nom }) => ({ ...viewProposal(p), structureId: p.structureId, structureNom: nom })) };
}

/**
 * D-5 is never bypassed by a review: accepting needs an https source on the official allow-list (the value is checked against it), it never touches
 * verification_status / launch_eligible / publication_hold / date_verification (a corrected fact is not a renewed verification), and a geography change withdraws
 * territory_verified unless the reviewer confirms the territory explicitly — publication stays derived by api/lib/publicVisibility.js.
 */
export async function decide(id, decision, note, reviewer, db = defaultDb, evidence = {}) {
  try {
    const out = await decideOnce(id, decision, note, reviewer, db, evidence);
    if (!out?.ok || !out.notice) return out;
    // A10: the decision is committed — the structure's administrators and the author are told (in-app; e-mail per their « structure » preference). The notice
    // says a proposal was decided and which way (kind), never the value or the reviewer's note: those are read in « Ma structure ».
    const { notice, ...result } = out;
    try {
      const { notify } = await import('./pro-notifications.js');
      await notify({ structureId: notice.structureId, to: 'admins', also: notice.proposedBy ? [notice.proposedBy] : [], type: 'structure_proposal_decided',
        message: notice.kind === 'ACCEPTED' ? 'Votre proposition de modification a été acceptée.' : 'Votre proposition de modification a été refusée. Le motif est indiqué dans « Ma structure ».',
        metadata: { proposalId: notice.proposalId, kind: notice.kind } }, { db });
    } catch { /* notices are best effort: the decision stands */ }
    return result;
  }
  catch (e) { if (e?.stale) return bad('changed_since_proposal', 'La fiche a changé depuis cette proposition : la valeur « actuelle » affichée n’est plus celle de la fiche. Refusez la proposition (la structure pourra la refaire).', 409); throw e; }
}

async function decideOnce(id, decision, note, reviewer, db, evidence) {
  const d = String(decision || '').toUpperCase();
  if (!['ACCEPT', 'REJECT'].includes(d)) return bad('invalid_decision', 'Décision invalide.');
  const reviewNote = String(note || '').trim().slice(0, 1000) || null;
  if (d === 'REJECT' && !reviewNote) return bad('note_required', 'Indiquez le motif du refus (il sera visible par la structure).');
  const sourceUrl = String(evidence?.sourceUrl || '').trim();
  if (d === 'ACCEPT' && !evidenceUrlAllowed(sourceUrl)) return bad('source_required', 'Indiquez la source officielle (https, domaine autorisé) qui confirme cette information.');
  return db.transaction(async (tx) => {
    const [p] = await tx.update(StructureProposal).set({ status: d === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED', reviewedBy: reviewer, reviewedAt: new Date(), reviewNote, reviewSourceUrl: d === 'ACCEPT' ? sourceUrl : null })
      .where(and(eq(StructureProposal.id, String(id || '')), eq(StructureProposal.status, 'PENDING'))).returning();
    if (!p) return bad('not_found', 'Proposition introuvable ou déjà traitée.', 404);
    if (d === 'ACCEPT') {
      // owner LAB audit: the reviewer compared the proposal with the value captured when it was made; if the record changed since (another accepted proposal,
      // a catalogue edit, an ingestion), accepting would overwrite a value nobody compared: refused (the transaction rolls the decision back)
      const [live] = await tx.select().from(Structure).where(eq(Structure.id, p.structureId)).for('update');
      if (!live || currentValue(live, p.field) !== p.previousValue) {
        throw Object.assign(new Error('stale proposal'), { stale: true });
      }
      const column = COLUMN[p.field] || p.field;
      const value = p.field === 'service_area' ? p.proposedValue.split(',') : p.field === 'accessibilite_pmr' ? p.proposedValue === 'true' : p.proposedValue;
      const territory = GEOGRAPHY_FIELDS.includes(p.field) && evidence?.territoryConfirmed !== true ? { territory_verified: false } : {};
      await snapshotRow(tx, 'structure', p.structureId, `before accepted proposal ${p.id}`, reviewer);   // PKG-5 / A07
      await tx.update(Structure).set({ [column]: value, updatedBy: reviewer, ...territory }).where(eq(Structure.id, p.structureId));
    }
    // PKG-11 audit: every decision is in the audit log (search and export), not only in the proposal row
    await tx.insert(AuditLog).values({ action: d === 'ACCEPT' ? 'STRUCTURE_PROPOSAL_ACCEPTED' : 'STRUCTURE_PROPOSAL_REJECTED', actor: reviewer, actor_id: reviewer, entity: 'Structure', entity_id: p.structureId,
      details: { proposalId: p.id, field: p.field, sourceUrl: d === 'ACCEPT' ? sourceUrl : null } });
    return { ok: true, proposal: viewProposal(p), notice: { structureId: p.structureId, proposedBy: p.proposedByProUserId || null, proposalId: p.id, kind: p.status } };
  });
}
