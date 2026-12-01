// @ts-nocheck
/**
 * R11 phase B — the sections of the case dossier (directive 01 §4; D1-§4-08 … D1-§4-31; directive 03 M06, M11, M12, §7.1, §7.2, §7.4):
 *   - Évaluation & plan: versioned goals (ProCaseGoal, append-only: every change is a new version; the person's agreement and comment are kept);
 *     deterministic progress by status, never a score;
 *   - Rendez-vous & interventions: the intervention log (ProCaseContact, append-only; a correction is an addendum row pointing at the original);
 *     bookings (ProCaseAppointmentLink) are counted apart from contacts held;
 *   - Démarches / droits: links to ADA's catalogue ids (Aide, Demarche) with a MANUAL external status observed by the professional (OutcomeObservation
 *     APPLICATION / OFFICIAL_RESPONSE, source PROFESSIONAL or OFFICIAL) — ADA never submits anything and never reads a personal portal;
 *   - Coordination (existing referrals, read only), Documents (ProCaseDocument list; the dossier's files stay in the vault / shared dossier),
 *     Notes (pro-cases.js; addenda instead of edits), Bilan / fin (casework.js closeEpisode), Historique & accès (one timeline);
 *   - data-quality suggestions (M11) that never block help; corrections (M12) as addenda with a coded reason, never an invisible edit.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { CLOSURE_REASONS, CODE, GOAL_ACHIEVEMENT, KEY, LIVE_EPISODE_STATUSES, bad, caseEvent, caseKindOf, dateOf, episodesOf, notFound, observe, one, openCaseRecord, publicEpisode, rows } from './casework.js';
import { ATTENDANCE, CHANNELS, PURPOSES } from './casework-intake.js';
import { narrativeColumn, narrativeState, openNarrative, requiredNarrativeColumn } from './casework-narrative.js';
import { decrypt, isV1Text } from '../lib/crypto.js';
import { caseOutcomeSummary } from '../lib/outcome-observations.js';

export const GOAL_STATUSES = Object.freeze(['PROPOSED', 'ACTIVE', 'PAUSED', 'MET', 'PARTIALLY_MET', 'NOT_MET', 'ABANDONED', 'UNKNOWN']);
export const AGREEMENT = Object.freeze(['NOT_ASKED', 'AGREED', 'DISAGREED', 'UNKNOWN']);
/** external status of a démarche, observed and entered by a human (never a simulated submission) */
export const APPLICATION_STATUSES = Object.freeze(['TO_PREPARE', 'DOCUMENTS_MISSING', 'SUBMITTED_BY_PERSON', 'SUBMITTED_WITH_HELP', 'RECEIPT_RECEIVED', 'AWAITING_RESPONSE', 'RENEWAL_DUE', 'APPEAL_IN_PROGRESS', 'ABANDONED', 'UNKNOWN']);
export const OFFICIAL_RESPONSES = Object.freeze(['GRANTED', 'PARTLY_GRANTED', 'REFUSED', 'NO_DECISION_YET', 'UNKNOWN']);
export const CORRECTION_REASONS = Object.freeze(['WRONG_DATE', 'WRONG_CHANNEL', 'WRONG_PERSON_OR_CASE', 'DUPLICATE', 'INACCURATE_SUMMARY', 'WRONG_STATUS', 'OTHER']);
const CATALOGUE = { aide: 'Aide', demarche: 'Demarche' };
/** AUD-108: own keys only (« constructor », « toString » … are not catalogues) @param {string} k */
const catalogueTable = (k) => (Object.prototype.hasOwnProperty.call(CATALOGUE, k) ? CATALOGUE[k] : null);

const firstNameOf = (v) => {
  let s = null;
  if (isV1Text(v)) { try { s = decrypt(v); } catch { s = null; } } else s = v || null;
  if (!s) return null;
  const parts = String(s).trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
};

/** the minimal identity a professional sees of the person of a case: a first name and an initial, from the organisation's own appointment (never in a URL) */
export async function displayNameOf(caseId, db = defaultDb) {
  const a = await one(db, sql`SELECT a."beneficiaryName" FROM "ProCaseAppointmentLink" l JOIN "ProAppointment" a ON a.id = l."appointmentId" WHERE l."caseId" = ${caseId} ORDER BY a."startAt" DESC LIMIT 1`);
  return a ? firstNameOf(a.beneficiaryName) : null;
}

// ───────────── goals (plan)
/** add a goal or a new version of one (status change, revision, citizen agreement recorded by the professional) */
export async function saveGoal(caseId, input, ctx, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const status = String(input?.status || 'PROPOSED');
  if (!GOAL_STATUSES.includes(status)) return bad('INVALID_STATUS', 'Statut d’objectif inconnu.');
  const reason = input?.statusReasonCode ? String(input.statusReasonCode) : null;
  if (reason && !CODE.test(reason)) return bad('INVALID_REASON', 'Motif invalide.');
  if (['PAUSED', 'NOT_MET', 'ABANDONED'].includes(status) && !reason) return bad('REASON_REQUIRED', 'Indiquez pourquoi l’objectif est suspendu, non atteint ou abandonné.');
  const agreement = String(input?.citizenAgreement || 'NOT_ASKED');
  if (!AGREEMENT.includes(agreement)) return bad('INVALID_AGREEMENT', 'Accord de la personne inconnu.');
  const domain = input?.domainCode ? String(input.domainCode) : null;
  if (domain && !/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(domain)) return bad('INVALID_DOMAIN', 'Domaine invalide.');
  const dueAt = dateOf(input?.dueAt, { past: 30, future: 1100 });
  if (dueAt === undefined) return bad('INVALID_DATE', 'Échéance invalide.');
  const label = String(input?.label ?? '').trim();
  if (label.length > 500) return bad('INVALID_LABEL', 'L’objectif fait 500 caractères au plus.');
  return db.transaction(async (tx) => {
    const c = await openCaseRecord(caseId, ctx, tx);
    if (!c) return notFound();
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`casework:case:${c.id}`}, 0))`);
    let goalKey = input?.goalKey ? String(input.goalKey) : null; let version = 1; let prev = null;
    if (goalKey) {
      if (!KEY.test(goalKey)) return bad('INVALID_GOAL', 'Objectif inconnu.');
      prev = await one(tx, sql`SELECT * FROM "ProCaseGoal" WHERE "caseId" = ${c.id} AND "goalKey" = ${goalKey} ORDER BY version DESC LIMIT 1`);
      if (!prev) return bad('INVALID_GOAL', 'Objectif inconnu.');
      if (input?.expectedVersion !== undefined && Number(input.expectedVersion) !== prev.version) return bad('CONFLICT', 'Cet objectif a été modifié entre-temps. Rechargez la page.', 409);
      version = prev.version + 1;
    } else goalKey = crypto.randomUUID();
    let episodeId = input?.episodeId ? String(input.episodeId) : prev?.episodeId || null;
    if (episodeId && !(await one(tx, sql`SELECT 1 AS ok FROM "ProCaseEpisode" WHERE id = ${episodeId} AND "caseId" = ${c.id}`))) return bad('INVALID_EPISODE', 'Accompagnement inconnu.');
    if (!episodeId) episodeId = (await one(tx, sql`SELECT id FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} AND status IN ('PROPOSED', 'ACTIVE', 'PAUSED') ORDER BY sequence DESC LIMIT 1`))?.id || null;
    let labelSealed;
    if (prev && !label) labelSealed = prev.labelSealed;   // a status change keeps the wording (same case context: the sealed value is reused as is)
    else {
      const col = requiredNarrativeColumn(c.id, label, env);
      if (!col.ok) return col;
      labelSealed = col.value;
    }
    const id = crypto.randomUUID();
    await tx.execute(sql`INSERT INTO "ProCaseGoal" (id, "structureId", "caseId", "episodeId", "goalKey", version, "domainCode", "labelSealed", status, "statusReasonCode", "citizenAgreement", "citizenCommentSealed", "dueAt", "authorProUserId")
      VALUES (${id}, ${c.structureId}, ${c.id}, ${episodeId}, ${goalKey}, ${version}, ${domain ?? prev?.domainCode ?? null}, ${labelSealed}, ${status}, ${reason}, ${agreement === 'NOT_ASKED' && prev ? prev.citizenAgreement : agreement},
        ${null}, ${dueAt ?? prev?.dueAt ?? null}, ${ctx.userId})`);
    await caseEvent(tx, c, ctx, 'GOAL_VERSIONED', prev ? prev.status : null, status);
    await tx.execute(sql`UPDATE "ProCase" SET "updatedAt" = NOW() WHERE id = ${c.id}`);
    return { ok: true, status: 201, goal: { goalKey, version, status }, narrativeRef: `goal:${goalKey}:${version}`, narrative: narrativeState(env).mode };
  });
}

/** the plan: the latest version of each goal + its history; progress = counts by status (no score) */
export async function goalsOf(c, env = process.env, db = defaultDb, { citizenOnly = false } = {}) {
  const all = await rows(db, sql`SELECT id, "goalKey", version, "episodeId", "domainCode", "labelSealed", status, "statusReasonCode", "citizenAgreement", "citizenCommentSealed", "dueAt", "createdAt"
    FROM "ProCaseGoal" WHERE "caseId" = ${c.id} ORDER BY "goalKey", version`);
  const byKey = new Map();
  for (const g of all) {
    const label = openNarrative(c.id, g.labelSealed, env); const comment = openNarrative(c.id, g.citizenCommentSealed, env);
    const v = { version: g.version, status: g.status, statusReasonCode: g.statusReasonCode, citizenAgreement: g.citizenAgreement, at: g.createdAt, dueAt: g.dueAt,
      label: label.text, comment: comment.text, ref: `goal:${g.goalKey}:${g.version}`, commentRef: `goalc:${g.goalKey}:${g.version}` };
    const cur = byKey.get(g.goalKey) || { goalKey: g.goalKey, episodeId: g.episodeId, domainCode: g.domainCode, versions: [] };
    cur.versions.push(v); cur.episodeId = g.episodeId; cur.domainCode = g.domainCode;
    byKey.set(g.goalKey, cur);
  }
  const goals = [...byKey.values()].map((g) => {
    const last = g.versions[g.versions.length - 1];
    const lastLabel = [...g.versions].reverse().find((x) => x.label)?.label ?? null;
    const lastComment = [...g.versions].reverse().find((x) => x.comment)?.comment ?? null;
    return { goalKey: g.goalKey, episodeId: g.episodeId, domainCode: g.domainCode, version: last.version, status: last.status, statusReasonCode: last.statusReasonCode,
      citizenAgreement: last.citizenAgreement, dueAt: last.dueAt, label: lastLabel, citizenComment: lastComment, ref: last.ref, history: citizenOnly ? undefined : g.versions };
  });
  const progress = Object.fromEntries(['PROPOSED', 'ACTIVE', 'PAUSED', 'MET', 'PARTIALLY_MET', 'NOT_MET', 'ABANDONED', 'UNKNOWN'].map((s) => [s, goals.filter((g) => g.status === s).length]));
  return { goals, progress, total: goals.length };
}

// ───────────── interventions
/** record a contact (meeting, phone call, message, home visit, letter…) or the addendum correcting one */
export async function recordContact(caseId, input, ctx, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const channel = String(input?.channel || ''); const attendance = String(input?.attendance || 'HELD'); const purpose = String(input?.purposeCode || 'OTHER');
  if (!CHANNELS.includes(channel)) return bad('INVALID_CHANNEL', 'Canal inconnu.');
  if (!ATTENDANCE.includes(attendance)) return bad('INVALID_ATTENDANCE', 'Présence inconnue.');
  if (!PURPOSES.includes(purpose)) return bad('INVALID_PURPOSE', 'Objet inconnu.');
  const visibility = input?.visibility === 'CITIZEN' ? 'CITIZEN' : 'INTERNAL';
  const occurredAt = dateOf(input?.occurredAt || new Date().toISOString(), { past: 400, future: 1 });
  if (!occurredAt) return bad('INVALID_DATE', 'Date invalide.');
  const duration = input?.durationMinutes === undefined || input?.durationMinutes === null || input?.durationMinutes === '' ? null : Number(input.durationMinutes);
  if (duration !== null && !(Number.isInteger(duration) && duration >= 0 && duration <= 1440)) return bad('INVALID_DURATION', 'Durée invalide (en minutes).');
  const correctionOf = input?.correctionOfContactId ? String(input.correctionOfContactId) : null;
  const correctionReason = correctionOf ? String(input?.correctionReasonCode || '') : null;
  if (correctionOf && !CORRECTION_REASONS.includes(correctionReason)) return bad('INVALID_CORRECTION', 'Indiquez ce qui est corrigé.');
  const pre = narrativeColumn('precheck', input?.summary, env);
  if (!pre.ok) return pre;
  if (String(input?.summary || '').length > 4000) return bad('INVALID_SUMMARY', 'Le compte rendu fait 4000 caractères au plus.');
  return db.transaction(async (tx) => {
    const c = await openCaseRecord(caseId, ctx, tx);
    if (!c) return notFound();
    if (correctionOf && !(await one(tx, sql`SELECT 1 AS ok FROM "ProCaseContact" WHERE id = ${correctionOf} AND "caseId" = ${c.id}`))) return bad('INVALID_CORRECTION', 'L’intervention à corriger est introuvable sur ce dossier.');
    let episodeId = input?.episodeId ? String(input.episodeId) : null;
    if (episodeId && !(await one(tx, sql`SELECT 1 AS ok FROM "ProCaseEpisode" WHERE id = ${episodeId} AND "caseId" = ${c.id}`))) return bad('INVALID_EPISODE', 'Accompagnement inconnu.');
    if (!episodeId) episodeId = (await one(tx, sql`SELECT id FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} AND status IN ('PROPOSED', 'ACTIVE', 'PAUSED') ORDER BY sequence DESC LIMIT 1`))?.id || null;
    const appointmentId = input?.appointmentId ? String(input.appointmentId) : null;
    if (appointmentId) {
      const a = await one(tx, sql`SELECT id, "citizenUserId" FROM "ProAppointment" WHERE id = ${appointmentId} AND "structureId" = ${c.structureId}`);
      if (!a) return bad('INVALID_APPOINTMENT', 'Rendez-vous inconnu.');
      // AUD-107: same rule as linkAppointment — another person's appointment is never linked to this case (its name would reach this case's documents)
      if (a.citizenUserId && c.ownerCitizenId && a.citizenUserId !== c.ownerCitizenId) return bad('OTHER_PERSON', 'Ce rendez-vous concerne une autre personne.', 409);
    }
    const summary = narrativeColumn(c.id, input?.summary, env);
    const id = crypto.randomUUID();
    await tx.execute(sql`INSERT INTO "ProCaseContact" (id, "structureId", "caseId", "episodeId", "appointmentId", channel, "purposeCode", attendance, "occurredAt", "durationMinutes", visibility, "summarySealed", "correctionOfContactId", "correctionReasonCode", "authorProUserId")
      VALUES (${id}, ${c.structureId}, ${c.id}, ${episodeId}, ${appointmentId}, ${channel}, ${purpose}, ${attendance}, ${occurredAt}, ${duration}, ${visibility}, ${summary.value}, ${correctionOf}, ${correctionReason}, ${ctx.userId})`);
    if (appointmentId) await tx.execute(sql`INSERT INTO "ProCaseAppointmentLink" (id, "structureId", "caseId", "appointmentId", "episodeId", "linkKind", "linkedByProUserId", "updatedAt")
      VALUES (${crypto.randomUUID()}, ${c.structureId}, ${c.id}, ${appointmentId}, ${episodeId}, 'FOLLOW_UP', ${ctx.userId}, NOW()) ON CONFLICT ("caseId", "appointmentId") DO NOTHING`);
    await caseEvent(tx, c, ctx, 'CONTACT_RECORDED', correctionOf ? 'CORRECTION' : channel, attendance);
    await tx.execute(sql`UPDATE "ProCase" SET "updatedAt" = NOW() WHERE id = ${c.id}`);
    return { ok: true, status: 201, contact: { id }, narrativeRef: `contact:${id}`, narrative: narrativeState(env).mode };
  });
}

/** link an agenda appointment to the case (never re-entered) */
export async function linkAppointment(caseId, appointmentId, ctx, db = defaultDb) {
  const c = await openCaseRecord(caseId, ctx, db);
  if (!c) return notFound();
  const a = await one(db, sql`SELECT id, "citizenUserId" FROM "ProAppointment" WHERE id = ${String(appointmentId || '')} AND "structureId" = ${c.structureId}`);
  if (!a) return bad('INVALID_APPOINTMENT', 'Rendez-vous inconnu.');
  if (a.citizenUserId && c.ownerCitizenId && a.citizenUserId !== c.ownerCitizenId) return bad('OTHER_PERSON', 'Ce rendez-vous concerne une autre personne.', 409);
  const r = await rows(db, sql`INSERT INTO "ProCaseAppointmentLink" (id, "structureId", "caseId", "appointmentId", "linkKind", "linkedByProUserId", "updatedAt")
    VALUES (${crypto.randomUUID()}, ${c.structureId}, ${c.id}, ${a.id}, 'FOLLOW_UP', ${ctx.userId}, NOW()) ON CONFLICT ("caseId", "appointmentId") DO NOTHING RETURNING id`);
  if (r.length) await caseEvent(db, c, ctx, 'APPOINTMENT_LINKED', null, 'FOLLOW_UP');
  return { ok: true, status: r.length ? 201 : 200 };
}

// ───────────── démarches / droits (manual external status, catalogue links)
export async function recordDemarche(caseId, input, ctx, db = defaultDb) {
  const kind = String(input?.catalogue || ''); const refId = String(input?.refId || '');
  if (!catalogueTable(kind) || !/^[A-Za-z0-9-]{1,64}$/.test(refId)) return bad('INVALID_REFERENCE', 'Choisissez une aide ou une démarche du catalogue.');
  const dimension = input?.dimension === 'OFFICIAL_RESPONSE' ? 'OFFICIAL_RESPONSE' : 'APPLICATION';
  const value = String(input?.valueCode || '');
  if (!(dimension === 'APPLICATION' ? APPLICATION_STATUSES : OFFICIAL_RESPONSES).includes(value)) return bad('INVALID_STATUS', 'Statut inconnu.');
  const source = input?.source === 'OFFICIAL' ? 'OFFICIAL' : 'PROFESSIONAL';
  const c = await openCaseRecord(caseId, ctx, db);
  if (!c) return notFound();
  const exists = await one(db, sql`SELECT 1 AS ok FROM ${sql.raw(`"${catalogueTable(kind)}"`)} WHERE id = ${refId}`);
  if (!exists) return bad('INVALID_REFERENCE', 'Cette fiche du catalogue est introuvable.');
  const episodeId = (await one(db, sql`SELECT id FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} AND status IN ('PROPOSED', 'ACTIVE', 'PAUSED') ORDER BY sequence DESC LIMIT 1`))?.id || null;
  const id = await observe(db, c, { episodeId, dimension, valueCode: value, source, sourceRef: `${kind}:${refId}`, by: ctx.userId });
  return { ok: true, status: 201, observation: { id } };
}

/** a correction of an outcome observation: a new row pointing at it (M12) */
export async function correctObservation(caseId, input, ctx, db = defaultDb) {
  const reason = String(input?.correctionReasonCode || '');
  if (!CORRECTION_REASONS.includes(reason)) return bad('INVALID_CORRECTION', 'Indiquez ce qui est corrigé.');
  const c = await openCaseRecord(caseId, ctx, db);
  if (!c) return notFound();
  const o = await one(db, sql`SELECT * FROM "OutcomeObservation" WHERE id = ${String(input?.observationId || '')} AND "caseId" = ${c.id}`);
  if (!o) return notFound();
  // R11-M (D1-§9-06): the person's own statement is theirs to change (Mon Espace); a professional records their OWN observation beside it — a
  // disagreement stays two rows, never an overwrite
  if (o.source === 'CITIZEN') return bad('CITIZEN_STATEMENT', 'Seule la personne peut modifier sa réponse. Enregistrez votre propre observation : les deux restent visibles.', 409);
  const value = String(input?.valueCode || '');
  if (!/^[A-Z][A-Z0-9_]{1,47}$/.test(value)) return bad('INVALID_STATUS', 'Valeur inconnue.');
  const id = await observe(db, c, { episodeId: o.episodeId, goalKey: o.goalKey, dimension: o.dimension, valueCode: value, source: o.source, sourceRef: o.sourceRef, by: ctx.userId, correctionOfId: o.id, correctionReasonCode: reason });
  return { ok: true, status: 201, observation: { id } };
}

/**
 * R11-M (directive 01 §9 dimensions c and f; D1-§9-03) — a professional records an outcome observed during the accompaniment (not only at closure):
 *   SERVICE_DELIVERED  the service was actually given (DELIVERED / PARTLY_DELIVERED / NOT_DELIVERED / UNKNOWN), source PROFESSIONAL, or PARTNER when the
 *                      receiving partner said so (a booking, a referral or a download is never written here);
 *   GOAL_ACHIEVEMENT   one goal of the plan (ACHIEVED / PARTLY_ACHIEVED / NOT_ACHIEVED / UNKNOWN), source PROFESSIONAL.
 * Append-only (OutcomeObservation); the person's own answers stay distinct rows; a later change is a correction row (correctObservation).
 */
export const SERVICE_DELIVERED_VALUES = Object.freeze(['DELIVERED', 'PARTLY_DELIVERED', 'NOT_DELIVERED', 'UNKNOWN']);
export async function recordOutcome(caseId, input, ctx, db = defaultDb) {
  const dimension = String(input?.dimension || '');
  const value = String(input?.valueCode || '');
  if (dimension === 'SERVICE_DELIVERED') { if (!SERVICE_DELIVERED_VALUES.includes(value)) return bad('INVALID_VALUE', 'Valeur inconnue.'); }
  else if (dimension === 'GOAL_ACHIEVEMENT') { if (!GOAL_ACHIEVEMENT.includes(value)) return bad('INVALID_VALUE', 'Valeur inconnue.'); }
  else return bad('INVALID_DIMENSION', 'Ce type de résultat ne s’enregistre pas ici.');
  const source = dimension === 'SERVICE_DELIVERED' && input?.source === 'PARTNER' ? 'PARTNER' : 'PROFESSIONAL';
  const c = await openCaseRecord(caseId, ctx, db);
  if (!c) return notFound();
  const goalKey = dimension === 'GOAL_ACHIEVEMENT' ? String(input?.goalKey || '') : null;
  if (dimension === 'GOAL_ACHIEVEMENT' && (!KEY.test(goalKey) || !(await one(db, sql`SELECT 1 AS ok FROM "ProCaseGoal" WHERE "caseId" = ${c.id} AND "goalKey" = ${goalKey}`)))) return bad('INVALID_GOAL', 'Objectif inconnu.');
  let episodeId = input?.episodeId ? String(input.episodeId) : null;
  if (episodeId && !(await one(db, sql`SELECT 1 AS ok FROM "ProCaseEpisode" WHERE id = ${episodeId} AND "caseId" = ${c.id}`))) return notFound();
  if (!episodeId) episodeId = (await one(db, sql`SELECT id FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} ORDER BY (status = 'CLOSED'), sequence DESC LIMIT 1`))?.id || null;
  const id = await observe(db, c, { episodeId, goalKey, dimension, valueCode: value, source, by: ctx.userId });
  return { ok: true, status: 201, observation: { id, dimension, valueCode: value, source } };
}

// ───────────── the dossier sections (one read; no narrative outside the LAB)
export async function caseSections(caseId, ctx, deps = {}) {
  const db = deps.db || defaultDb; const env = deps.env || process.env;
  const c = await openCaseRecord(caseId, ctx, db);
  if (!c) return notFound();
  const episodes = await episodesOf(c.id, db);
  const plan = await goalsOf(c, env, db);
  const contacts = (await rows(db, sql`SELECT id, "episodeId", "appointmentId", channel, "purposeCode", attendance, "occurredAt", "durationMinutes", visibility, "summarySealed", "correctionOfContactId", "correctionReasonCode", "authorProUserId", "createdAt"
    FROM "ProCaseContact" WHERE "caseId" = ${c.id} ORDER BY "occurredAt" DESC LIMIT 300`)).map((r) => {
    const n = openNarrative(c.id, r.summarySealed, env);
    return { id: r.id, episodeId: r.episodeId, appointmentId: r.appointmentId, channel: r.channel, purposeCode: r.purposeCode, attendance: r.attendance, occurredAt: r.occurredAt, durationMinutes: r.durationMinutes,
      visibility: r.visibility, summary: n.text, ref: `contact:${r.id}`, correctionOf: r.correctionOfContactId, correctionReasonCode: r.correctionReasonCode, authorId: r.authorProUserId, at: r.createdAt };
  });
  const bookings = await rows(db, sql`SELECT l."appointmentId" AS id, l."linkKind" AS kind, a."startAt", a.status FROM "ProCaseAppointmentLink" l JOIN "ProAppointment" a ON a.id = l."appointmentId" WHERE l."caseId" = ${c.id} ORDER BY a."startAt" DESC LIMIT 100`);
  // R11-H (AUD-220): the person's other appointments at this structure (dates and status only) that can be linked to the case from « Bilan & fin »
  const linkable = c.ownerCitizenId ? await rows(db, sql`SELECT a.id, a."startAt", a.status FROM "ProAppointment" a WHERE a."structureId" = ${c.structureId} AND a."citizenUserId" = ${c.ownerCitizenId}
    AND a."startAt" > NOW() - interval '400 days' AND NOT EXISTS (SELECT 1 FROM "ProCaseAppointmentLink" l WHERE l."caseId" = ${c.id} AND l."appointmentId" = a.id)
    ORDER BY a."startAt" DESC LIMIT 30`) : [];
  const held = contacts.filter((x) => !x.correctionOf);
  const counts = { bookings: bookings.length, upcoming: bookings.filter((b) => new Date(b.startAt) > new Date() && !['cancelled', 'canceled'].includes(String(b.status))).length,
    byAttendance: Object.fromEntries(ATTENDANCE.map((k) => [k, held.filter((x) => x.attendance === k).length])), byChannel: Object.fromEntries(CHANNELS.map((k) => [k, held.filter((x) => x.attendance === 'HELD' && x.channel === k).length])) };
  const observations = await rows(db, sql`SELECT id, "episodeId", "goalKey", dimension, "valueCode", source, "sourceRef", "observedAt", "correctionOfId", "correctionReasonCode" FROM "OutcomeObservation" WHERE "caseId" = ${c.id} ORDER BY "observedAt" DESC LIMIT 500`);
  const demarcheRefs = [...new Set(observations.filter((o) => ['APPLICATION', 'OFFICIAL_RESPONSE'].includes(o.dimension) && o.sourceRef).map((o) => o.sourceRef))];
  const titles = new Map();
  for (const ref of demarcheRefs.slice(0, 50)) {
    const [k, id] = ref.split(':');
    if (catalogueTable(k)) { const r = await one(db, sql`SELECT titre FROM ${sql.raw(`"${catalogueTable(k)}"`)} WHERE id = ${id}`); if (r) titles.set(ref, r.titre); }
  }
  const demarches = demarcheRefs.map((ref) => ({ ref, catalogue: ref.split(':')[0], refId: ref.split(':')[1], title: titles.get(ref) || null,
    history: observations.filter((o) => o.sourceRef === ref).map((o) => ({ id: o.id, dimension: o.dimension, value: o.valueCode, source: o.source, at: o.observedAt, correctionOf: o.correctionOfId })) }));
  const documents = await rows(db, sql`SELECT d.id, d."documentTypeCode", d.status, d."createdAt", (SELECT max(v."versionNumber") FROM "ProCaseDocumentVersion" v WHERE v."documentId" = d.id) AS versions FROM "ProCaseDocument" d WHERE d."caseId" = ${c.id} ORDER BY d."createdAt" DESC LIMIT 100`);
  const grants = c.dossierKind === 'CASE_ANCHOR' ? [] : await rows(db, sql`SELECT "grantedVia", "createdAt", "revokedAt" FROM "SharedDossierGrant" WHERE "sharedDiagnosticId" = ${c.sharedDiagnosticId} AND "structureId" = ${c.structureId}`);
  const referrals = await rows(db, sql`SELECT r.id, r.status, r."createdAt", st.nom AS "toName" FROM "Referral" r JOIN "Structure" st ON st.id = r."toStructureId" WHERE r."fromCaseId" = ${c.id} ORDER BY r."createdAt" DESC LIMIT 50`);
  const tasks = await rows(db, sql`SELECT id, "taskTypeCode", "assigneeKind", "assigneeProUserId", status, priority, "dueAt", "snoozedUntil", "dependsOnTaskId", "completedAt", "goalKey", "episodeId", "detailSealed", "updatedAt"
    FROM "ProTask" WHERE "caseId" = ${c.id} AND "taskTypeCode" NOT IN ('CHANGE_OF_PROFESSIONAL_REQUESTED') ORDER BY (status IN ('DONE', 'CANCELLED')), "dueAt" NULLS LAST LIMIT 200`);
  const events = await rows(db, sql`SELECT kind, "fromValue", "toValue", "createdAt" AS at, "actorProUserId" AS "actorId" FROM "ProCaseEvent" WHERE "caseId" = ${c.id} ORDER BY "createdAt" DESC LIMIT 300`);
  // one chronological timeline: the coded events, the interventions, the goal versions and the observations (dates and codes only)
  const timeline = [
    ...events.map((e) => ({ at: e.at, type: 'event', kind: e.kind, from: e.fromValue, to: e.toValue, actorId: e.actorId })),
    ...contacts.map((x) => ({ at: x.occurredAt, type: 'contact', kind: x.channel, to: x.attendance, ref: x.id })),
    ...observations.map((o) => ({ at: o.observedAt, type: 'outcome', kind: o.dimension, to: o.valueCode, source: o.source })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 400);
  const sections = {
    narrative: narrativeState(env).mode, kind: caseKindOf(episodes), displayName: await displayNameOf(c.id, db), anchor: c.dossierKind === 'CASE_ANCHOR',
    episodes: episodes.map(publicEpisode), plan, contacts, counts, bookings, linkable, demarches, documents, grants, referrals,
    tasks: tasks.map((t) => ({ ...t, detail: openNarrative(c.id, t.detailSealed, env).text, detailSealed: undefined, ref: `task:${t.id}` })),
    observations, outcomeSummary: caseOutcomeSummary(observations), timeline, quality: qualitySuggestions({ c, episodes, plan, contacts, tasks, narrativeMode: narrativeState(env).mode }),
    vocab: { serviceDelivered: SERVICE_DELIVERED_VALUES, goalAchievement: GOAL_ACHIEVEMENT, closureReasons: CLOSURE_REASONS, goalStatuses: GOAL_STATUSES, agreement: AGREEMENT, applicationStatuses: APPLICATION_STATUSES, officialResponses: OFFICIAL_RESPONSES, correctionReasons: CORRECTION_REASONS, channels: CHANNELS, attendance: ATTENDANCE, purposes: PURPOSES },
  };
  return { ok: true, status: 200, sections };
}

/**
 * M11 — data-quality SUGGESTIONS (never a block, never a mandatory field): a live accompaniment without a next date, an active goal without a due date,
 * a proposal unanswered for 14 days, a held meeting without a summary (LAB only: in hds mode the server cannot know), an overdue task, a closed case with
 * open tasks, an unassigned live case.
 */
export function qualitySuggestions({ c, episodes, plan, contacts, tasks, narrativeMode = 'sealed-row' }) {
  const out = [];
  const live = episodes.filter((e) => LIVE_EPISODE_STATUSES.includes(e.status));
  const openTasks = tasks.filter((t) => !['DONE', 'CANCELLED'].includes(t.status));
  if (live.some((e) => e.status === 'ACTIVE') && !openTasks.some((t) => t.dueAt && new Date(t.dueAt) > new Date())) out.push({ code: 'NO_NEXT_DATE' });
  if (plan.goals.some((g) => g.status === 'ACTIVE' && !g.dueAt)) out.push({ code: 'GOAL_WITHOUT_DUE_DATE' });
  if (live.some((e) => e.status === 'PROPOSED' && Date.now() - new Date(e.openedAt).getTime() > 14 * 864e5)) out.push({ code: 'PROPOSAL_UNANSWERED' });
  if (narrativeMode === 'sealed-row' && contacts.some((x) => x.attendance === 'HELD' && !x.correctionOf && !x.summary)) out.push({ code: 'MEETING_WITHOUT_SUMMARY' });
  if (openTasks.some((t) => t.dueAt && new Date(t.dueAt) < new Date())) out.push({ code: 'TASK_OVERDUE' });
  if (!live.length && openTasks.length) out.push({ code: 'OPEN_TASKS_ON_CLOSED_CASE' });
  if (live.length && !c.assigneeProUserId) out.push({ code: 'NO_ONE_IN_CHARGE' });
  return out;
}
