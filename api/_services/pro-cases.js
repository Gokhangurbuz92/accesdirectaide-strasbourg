// @ts-nocheck
/**
 * PKG-4 / R03 R06 R07 R08 R11 R12 — ADA Pro case work inside ONE organization.
 * A case exists only while the organization holds the citizen's grant on the dossier (the citizen decides; membership alone opens nothing). Inside the organization an
 * unassigned case is the triage queue; an assigned case is opened by its assignee and the organization's administrators only (share-access caseAccessSql — the SAME rule
 * protects the dossier, files, messages, exports). Every check is a SQL predicate evaluated with the read or inside the UPDATE (no check-then-act race).
 * Internal notes never leave the organization; citizen-visible notes and the outcome summary are the only texts the person sees. History is append-only.
 */
import crypto from 'node:crypto';
import { referentForCase } from './dossier-referent.js';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { openText, sealText } from '../lib/data-keys.js';
import { ProCase, ProCaseEvent, ProCaseNote, ProUser } from '../../src/db/schema.js';
import { activeMemberSql, caseRecordAccessSql, referralGrantLapsedSql } from '../_utils/share-access.js';
import { CLOSURE_OF_LEGACY, caseKindOf, episodesOf, insertEpisode, recordClosureOutcomes } from './casework.js';
import { handoverTasksForDeparture } from './casework-tasks.js';
import { syncQueue } from './pro-case-queue.js';
import { MEMBER_LABEL_SQL } from '../_utils/member-label.js';
import { caseworkSchemaInstalled } from '../_utils/schema-features.js';   // R11: the code runs before 0066 is applied (Production): every 0066 read is guarded
import { NARRATIVE_AT_HDS, NARRATIVE_AT_HDS_MESSAGE, NARRATIVE_REFUSED, NARRATIVE_REFUSED_MESSAGE, narrativeState } from './casework-narrative.js';
import { restrictedDossierSql } from './processing-restriction.js';
import { proProtectedRecords, protectedRecordsRefusal } from './pro-protected-records.js';   // R46: notes behind the protected-records interface (HDS-ready)

export const CASE_STATUSES = ['NEW', 'IN_PROGRESS', 'WAITING_CITIZEN', 'WAITING_PARTNER', 'REFERRED', 'CLOSED'];
export const OUTCOMES = ['SUPPORT_COMPLETED', 'APPLICATION_FILED', 'INFORMATION_PROVIDED', 'REFERRED_ELSEWHERE', 'CITIZEN_WITHDREW', 'NO_RESPONSE', 'OTHER'];
const OPEN_STATUSES = CASE_STATUSES.filter((s) => s !== 'CLOSED');
const bad = (code, message, status = 400) => ({ ok: false, status, code, message });
const notFound = () => bad('not_found', 'Dossier introuvable.', 404);
export const isAdmin = (ctx) => ['structure_admin', 'STRUCTURE_ADMIN'].includes(String(ctx.role || ''));

async function event(db, c, ctx, kind, fromValue = null, toValue = null) {
  await db.insert(ProCaseEvent).values({ caseId: c.id, structureId: c.structureId, actorProUserId: ctx?.userId || null, kind, fromValue, toValue });
}

/** Open (or find) the organization's case on a dossier it holds a grant for. Idempotent. */
export async function ensureCase(dossierId, ctx, db = defaultDb) {
  const [granted] = (await db.execute(sql`SELECT 1 AS ok WHERE EXISTS (SELECT 1 FROM "SharedDossierGrant" g WHERE g."sharedDiagnosticId" = ${dossierId} AND g."structureId" = ${ctx.structureId} AND g."revokedAt" IS NULL AND NOT ${referralGrantLapsedSql('g')}) AND ${activeMemberSql(ctx)}`)).rows;
  if (!granted) return null;
  const rows = await db.insert(ProCase).values({ sharedDiagnosticId: dossierId, structureId: ctx.structureId }).onConflictDoNothing({ target: [ProCase.sharedDiagnosticId, ProCase.structureId] }).returning();
  if (rows.length) { await event(db, rows[0], ctx, 'OPENED', null, 'NEW'); return rows[0]; }
  const [c] = await db.select().from(ProCase).where(and(eq(ProCase.sharedDiagnosticId, dossierId), eq(ProCase.structureId, ctx.structureId))).limit(1);
  return c || null;
}

// AUD-410: syncQueue lives in pro-case-queue.js (also called by the R11 caseload views and the desk); re-exported for the existing callers
export { syncQueue };

/** The organization's work queue (R18: a dossier under a restriction of processing, RGPD art. 18, is neither listed nor counted — it cannot be opened either). scope: 'mine' | 'unassigned' | 'all' (all = administrators). Metadata only — no dossier content, no note text. */
export async function listQueue(ctx, { scope = 'mine' } = {}, db = defaultDb) {
  const member = (await db.execute(sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`)).rows.length > 0;
  if (!member) return bad('forbidden', 'Accès refusé.', 403);
  await syncQueue(ctx, db);
  const scopeSql = scope === 'unassigned' ? sql`c."assigneeProUserId" IS NULL`
    : scope === 'all' && isAdmin(ctx) ? sql`TRUE`
      : sql`c."assigneeProUserId" = ${ctx.userId}`;
  // R11 phase B: the case RECORD rule (a shared dossier, or the organisation's case anchor of a person met at an appointment); AUD-009: each row says its
  // kind — a case without any episode is a request in TRIAGE, never an accepted accompaniment
  const rows = (await db.execute(sql`SELECT c.id, c."sharedDiagnosticId" AS "dossierId", c.status, c.outcome, c."assigneeProUserId" AS "assigneeId", u.email AS "assigneeEmail", c."openedAt", c."updatedAt", c."closedAt",
      (SELECT count(*)::int FROM "Referral" r WHERE r."fromCaseId" = c.id AND r.status NOT IN ('CANCELLED', 'CLOSED', 'EXPIRED')) AS "openReferrals",
      ${(await caseworkSchemaInstalled(db)) ? sql`(SELECT e.kind FROM "ProCaseEpisode" e WHERE e."caseId" = c.id ORDER BY (e.status IN ('PROPOSED', 'ACTIVE', 'PAUSED')) DESC, e.sequence DESC LIMIT 1)` : sql`NULL::text`} AS "episodeKind"
    FROM "ProCase" c LEFT JOIN "ProUser" u ON u.id = c."assigneeProUserId"
    WHERE c."structureId" = ${ctx.structureId} AND ${scopeSql} AND ${caseRecordAccessSql(sql`c."sharedDiagnosticId"`, ctx)} AND NOT ${restrictedDossierSql(sql`c."sharedDiagnosticId"`)}
    ORDER BY (c.status = 'CLOSED'), c."updatedAt" DESC LIMIT 200`)).rows.map((r) => ({ ...r, kind: r.episodeKind || 'TRIAGE', episodeKind: undefined }));
  const [{ mine, unassigned }] = (await db.execute(sql`SELECT count(*) FILTER (WHERE c."assigneeProUserId" = ${ctx.userId} AND c.status <> 'CLOSED')::int AS mine,
      count(*) FILTER (WHERE c."assigneeProUserId" IS NULL AND c.status <> 'CLOSED')::int AS unassigned
    FROM "ProCase" c WHERE c."structureId" = ${ctx.structureId} AND ${caseRecordAccessSql(sql`c."sharedDiagnosticId"`, { ...ctx, role: 'STRUCTURE_ADMIN' })} AND NOT ${restrictedDossierSql(sql`c."sharedDiagnosticId"`)}`)).rows;
  return { ok: true, status: 200, scope: scope === 'all' && !isAdmin(ctx) ? 'mine' : scope, cases: rows, counts: { mine, unassigned } };
}

/** A case the caller may open (grant + active member + assignment rule), else null. */
async function openCase(id, ctx, db) {
  const [c] = await db.select().from(ProCase).where(and(eq(ProCase.id, String(id || '')), eq(ProCase.structureId, ctx.structureId))).limit(1);
  if (!c) return null;
  const [ok] = (await db.execute(sql`SELECT 1 AS ok WHERE ${caseRecordAccessSql(c.sharedDiagnosticId, ctx)}`)).rows;
  return ok ? c : null;
}

/**
 * G10 — the closing message written FOR the person (ProCase.outcomeCitizenSummary) is sealed at rest like the case notes (purpose « case-note », context
 * « case:<id> »; before: stored in clear). A value written before this change (not « v2: ») is read as it is.
 */
const summaryCtx = (caseId) => ({ purpose: 'case-note', context: `case:${caseId}` });
export const sealCaseSummary = (caseId, text) => (text ? sealText(text, summaryCtx(caseId)) : null);
export const openCaseSummary = (caseId, stored) => (!stored ? null : String(stored).startsWith('v2:') ? openText(String(stored), summaryCtx(caseId)) : String(stored));

export async function getCase(id, ctx, db = defaultDb, env = process.env) {
  const mode = narrativeState(env).mode;
  // R11 phase B: deployed, the notes live at the HDS service (the browser reads them with a case ticket); the LAB keeps the sealed rows
  if (mode !== 'hds' && !proProtectedRecords.state().ok) return protectedRecordsRefusal();
  const c = await openCase(id, ctx, db);
  if (!c) return notFound();
  const events = await db.select({ kind: ProCaseEvent.kind, fromValue: ProCaseEvent.fromValue, toValue: ProCaseEvent.toValue, at: ProCaseEvent.createdAt, actorId: ProCaseEvent.actorProUserId })
    .from(ProCaseEvent).where(eq(ProCaseEvent.caseId, c.id)).orderBy(desc(ProCaseEvent.createdAt)).limit(200);
  const notes = mode === 'hds' ? [] : await db.select().from(ProCaseNote).where(eq(ProCaseNote.caseId, c.id)).orderBy(desc(ProCaseNote.createdAt)).limit(200);
  // M12: an addendum names the note it completes (ProCaseEvent fromValue = that note's id, toValue ADDENDUM:<id of the addendum>)
  const addenda = new Map(events.filter((e) => /^ADDENDUM:/.test(String(e.toValue || ''))).map((e) => [String(e.toValue).slice(9), e.fromValue]));
  const kind = caseKindOf((await caseworkSchemaInstalled(db)) ? await episodesOf(c.id, db) : []);
  // 02/12/2026: members are named by their display name or « Membre xxxx » (MEMBER_LABEL_SQL), never by their login e-mail
  const members = (await db.execute(sql`SELECT u.id, u.role, ${MEMBER_LABEL_SQL} AS label FROM "ProUser" u LEFT JOIN "ProProfile" p ON p."proUserId" = u.id
    WHERE u."structureId" = ${ctx.structureId} AND u.status = 'active' AND upper(u.role) IN ('PRO', 'STRUCTURE_ADMIN') ORDER BY label, u.id`)).rows;
  const found = members.find((m) => m.id === c.assigneeProUserId);
  const assignee = found ? { id: found.id, label: found.label, active: true } : c.assigneeProUserId ? { id: c.assigneeProUserId, label: null, active: false } : null;
  return { ok: true, status: 200, narrative: mode, case: { id: c.id, dossierId: c.sharedDiagnosticId, status: c.status, outcome: c.outcome, outcomeCitizenSummary: mode === 'hds' ? null : openCaseSummary(c.id, c.outcomeCitizenSummary), openedAt: c.openedAt, closedAt: c.closedAt, assignee, kind },
    notes: notes.map((n) => ({ id: n.id, visibility: n.visibility, body: proProtectedRecords.openCaseNote(c.id, n.bodyEncrypted), authorId: n.authorProUserId, mentions: n.mentions, at: n.createdAt, addendumOf: addenda.get(n.id) || null })),
    events, members: members.map((m) => ({ id: m.id, label: m.label, role: m.role })), canAssignOthers: isAdmin(ctx),
    // M2 / G5: the contact person the PERSON agreed to (a name and an organization) — shown because the caller already holds access; the record itself opens nothing
    referent: await referentForCase(c.sharedDiagnosticId, ctx, db) };
}

/**
 * Assign / reassign / hand over. Administrators assign any active member of the organization (or nobody = back to the queue); a professional takes an UNASSIGNED case
 * for themself, or hands their own case to a colleague. The target must be an active member of the same organization (checked in the UPDATE).
 */
export async function assign(id, targetUserId, ctx, db = defaultDb) {
  const c = await openCase(id, ctx, db);
  if (!c) return notFound();
  if (c.status === 'CLOSED') return bad('CASE_CLOSED', 'Ce dossier est clôturé.', 409);
  const target = targetUserId ? String(targetUserId) : null;
  if (!isAdmin(ctx)) {
    const taking = target === ctx.userId && c.assigneeProUserId === null;
    const handing = c.assigneeProUserId === ctx.userId && target !== null;
    if (!taking && !handing) return bad('forbidden', 'Seul un responsable de la structure peut attribuer ce dossier à quelqu’un d’autre.', 403);
  }
  if (target) {
    const [ok] = (await db.execute(sql`SELECT 1 AS ok FROM "ProUser" WHERE id = ${target} AND "structureId" = ${ctx.structureId} AND status = 'active' AND upper(role) IN ('PRO', 'STRUCTURE_ADMIN')`)).rows;
    if (!ok) return bad('INVALID_ASSIGNEE', 'La personne choisie n’est pas un membre actif de la structure.', 400);
  }
  const rows = await db.update(ProCase).set({ assigneeProUserId: target, status: c.status === 'NEW' && target ? 'IN_PROGRESS' : c.status })
    .where(and(eq(ProCase.id, c.id), c.assigneeProUserId === null ? sql`${ProCase.assigneeProUserId} IS NULL` : eq(ProCase.assigneeProUserId, c.assigneeProUserId))).returning();
  if (!rows.length) return bad('CONFLICT', 'Ce dossier vient d’être attribué par quelqu’un d’autre. Rechargez la page.', 409);
  await event(db, c, ctx, !target ? 'UNASSIGNED' : c.assigneeProUserId ? 'HANDOVER' : 'ASSIGNED', c.assigneeProUserId, target);
  if (target && target !== ctx.userId) await notify(db, target, ctx.structureId, 'case_assigned', 'Un dossier vous a été attribué', 'Un dossier vous a été attribué dans votre file.', { caseId: c.id });
  return { ok: true, status: 200, case: { id: c.id, assigneeId: target, status: rows[0].status } };
}

export async function setStatus(id, status, ctx, db = defaultDb) {
  if (!OPEN_STATUSES.includes(status)) return bad('INVALID_STATUS', 'Statut inconnu (pour clôturer, indiquez un résultat).');
  const c = await openCase(id, ctx, db);
  if (!c) return notFound();
  if (c.status === 'CLOSED') return bad('CASE_CLOSED', 'Ce dossier est clôturé : rouvrez-le d’abord.', 409);
  if (c.status === status) return { ok: true, status: 200, case: { id: c.id, status } };
  const rows = await db.update(ProCase).set({ status }).where(and(eq(ProCase.id, c.id), eq(ProCase.status, c.status))).returning();
  if (!rows.length) return bad('CONFLICT', 'Le dossier a changé entre-temps. Rechargez la page.', 409);
  await event(db, c, ctx, 'STATUS', c.status, status);
  return { ok: true, status: 200, case: { id: c.id, status } };
}

export async function addNote(id, input, ctx, db = defaultDb, env = process.env) {
  const visibility = input?.visibility === 'CITIZEN' ? 'CITIZEN' : input?.visibility === 'INTERNAL' ? 'INTERNAL' : null;
  const body = String(input?.body || '').trim();
  if (!visibility) return bad('INVALID_VISIBILITY', 'Précisez si la note est interne à l’équipe ou visible par la personne.');
  const mode = narrativeState(env).mode;
  // R11 phase B: deployed (HDS mode) the note text never comes here — the browser stores it at the HDS service under the reference returned below
  if (mode === 'hds' && body) return bad(NARRATIVE_AT_HDS, NARRATIVE_AT_HDS_MESSAGE, 422);
  if (mode !== 'hds' && (body.length < 2 || body.length > 4000)) return bad('INVALID_BODY', 'La note doit faire 2 à 4000 caractères.');
  if (mode !== 'hds' && !proProtectedRecords.state().ok) return protectedRecordsRefusal();
  const addendumOf = input?.addendumOf ? String(input.addendumOf) : null;
  const c = await openCase(id, ctx, db);
  if (!c) return notFound();
  // R12 (R06): a closed case takes no new note (its record is final; reopen it first) — before, notes could still be added, including notes shown to the person
  if (c.status === 'CLOSED') return bad('CASE_CLOSED', 'Ce dossier est clôturé : rouvrez-le pour ajouter une note.', 409);
  const wanted = [...new Set(Array.isArray(input?.mentions) ? input.mentions.map(String) : [])].slice(0, 10);
  const mentions = wanted.length ? (await db.select({ id: ProUser.id }).from(ProUser).where(and(inArray(ProUser.id, wanted), eq(ProUser.structureId, ctx.structureId), eq(ProUser.status, 'active')))).map((r) => r.id) : [];
  if (mentions.length !== wanted.length) return bad('INVALID_MENTION', 'Vous ne pouvez mentionner que des membres actifs de votre structure.');
  // M12: a correction is an ADDENDUM (a new note naming the one it completes); a note is never edited or silently replaced
  if (addendumOf && !(await db.select({ id: ProCaseNote.id }).from(ProCaseNote).where(and(eq(ProCaseNote.id, addendumOf), eq(ProCaseNote.caseId, c.id))).limit(1)).length) return bad('INVALID_ADDENDUM', 'La note à compléter est introuvable sur ce dossier.');
  if (mode === 'hds') {
    const ref = crypto.randomUUID();
    await event(db, c, ctx, visibility === 'CITIZEN' ? 'NOTE_CITIZEN' : 'NOTE_INTERNAL', addendumOf, `HDS:${ref}`);
    return { ok: true, status: 201, note: { id: ref, visibility }, narrativeRef: `note:${ref}`, narrative: 'hds' };
  }
  const [n] = await db.insert(ProCaseNote).values({ caseId: c.id, structureId: c.structureId, authorProUserId: ctx.userId, visibility, mentions,
    bodyEncrypted: proProtectedRecords.sealCaseNote(c.id, body) }).returning();
  await event(db, c, ctx, visibility === 'CITIZEN' ? 'NOTE_CITIZEN' : 'NOTE_INTERNAL', addendumOf, addendumOf ? `ADDENDUM:${n.id}` : null);
  for (const m of mentions) if (m !== ctx.userId) await notify(db, m, ctx.structureId, 'case_mention', 'Vous êtes mentionné·e sur un dossier', 'Un membre de votre équipe vous a mentionné·e dans une note.', { caseId: c.id });
  return { ok: true, status: 201, note: { id: n.id, visibility, at: n.createdAt } };
}

export async function close(id, input, ctx, db = defaultDb, env = process.env) {
  const outcome = String(input?.outcome || '');
  const summary = String(input?.citizenSummary || '').trim();
  if (!OUTCOMES.includes(outcome)) return bad('INVALID_OUTCOME', 'Choisissez le résultat de l’accompagnement.');
  if (summary.length > 1000) return bad('INVALID_SUMMARY', 'Le message à la personne fait 1000 caractères au plus.');
  const narrativeMode = narrativeState(env).mode;
  if (summary && narrativeMode === 'hds') return bad(NARRATIVE_AT_HDS, NARRATIVE_AT_HDS_MESSAGE, 422);
  // R11 opening review (G-CODE-1): deployed without the ready gateway / ported module (« refused »), a closing message is never sealed into Neon instead
  if (summary && narrativeMode === 'refused') return bad(NARRATIVE_REFUSED, NARRATIVE_REFUSED_MESSAGE, 503);
  return db.transaction(async (tx) => {
    const c = await openCase(id, ctx, tx);
    if (!c) return notFound();
    const rows = await tx.update(ProCase).set({ status: 'CLOSED', outcome, outcomeCitizenSummary: sealCaseSummary(c.id, summary), closedAt: new Date() }).where(and(eq(ProCase.id, c.id), sql`${ProCase.status} <> 'CLOSED'`)).returning();
    if (!rows.length) return bad('CASE_CLOSED', 'Ce dossier est déjà clôturé.', 409);
    await event(tx, c, ctx, 'OUTCOME', null, outcome);
    await event(tx, c, ctx, 'CLOSED', c.status, 'CLOSED');
    // R11 phase B: the live episodes end with the case (coded reason + per-goal outcomes, UNKNOWN written explicitly), so the case and its episodes agree
    const reason = CLOSURE_OF_LEGACY[outcome] || 'OTHER';
    for (const e of ((await caseworkSchemaInstalled(tx)) ? await episodesOf(c.id, tx) : []).filter((x) => ['PROPOSED', 'ACTIVE', 'PAUSED'].includes(x.status))) {
      const done = (await tx.execute(sql`UPDATE "ProCaseEpisode" SET status = 'CLOSED', "closedAt" = NOW(), "closureReasonCode" = ${reason}, "updatedAt" = NOW() WHERE id = ${e.id} AND status <> 'CLOSED' RETURNING id`)).rows;
      if (!done.length) continue;
      await event(tx, c, ctx, 'EPISODE_CLOSED', e.kind, reason);
      await recordClosureOutcomes(tx, c, e, reason, new Map(), ctx.userId);
    }
    return { ok: true, status: 200, case: { id: c.id, status: 'CLOSED', outcome } };
  });
}

/**
 * AUD-007 (R11 phase B) — reopening never erases what the closure said: the outcome stays in the history (OUTCOME event + the closed episode's
 * CLOSURE_REASON observation), the closing message written for the person is kept as a CITIZEN note dated at the reopening (same seal context), and the
 * reopening is a NEW episode pointing at the last closed one (a proposal again when its kind needs the person's acceptance).
 */
export async function reopen(id, ctx, db = defaultDb) {
  return db.transaction(async (tx) => {
    const c = await openCase(id, ctx, tx);
    if (!c) return notFound();
    const rows = await tx.update(ProCase).set({ status: 'IN_PROGRESS', closedAt: null, outcome: null, outcomeCitizenSummary: null }).where(and(eq(ProCase.id, c.id), eq(ProCase.status, 'CLOSED'))).returning();
    if (!rows.length) return bad('NOT_CLOSED', 'Ce dossier n’est pas clôturé.', 409);
    if (c.outcomeCitizenSummary) await tx.insert(ProCaseNote).values({ caseId: c.id, structureId: c.structureId, authorProUserId: null, visibility: 'CITIZEN', mentions: [], bodyEncrypted: c.outcomeCitizenSummary });
    await event(tx, c, ctx, 'REOPENED', 'CLOSED', 'IN_PROGRESS');
    const last = ((await caseworkSchemaInstalled(tx)) ? await episodesOf(c.id, tx) : []).filter((e) => e.status === 'CLOSED').sort((a, b) => b.sequence - a.sequence)[0];
    let episode = null;
    if (last) {
      const kind = last.kind === 'ONE_OFF' ? 'FOLLOW_UP' : last.kind;
      const out = await insertEpisode(tx, c, ctx, { kind, status: ['FOLLOW_UP', 'ONGOING'].includes(kind) ? 'PROPOSED' : 'ACTIVE', previousEpisodeId: last.id });
      episode = { id: out.episode.id, kind: out.episode.kind, status: out.episode.status };
    }
    return { ok: true, status: 200, case: { id: c.id, status: 'IN_PROGRESS' }, episode };
  });
}

/**
 * R12 → AUD-006 (R11 phase B, owner programme 01/12/2026, directive 02 §5 « Do not automatically transfer confidential case files merely because an employee
 * is replaced »): the departure of a member NO LONGER moves their cases to a successor. Their access ends with the account (the per-request membership
 * check), each open case they held gets ONE hand-over task for the manager doing the departure (casework-tasks.js, idempotent), the cases stay visible to
 * the administrators in « À attribuer » and are reassigned explicitly — the person's agreement is asked again for a new named contact (référent).
 * `successorUserId` is kept in the signature for the callers (appointments and pending referral proposals still follow it). Returns the number of
 * hand-over tasks created.
 */
export async function handOverAll(leavingUserId, successorUserId, ctx, db = defaultDb, { notice = true } = {}) {
  // before 0066 (no task table): nothing is transferred either; the cases stay visible to the administrators (« Tous ») for an explicit reassignment
  const created = (await caseworkSchemaInstalled(db)) ? await handoverTasksForDeparture(leavingUserId, ctx, db) : 0;
  if (notice && created) await handoverNotice(ctx.userId, ctx.structureId, created);
  return created;
}
/** The successor's notice — sent after the hand-over is committed (inside a transaction, pass { notice: false } and call this after COMMIT). */
export async function handoverNotice(managerUserId, structureId, count) {
  if (managerUserId && count) await notify(defaultDb, managerUserId, structureId, 'case_handover', 'Des dossiers attendent une reprise', `${count} dossier(s) attendent une décision de reprise après le départ d’un membre de l’équipe (voir « Tâches & suivi »).`, {});
}

/** What the CITIZEN sees of the follow-ups on their own dossier: organization, status, outcome summary and the notes written FOR them. Never internal notes. */
export async function citizenFollowUps(ownerCitizenId, dossierId, db = defaultDb) {
  const rows = (await db.execute(sql`SELECT c.id, c.status, c.outcome, c."outcomeCitizenSummary" AS summary, c."openedAt", c."closedAt", s.nom AS organization
    FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" JOIN "Structure" s ON s.id = c."structureId"
    WHERE c."sharedDiagnosticId" = ${dossierId} AND d."ownerCitizenId" = ${ownerCitizenId} ORDER BY c."openedAt" DESC`)).rows;
  const out = [];
  const readable = proProtectedRecords.state().ok;   // R46: without the protected store the person still sees status and summary; notes are withheld, never shown sealed
  for (const r of rows) {
    const notes = !readable ? [] : await db.select().from(ProCaseNote).where(and(eq(ProCaseNote.caseId, r.id), eq(ProCaseNote.visibility, 'CITIZEN'))).orderBy(desc(ProCaseNote.createdAt)).limit(50);
    out.push({ organization: r.organization, status: r.status, outcome: r.outcome, summary: openCaseSummary(r.id, r.summary), openedAt: r.openedAt, closedAt: r.closedAt,
      notes: notes.map((n) => ({ body: proProtectedRecords.openCaseNote(r.id, n.bodyEncrypted), at: n.createdAt })) });
  }
  return out;
}

/** PKG-4 / R20: one member, through the catalogue (in-app always; e-mail per preference; honest delivery record). */
async function notify(db, userId, structureId, type, title, message, metadata) {
  try { const { notify: send } = await import('./pro-notifications.js'); await send({ structureId, to: [userId], type, title, message, metadata }); } catch { /* notices are best effort */ }
}
