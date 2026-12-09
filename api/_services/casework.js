// @ts-nocheck
/**
 * R11 phase B (owner programme 01/12/2026, directive 01 §3–4, register D1-§3-*, D1-§4-27/28) — the case work core on the 0066 children of ProCase.
 *
 * ONE case engine (ProCase, api/_services/pro-cases.js); this module adds what a case lacked:
 *   - episodes (ProCaseEpisode): TRIAGE, ONE_OFF, FOLLOW_UP, ONGOING; a FOLLOW_UP / ONGOING episode is a PROPOSAL until the person accepts it in Mon Espace
 *     (citizen side: api/_services/casework-citizen.js); a refusal closes the proposal and nothing else (no eligibility decision, no loss of service);
 *   - closure with a coded reason and per-dimension outcomes (OutcomeObservation; UNKNOWN is written explicitly, silence is never a success);
 *   - reopening = a NEW episode pointing at the closed one (the closed episode, its reason and outcomes stay: AUD-007);
 *   - the ProCase status follows its episodes (syncCaseStatus): a case with only closed episodes is CLOSED, a case with a live episode is open.
 * The intake from an appointment lives in api/_services/casework-intake.js; goals, contacts, notes, outcomes in casework-plan.js; tasks in casework-tasks.js.
 *
 * Every read and write goes through caseRecordAccessSql (grant OR the organisation's case anchor, + restriction, membership, assignment), evaluated in SQL.
 * Narrative text never reaches these rows outside the LAB (api/_services/casework-narrative.js).
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { caseRecordAccessSql } from '../_utils/share-access.js';

export const EPISODE_KINDS = Object.freeze(['TRIAGE', 'ONE_OFF', 'FOLLOW_UP', 'ONGOING']);
export const LIVE_EPISODE_STATUSES = Object.freeze(['PROPOSED', 'ACTIVE', 'PAUSED']);
/** kinds that are a proposal to the person: they become ACTIVE only after the person's acceptance */
export const CONSENTED_KINDS = Object.freeze(['FOLLOW_UP', 'ONGOING']);
/** explicit next step at the end of a first meeting (directive 01 §3) → episode kind, start status, closure reason when it ends at once */
export const NEXT_STEPS = Object.freeze({
  INFORMATION_ONLY: { kind: 'ONE_OFF', closeWith: 'INFORMATION_PROVIDED', service: 'INFORMATION_PROVIDED' },
  ONE_OFF_INTERVENTION: { kind: 'ONE_OFF', closeWith: 'ONE_OFF_DONE', service: 'ONE_OFF_HELP_GIVEN' },
  FOLLOW_UP_PROPOSED: { kind: 'FOLLOW_UP' },
  ONGOING_ACCEPTED: { kind: 'ONGOING' },
  // R11-H (AUD-210): an orientation INDICATED at intake is not a service delivered — no SERVICE_DELIVERED row until a real Referral exists (Coordination)
  REFERRAL: { kind: 'ONE_OFF', closeWith: 'REFERRED_ELSEWHERE', service: 'UNKNOWN' },
  NO_FOLLOW_UP: { kind: 'ONE_OFF', closeWith: 'NO_FOLLOW_UP_NEEDED', service: 'UNKNOWN' },
  CITIZEN_DECLINES: { kind: 'ONE_OFF', closeWith: 'CITIZEN_DECLINED', service: 'UNKNOWN' },
  PENDING_EVALUATION: { kind: 'TRIAGE' },
});
export const CLOSURE_REASONS = Object.freeze(['GOALS_MET', 'GOALS_PARTLY_MET', 'INFORMATION_PROVIDED', 'ONE_OFF_DONE', 'REFERRED_ELSEWHERE', 'NO_FOLLOW_UP_NEEDED',
  'CITIZEN_DECLINED', 'CITIZEN_WITHDREW', 'NO_RESPONSE', 'MOVED_AWAY', 'SERVICE_NOT_SUITABLE', 'ORGANISATION_CLOSED', 'OTHER']);
/** values of a goal's achievement at closure; UNKNOWN is a value, never a default success */
export const GOAL_ACHIEVEMENT = Object.freeze(['ACHIEVED', 'PARTLY_ACHIEVED', 'NOT_ACHIEVED', 'UNKNOWN']);
export const OUTCOME_DEFINITION_VERSION = 'r11b.1';
/** the legacy 7-value ProCase.outcome that mirrors an episode closure (ProCase_outcome_check is unchanged by 0066) */
// R11-H (AUD-215): a one-off help keeps its own closure code (ONE_OFF_DONE on the episode) and is never « Accompagnement réalisé » on the case (7-value CHECK → OTHER)
export const LEGACY_OUTCOME_OF = Object.freeze({ GOALS_MET: 'SUPPORT_COMPLETED', GOALS_PARTLY_MET: 'SUPPORT_COMPLETED', ONE_OFF_DONE: 'OTHER', INFORMATION_PROVIDED: 'INFORMATION_PROVIDED',
  REFERRED_ELSEWHERE: 'REFERRED_ELSEWHERE', CITIZEN_DECLINED: 'CITIZEN_WITHDREW', CITIZEN_WITHDREW: 'CITIZEN_WITHDREW', NO_RESPONSE: 'NO_RESPONSE' });
/** and the reverse, for a closure made through the legacy « Clôturer » form */
// R11-H (AUD-205): « Accompagnement réalisé » is a completed action, not a resolved need — it never records GOALS_MET (the professional codes goals per episode)
export const CLOSURE_OF_LEGACY = Object.freeze({ SUPPORT_COMPLETED: 'OTHER', APPLICATION_FILED: 'OTHER', INFORMATION_PROVIDED: 'INFORMATION_PROVIDED', REFERRED_ELSEWHERE: 'REFERRED_ELSEWHERE',
  CITIZEN_WITHDREW: 'CITIZEN_WITHDREW', NO_RESPONSE: 'NO_RESPONSE', OTHER: 'OTHER' });

export const bad = (code, message, status = 400) => ({ ok: false, status, code, message });
export const notFound = () => bad('not_found', 'Dossier introuvable.', 404);
export const isAdmin = (ctx) => ['structure_admin', 'STRUCTURE_ADMIN'].includes(String(ctx?.role || ''));
export const CODE = /^[A-Z][A-Z0-9_]{1,63}$/;
export const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const KEY = /^[A-Za-z0-9-]{8,64}$/;
export const rows = async (db, q) => (await db.execute(q)).rows;
export const one = async (db, q) => (await db.execute(q)).rows[0] || null;
/** a date from the client, or null; never in the far past / future (a typo is refused, not stored) */
export function dateOf(v, { past = 3660, future = 3660 } = {}) {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return undefined;
  const now = Date.now();
  if (d.getTime() < now - past * 864e5 || d.getTime() > now + future * 864e5) return undefined;
  return d;
}

/** append one coded event to the case history (codes only, never text) */
export async function caseEvent(db, c, ctx, kind, fromValue = null, toValue = null) {
  await db.execute(sql`INSERT INTO "ProCaseEvent" (id, "caseId", "structureId", "actorProUserId", kind, "fromValue", "toValue") VALUES (${crypto.randomUUID()}, ${c.id}, ${c.structureId}, ${ctx?.userId || null}, ${kind}, ${fromValue}, ${toValue})`);
}

/** the case if the caller may open its record (same rule as the case page), else null */
export async function openCaseRecord(id, ctx, db = defaultDb) {
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (!ID.test(String(id || ''))) return null;
  return one(db, sql`SELECT c.*, d."subjectType" AS "dossierKind", d."ownerCitizenId" AS "ownerCitizenId" FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId"
    WHERE c.id = ${String(id)} AND c."structureId" = ${ctx.structureId} AND ${caseRecordAccessSql(sql`c."sharedDiagnosticId"`, ctx)}`);
}

/** the episodes of a case, oldest first */
export async function episodesOf(caseId, db = defaultDb) {
  return rows(db, sql`SELECT id, sequence, kind, status, "previousEpisodeId", "sourceAppointmentId", "nextStepCode", "citizenDecision", "citizenDecisionAt", "openedAt", "closedAt", "closureReasonCode", "updatedAt"
    FROM "ProCaseEpisode" WHERE "caseId" = ${caseId} ORDER BY sequence`);
}

/** the label a case shows: TRIAGE while it has no episode (AUD-009: a case created from a grant is a request in triage, never an accepted accompaniment) */
export function caseKindOf(episodes) {
  const live = episodes.filter((e) => LIVE_EPISODE_STATUSES.includes(e.status));
  const rank = { ONGOING: 4, FOLLOW_UP: 3, ONE_OFF: 2, TRIAGE: 1 };
  const pick = (list) => list.sort((a, b) => rank[b.kind] - rank[a.kind] || b.sequence - a.sequence)[0];
  const cur = pick([...live]) || pick([...episodes]);
  return cur ? { kind: cur.kind, status: cur.status, episodeId: cur.id, accepted: cur.citizenDecision === 'ACCEPTED' } : { kind: 'TRIAGE', status: null, episodeId: null, accepted: false };
}

/** insert an episode (next sequence of the case); idempotent on (case, idempotencyKey); returns { episode, created } */
export async function insertEpisode(db, c, ctx, { kind, status, nextStepCode = null, sourceAppointmentId = null, previousEpisodeId = null, idempotencyKey = null, closeWith = null }) {
  if (idempotencyKey) {
    const replay = await one(db, sql`SELECT * FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} AND "idempotencyKey" = ${idempotencyKey}`);
    if (replay) return { episode: replay, created: false };
  }
  if (LIVE_EPISODE_STATUSES.includes(status)) {
    const live = await one(db, sql`SELECT * FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} AND kind = ${kind} AND status IN ('PROPOSED', 'ACTIVE', 'PAUSED')`);
    if (live) return { episode: live, created: false, existingLive: true };
  }
  const id = crypto.randomUUID(); const closed = status === 'CLOSED';
  const inserted = await rows(db, sql`INSERT INTO "ProCaseEpisode" (id, "structureId", "caseId", sequence, kind, status, "previousEpisodeId", "sourceAppointmentId", "nextStepCode", "openedByProUserId", "closedAt", "closureReasonCode", "idempotencyKey", "updatedAt")
    SELECT ${id}, ${c.structureId}, ${c.id}, COALESCE(max(sequence), 0) + 1, ${kind}, ${status}, ${previousEpisodeId}, ${sourceAppointmentId}, ${nextStepCode}, ${ctx?.userId || null}, ${closed ? new Date() : null}, ${closed ? closeWith : null}, ${idempotencyKey}, NOW()
    FROM "ProCaseEpisode" WHERE "caseId" = ${c.id}
    ON CONFLICT DO NOTHING RETURNING *`);
  if (!inserted.length) {   // a concurrent writer won (same key, same live kind or same sequence): read what is there
    const again = idempotencyKey ? await one(db, sql`SELECT * FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} AND "idempotencyKey" = ${idempotencyKey}`)
      : await one(db, sql`SELECT * FROM "ProCaseEpisode" WHERE "caseId" = ${c.id} AND kind = ${kind} AND status IN ('PROPOSED', 'ACTIVE', 'PAUSED')`);
    if (again) return { episode: again, created: false };
    throw Object.assign(new Error('EPISODE_CONFLICT'), { code: 'EPISODE_CONFLICT' });
  }
  const e = inserted[0];
  await caseEvent(db, c, ctx, 'EPISODE_OPENED', previousEpisodeId, kind);
  if (closed) await caseEvent(db, c, ctx, 'EPISODE_CLOSED', kind, closeWith);
  return { episode: e, created: true };
}

/** one outcome observation (append-only) */
export async function observe(db, c, { episodeId = null, goalKey = null, dimension, valueCode, source, sourceRef = null, by = null, correctionOfId = null, correctionReasonCode = null }) {
  const id = crypto.randomUUID();
  await db.execute(sql`INSERT INTO "OutcomeObservation" (id, "structureId", "caseId", "episodeId", "goalKey", dimension, "valueCode", source, "sourceRef", "definitionVersion", "observedAt", "recordedByProUserId", "correctionOfId", "correctionReasonCode")
    VALUES (${id}, ${c.structureId}, ${c.id}, ${episodeId}, ${goalKey}, ${dimension}, ${valueCode}, ${source}, ${sourceRef}, ${OUTCOME_DEFINITION_VERSION}, NOW(), ${by}, ${correctionOfId}, ${correctionReasonCode})`);
  await caseEvent(db, c, by ? { userId: by } : null, 'OUTCOME_OBSERVED', dimension, valueCode);
  return id;
}

/**
 * The ProCase status follows its episodes: a live episode keeps (or makes) the case open; when every episode is closed the case is CLOSED with the
 * legacy outcome of the last closure. A case without any episode (triage of a grant) is left as it is.
 */
export async function syncCaseStatus(db, c, ctx) {
  const eps = await episodesOf(c.id, db);
  if (!eps.length) return;
  const live = eps.filter((e) => LIVE_EPISODE_STATUSES.includes(e.status));
  const [cur] = await rows(db, sql`SELECT status FROM "ProCase" WHERE id = ${c.id}`);
  if (!cur) return;
  if (live.length && cur.status === 'CLOSED') {
    await db.execute(sql`UPDATE "ProCase" SET status = 'IN_PROGRESS', "closedAt" = NULL, outcome = NULL, "outcomeCitizenSummary" = NULL, "updatedAt" = NOW() WHERE id = ${c.id} AND status = 'CLOSED'`);
    await caseEvent(db, c, ctx, 'REOPENED', 'CLOSED', 'IN_PROGRESS');
  } else if (live.length && cur.status === 'NEW' && live.some((e) => e.kind !== 'TRIAGE')) {
    await db.execute(sql`UPDATE "ProCase" SET status = 'IN_PROGRESS', "updatedAt" = NOW() WHERE id = ${c.id} AND status = 'NEW'`);
    await caseEvent(db, c, ctx, 'STATUS', 'NEW', 'IN_PROGRESS');
  } else if (!live.length && cur.status !== 'CLOSED' && (cur.status === 'NEW' || eps.some((e) => e.kind !== 'ONE_OFF'))) {
    // R11-H (AUD-206): the end of the last episode closes the case — but a one-off intake on a case already worked on without episodes (before R11,
    // or a grant triage) records the meeting and leaves the case relationship as it is (an episode is not the long-term relationship)
    const last = [...eps].filter((e) => e.closedAt).sort((a, b) => new Date(b.closedAt) - new Date(a.closedAt))[0];
    const outcome = LEGACY_OUTCOME_OF[last?.closureReasonCode] || 'OTHER';
    const done = await rows(db, sql`UPDATE "ProCase" SET status = 'CLOSED', outcome = ${outcome}, "closedAt" = NOW(), "updatedAt" = NOW() WHERE id = ${c.id} AND status <> 'CLOSED' RETURNING id`);
    if (done.length) { await caseEvent(db, c, ctx, 'OUTCOME', null, outcome); await caseEvent(db, c, ctx, 'CLOSED', cur.status, 'CLOSED'); }
  } else {
    await db.execute(sql`UPDATE "ProCase" SET "updatedAt" = NOW() WHERE id = ${c.id}`);
  }
}

const episodeOf = (id, c, db) => one(db, sql`SELECT * FROM "ProCaseEpisode" WHERE id = ${String(id || '')} AND "caseId" = ${c.id}`);

/** a professional proposes a follow-up / ongoing accompaniment (or opens a triage / one-off episode) on a case they may open */
export async function openEpisode(caseId, input, ctx, db = defaultDb) {
  const kind = String(input?.kind || '');
  if (!EPISODE_KINDS.includes(kind)) return bad('INVALID_KIND', 'Type d’accompagnement inconnu.');
  const key = input?.idempotencyKey ? String(input.idempotencyKey) : null;
  if (key && !KEY.test(key)) return bad('INVALID_KEY', 'Clé de requête invalide.');
  return db.transaction(async (tx) => {
    const c = await openCaseRecord(caseId, ctx, tx);
    if (!c) return notFound();
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`casework:case:${c.id}`}, 0))`);
    const status = CONSENTED_KINDS.includes(kind) ? 'PROPOSED' : 'ACTIVE';
    const out = await insertEpisode(tx, c, ctx, { kind, status, idempotencyKey: key });
    if (out.existingLive) return bad('EPISODE_ALREADY_LIVE', 'Un accompagnement de ce type est déjà en cours ou proposé sur ce dossier.', 409);
    await syncCaseStatus(tx, c, ctx);
    return { ok: true, status: out.created ? 201 : 200, episode: publicEpisode(out.episode) };
  });
}

/** pause / resume / activate. A proposal (FOLLOW_UP, ONGOING) becomes ACTIVE only once the person accepted it. */
export async function setEpisodeStatus(caseId, episodeId, status, ctx, db = defaultDb) {
  if (!['ACTIVE', 'PAUSED'].includes(status)) return bad('INVALID_STATUS', 'Statut inconnu (pour terminer, utilisez la clôture).');
  return db.transaction(async (tx) => {
    const c = await openCaseRecord(caseId, ctx, tx);
    if (!c) return notFound();
    const e = await episodeOf(episodeId, c, tx);
    if (!e) return notFound();
    if (e.status === 'CLOSED') return bad('EPISODE_CLOSED', 'Cet accompagnement est clôturé : ouvrez-en un nouveau.', 409);
    if (status === 'ACTIVE' && CONSENTED_KINDS.includes(e.kind) && e.citizenDecision !== 'ACCEPTED') return bad('CITIZEN_ACCEPTANCE_REQUIRED', 'La personne n’a pas encore accepté cet accompagnement dans son espace.', 409);
    if (e.status === status) return { ok: true, status: 200, episode: publicEpisode(e) };
    const r = await rows(tx, sql`UPDATE "ProCaseEpisode" SET status = ${status}, "updatedAt" = NOW() WHERE id = ${e.id} AND status = ${e.status} RETURNING *`);
    if (!r.length) return bad('CONFLICT', 'L’accompagnement a changé entre-temps. Rechargez la page.', 409);
    await caseEvent(tx, c, ctx, 'EPISODE_STATUS', e.status, status);
    await syncCaseStatus(tx, c, ctx);
    return { ok: true, status: 200, episode: publicEpisode(r[0]) };
  });
}

/**
 * Close an episode: a coded reason (who initiated is the actor), one GOAL_ACHIEVEMENT observation per goal of the episode (missing = UNKNOWN, written),
 * the CLOSURE_REASON observation, optional SERVICE_DELIVERED. Closure is never deletion; open tasks stay visible (data-quality suggestion).
 */
export async function closeEpisode(caseId, episodeId, input, ctx, db = defaultDb, { source = 'PROFESSIONAL' } = {}) {
  const reason = String(input?.reasonCode || '');
  if (!CLOSURE_REASONS.includes(reason)) return bad('INVALID_REASON', 'Choisissez le motif de fin d’accompagnement.');
  const given = new Map((Array.isArray(input?.goals) ? input.goals : []).filter((g) => KEY.test(String(g?.goalKey || '')) && GOAL_ACHIEVEMENT.includes(g?.value)).map((g) => [String(g.goalKey), g.value]));
  return db.transaction(async (tx) => {
    const c = await openCaseRecord(caseId, ctx, tx);
    if (!c) return notFound();
    const e = await episodeOf(episodeId, c, tx);
    if (!e) return notFound();
    const r = await rows(tx, sql`UPDATE "ProCaseEpisode" SET status = 'CLOSED', "closedAt" = NOW(), "closureReasonCode" = ${reason}, "updatedAt" = NOW() WHERE id = ${e.id} AND status <> 'CLOSED' RETURNING *`);
    if (!r.length) return bad('EPISODE_CLOSED', 'Cet accompagnement est déjà clôturé.', 409);
    await caseEvent(tx, c, ctx, 'EPISODE_CLOSED', e.kind, reason);
    await recordClosureOutcomes(tx, c, e, reason, given, ctx?.userId || null, source);
    await syncCaseStatus(tx, c, ctx);
    return { ok: true, status: 200, episode: publicEpisode(r[0]) };
  });
}

/** the outcomes of a closure (shared with the legacy case closure and the person's withdrawal) */
export async function recordClosureOutcomes(db, c, e, reason, given, by, source = 'PROFESSIONAL') {
  await observe(db, c, { episodeId: e.id, dimension: 'CLOSURE_REASON', valueCode: reason, source, by });
  const goals = await rows(db, sql`SELECT DISTINCT ON ("goalKey") "goalKey", status FROM "ProCaseGoal" WHERE "caseId" = ${c.id} AND ("episodeId" = ${e.id} OR "episodeId" IS NULL) ORDER BY "goalKey", version DESC`);
  for (const g of goals) {
    if (['ABANDONED'].includes(g.status)) continue;
    await observe(db, c, { episodeId: e.id, goalKey: g.goalKey, dimension: 'GOAL_ACHIEVEMENT', valueCode: given.get(g.goalKey) || 'UNKNOWN', source, by });
  }
}

/** reopen = a NEW episode linked to the closed one (same kind; a proposal again when the kind needs the person's acceptance). History is kept (AUD-007). */
export async function reopenEpisode(caseId, episodeId, input, ctx, db = defaultDb) {
  const key = input?.idempotencyKey ? String(input.idempotencyKey) : null;
  if (key && !KEY.test(key)) return bad('INVALID_KEY', 'Clé de requête invalide.');
  return db.transaction(async (tx) => {
    const c = await openCaseRecord(caseId, ctx, tx);
    if (!c) return notFound();
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`casework:case:${c.id}`}, 0))`);
    const e = await episodeOf(episodeId, c, tx);
    if (!e) return notFound();
    if (e.status !== 'CLOSED') return bad('NOT_CLOSED', 'Cet accompagnement n’est pas clôturé.', 409);
    const kind = e.kind === 'ONE_OFF' ? 'FOLLOW_UP' : e.kind;
    const out = await insertEpisode(tx, c, ctx, { kind, status: CONSENTED_KINDS.includes(kind) ? 'PROPOSED' : 'ACTIVE', previousEpisodeId: e.id, idempotencyKey: key });
    if (out.existingLive) return bad('EPISODE_ALREADY_LIVE', 'Un accompagnement de ce type est déjà en cours ou proposé sur ce dossier.', 409);
    await syncCaseStatus(tx, c, ctx);
    return { ok: true, status: out.created ? 201 : 200, episode: publicEpisode(out.episode) };
  });
}

/** what a professional sees of an episode (codes and dates) */
export function publicEpisode(e) {
  return { id: e.id, sequence: e.sequence, kind: e.kind, status: e.status, previousEpisodeId: e.previousEpisodeId || null, nextStepCode: e.nextStepCode || null,
    citizenDecision: e.citizenDecision, citizenDecisionAt: e.citizenDecisionAt || null, openedAt: e.openedAt, closedAt: e.closedAt || null, closureReasonCode: e.closureReasonCode || null,
    sourceAppointmentId: e.sourceAppointmentId || null };
}
