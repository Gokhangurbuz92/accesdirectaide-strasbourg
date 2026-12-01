// @ts-nocheck
/**
 * R11 phase B — the caseload of « Mes dossiers » (/pro/dossiers; directive 01 §4 « Caseload views »; D1-§4-01 … D1-§4-07, D1-§6-05, D1-§6-06).
 * The SAME list as before (pro-cases listQueue), with server-side views, filters, sort and pagination:
 *   mine (Mes dossiers actifs) · to_assign (À attribuer, incl. cases whose holder left) · team (Équipe: administrators only — team visibility is not a
 *   blanket access) · waiting (En attente: waiting for the person / a partner, proposals unanswered) · follow_up (À relancer: an open task due or overdue)
 *   · in_progress (En cours: an active accompaniment) · suspended (Suspendus: a paused accompaniment) · closed (Clôturés).
 * Every row passes caseRecordAccessSql (grant or anchor, restriction, membership, assignment). Columns are minimal (reference, first name + initial,
 * status codes, dates, counts) — no note, goal wording, diagnosis or amount; nothing sensitive in the URL (filters are codes).
 * Saved views (ProWorkspacePreference.savedViews) hold codes only: a view, its filters, a sort — never a name typed by the member.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { activeMemberSql, caseRecordAccessSql } from '../_utils/share-access.js';
import { restrictedDossierSql } from './processing-restriction.js';
import { EPISODE_KINDS, bad, isAdmin, one, rows } from './casework.js';
import { displayNameOf } from './casework-plan.js';
import { syncQueue } from './pro-case-queue.js';

export const VIEWS = Object.freeze(['mine', 'to_assign', 'team', 'waiting', 'follow_up', 'in_progress', 'suspended', 'closed']);
export const SORTS = Object.freeze(['activity', 'opened', 'next_due']);
const LIVE = sql`e.status IN ('PROPOSED', 'ACTIVE', 'PAUSED')`;

function viewSql(view, ctx) {
  const notClosed = sql`c.status <> 'CLOSED'`;
  switch (view) {
    case 'mine': return sql`c."assigneeProUserId" = ${ctx.userId} AND ${notClosed}`;
    case 'to_assign': return sql`${notClosed} AND (c."assigneeProUserId" IS NULL OR NOT EXISTS (SELECT 1 FROM "ProUser" u WHERE u.id = c."assigneeProUserId" AND u.status = 'active'))`;
    case 'team': return isAdmin(ctx) ? notClosed : null;
    case 'waiting': return sql`${notClosed} AND (c.status IN ('WAITING_CITIZEN', 'WAITING_PARTNER') OR EXISTS (SELECT 1 FROM "ProCaseEpisode" e WHERE e."caseId" = c.id AND e.status = 'PROPOSED'))`;
    case 'follow_up': return sql`${notClosed} AND EXISTS (SELECT 1 FROM "ProTask" t WHERE t."caseId" = c.id AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND t."dueAt" < NOW() + interval '1 day' AND (t."snoozedUntil" IS NULL OR t."snoozedUntil" < NOW()))`;
    case 'in_progress': return sql`EXISTS (SELECT 1 FROM "ProCaseEpisode" e WHERE e."caseId" = c.id AND e.status = 'ACTIVE' AND e.kind <> 'TRIAGE')`;
    case 'suspended': return sql`EXISTS (SELECT 1 FROM "ProCaseEpisode" e WHERE e."caseId" = c.id AND e.status = 'PAUSED')`;
    case 'closed': return sql`c.status = 'CLOSED'`;
    default: return undefined;
  }
}

/** the view's rows + the counts of every view (same predicates), bounded */
export async function caseload(ctx, q = {}, db = defaultDb) {
  if (!(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
  await syncQueue(ctx, db);   // AUD-410: a dossier just shared with the organisation is in « À attribuer » (as in the pre-R11 queue)
  const view = String(q.view || 'mine');
  const vs = viewSql(view, ctx);
  if (vs === undefined) return bad('INVALID_VIEW', 'Vue inconnue.');
  if (vs === null) return bad('forbidden', 'La vue « Équipe » est réservée aux responsables de la structure.', 403);
  const kind = q.kind ? String(q.kind) : null;
  if (kind && !EPISODE_KINDS.includes(kind)) return bad('INVALID_FILTER', 'Filtre inconnu.');
  const assignee = q.assignee && isAdmin(ctx) ? String(q.assignee) : null;
  const ref = q.q ? String(q.q).trim().toLowerCase() : '';
  if (ref && !/^[0-9a-f-]{2,36}$/.test(ref)) return bad('INVALID_SEARCH', 'La recherche se fait par la référence du dossier (8 caractères).');
  const sort = SORTS.includes(q.sort) ? q.sort : 'activity';
  const size = Math.min(50, Math.max(5, Number(q.pageSize) || 20)); const page = Math.max(1, Number(q.page) || 1);
  const base = sql`c."structureId" = ${ctx.structureId} AND ${caseRecordAccessSql(sql`c."sharedDiagnosticId"`, ctx)} AND NOT ${restrictedDossierSql(sql`c."sharedDiagnosticId"`)}`;
  const filters = sql.join([
    kind === 'TRIAGE' ? sql`NOT EXISTS (SELECT 1 FROM "ProCaseEpisode" e WHERE e."caseId" = c.id AND e.kind <> 'TRIAGE')` : kind ? sql`EXISTS (SELECT 1 FROM "ProCaseEpisode" e WHERE e."caseId" = c.id AND e.kind = ${kind})` : sql`TRUE`,
    assignee ? sql`c."assigneeProUserId" = ${assignee}` : sql`TRUE`,
    ref ? sql`(c.id LIKE ${`${ref}%`})` : sql`TRUE`,
  ], sql` AND `);
  const order = sort === 'opened' ? sql`c."openedAt" DESC` : sort === 'next_due' ? sql`"nextDueAt" NULLS LAST, c."updatedAt" DESC` : sql`c."updatedAt" DESC`;
  const where = sql`${base} AND ${vs} AND ${filters}`;
  const [{ n }] = await rows(db, sql`SELECT count(*)::int AS n FROM "ProCase" c WHERE ${where}`);
  const list = await rows(db, sql`SELECT c.id, c.status, c.outcome, c."assigneeProUserId" AS "assigneeId", u.email AS "assigneeEmail", (u.status = 'active') AS "assigneeActive", c."openedAt", c."updatedAt", c."closedAt",
      (SELECT jsonb_build_object('kind', e.kind, 'status', e.status, 'closure', e."closureReasonCode", 'decision', e."citizenDecision") FROM "ProCaseEpisode" e WHERE e."caseId" = c.id ORDER BY (${LIVE}) DESC, e.sequence DESC LIMIT 1) AS episode,
      (SELECT max(x."occurredAt") FROM "ProCaseContact" x WHERE x."caseId" = c.id AND x.attendance = 'HELD') AS "lastContactAt",
      (SELECT min(a."startAt") FROM "ProCaseAppointmentLink" l JOIN "ProAppointment" a ON a.id = l."appointmentId" WHERE l."caseId" = c.id AND a."startAt" > NOW() AND a.status IN ('booked', 'confirmed')) AS "nextAppointmentAt",
      (SELECT count(*)::int FROM "ProTask" t WHERE t."caseId" = c.id AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING') AND t."taskTypeCode" NOT IN ('CHANGE_OF_PROFESSIONAL_REQUESTED')) AS "openTasks",
      (SELECT min(t."dueAt") FROM "ProTask" t WHERE t."caseId" = c.id AND t.status IN ('OPEN', 'IN_PROGRESS', 'WAITING')) AS "nextDueAt",
      (SELECT jsonb_build_object('met', count(*) FILTER (WHERE g.status = 'MET'), 'total', count(*)) FROM (SELECT DISTINCT ON ("goalKey") status FROM "ProCaseGoal" WHERE "caseId" = c.id ORDER BY "goalKey", version DESC) g) AS goals,
      (SELECT count(*)::int FROM "Referral" r WHERE r."fromCaseId" = c.id AND r.status NOT IN ('CANCELLED', 'CLOSED', 'EXPIRED')) AS "openReferrals"
    FROM "ProCase" c LEFT JOIN "ProUser" u ON u.id = c."assigneeProUserId" WHERE ${where} ORDER BY ${order} LIMIT ${size} OFFSET ${(page - 1) * size}`);
  const counts = {};
  for (const v of VIEWS) {
    const p = viewSql(v, ctx);
    counts[v] = p === null ? null : Number((await one(db, sql`SELECT count(*)::int AS n FROM "ProCase" c WHERE ${base} AND ${p}`)).n);
  }
  const cases = [];
  for (const r of list) {
    cases.push({ id: r.id, ref: r.id.slice(0, 8), displayName: await displayNameOf(r.id, db), status: r.status, outcome: r.outcome, episode: r.episode || { kind: 'TRIAGE', status: null },
      assigneeId: r.assigneeId, assigneeEmail: r.assigneeActive === false ? null : r.assigneeEmail, assigneeLeft: r.assigneeActive === false, openedAt: r.openedAt, updatedAt: r.updatedAt, closedAt: r.closedAt,
      lastContactAt: r.lastContactAt, nextAppointmentAt: r.nextAppointmentAt, openTasks: r.openTasks, nextDueAt: r.nextDueAt, goals: r.goals, openReferrals: r.openReferrals,
      daysSinceActivity: Math.floor((Date.now() - new Date(r.updatedAt).getTime()) / 864e5) });
  }
  return { ok: true, status: 200, view, page, pageSize: size, total: n, counts, cases, filters: { kind, assignee, q: ref || null, sort }, admin: isAdmin(ctx) };
}

// ───────────── saved views (codes only)
const SAVED_MAX = 20;
export function cleanSavedView(v) {
  if (!v || typeof v !== 'object') return null;
  const view = VIEWS.includes(v.view) ? v.view : null;
  if (!view) return null;
  const out = { id: /^[A-Za-z0-9-]{8,40}$/.test(String(v.id || '')) ? String(v.id) : null, view, sort: SORTS.includes(v.sort) ? v.sort : 'activity', kind: EPISODE_KINDS.includes(v.kind) ? v.kind : null, page: 'cases' };
  return out.id ? out : null;
}
export async function getPreferences(ctx, db = defaultDb) {
  const r = await one(db, sql`SELECT "savedViews", layout FROM "ProWorkspacePreference" WHERE "proUserId" = ${ctx.userId} AND "structureId" = ${ctx.structureId}`);
  return { ok: true, status: 200, savedViews: (r?.savedViews || []).map(cleanSavedView).filter(Boolean), layout: r?.layout || {} };
}
export async function saveViews(ctx, list, db = defaultDb) {
  if (!Array.isArray(list) || list.length > SAVED_MAX) return bad('INVALID_VIEWS', `${SAVED_MAX} vues enregistrées au plus.`);
  const clean = list.map(cleanSavedView);
  if (clean.some((x) => !x)) return bad('INVALID_VIEWS', 'Vue enregistrée invalide.');
  if (!(await one(db, sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`))) return bad('forbidden', 'Accès refusé.', 403);
  // R11-H (AUD-207): the same column holds the views of « Mon espace de travail » (pro-workspace.js, { name, screen, params }); they are kept untouched
  const prev = await one(db, sql`SELECT "savedViews" FROM "ProWorkspacePreference" WHERE "proUserId" = ${ctx.userId} AND "structureId" = ${ctx.structureId}`);
  const others = (Array.isArray(prev?.savedViews) ? prev.savedViews : []).filter((x) => x && typeof x === 'object' && x.page !== 'cases');
  await db.execute(sql`INSERT INTO "ProWorkspacePreference" ("proUserId", "structureId", "savedViews", "updatedAt") VALUES (${ctx.userId}, ${ctx.structureId}, ${JSON.stringify([...others, ...clean])}::jsonb, NOW())
    ON CONFLICT ("proUserId") DO UPDATE SET "savedViews" = EXCLUDED."savedViews", "updatedAt" = NOW() WHERE "ProWorkspacePreference"."structureId" = ${ctx.structureId}`);
  return { ok: true, status: 200, savedViews: clean };
}
