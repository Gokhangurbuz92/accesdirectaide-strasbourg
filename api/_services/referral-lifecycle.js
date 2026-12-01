// @ts-nocheck
/* AUD-116: a member without a display name is labelled « Membre xxxx » (pro-org.js memberLabel), never from the e-mail address */
/**
 * R11-M (directive 01 §11B CC:OPP-12/20/26, GPT:O001/O002/O005; directive 03 M09 « seamless reorientation », M10 « stalled situations »; register
 * D1-§11B-07 … D1-§11B-11, D3-M09, D3-M10) — what the two EXISTING referral families share about their lifecycle, without collapsing them:
 *   - the HDS referral of a dossier: api/_services/referrals.js (Referral / ReferralEvent, capability pro.referrals);
 *   - the social referral (non-HDS, closed codes, no free text): api/_services/social-referrals.js (SocialReferral / SocialReferralEvent, pro.referrals_social).
 *
 * 1. The receiver's DECLARED reply window (Structure.settings_json.referralReplyWindow = { days, declaredAt }): an organisation states how many days it
 *    usually needs to answer a referral; the due date of a referral SENT to it is computed from that window. It is an operational commitment of the
 *    receiving organisation, NOT a legal deadline (no text sets one for these referrals), and nothing is decided when it passes: the existing timers stay
 *    (pro: overdue notice at the due date, EXPIRED 14 days later — share-access.js REFERRAL_EXPIRE_AFTER_DUE_DAYS; social: one reminder at the due date,
 *    EXPIRED 14 days later — social-referral-policy.js EXPIRE_AFTER_DUE_DAYS). Without a declaration the historical defaults apply unchanged (pro 5 days
 *    ACK_DAYS, social 10 days ANSWER_DAYS), so every earlier behaviour and test is the same.
 * 2. The next action of a social referral (socialNextActionOf), the counterpart of referrals.js nextActionOf: who has to move, by when, and whether a
 *    human should follow up. Pure, derived, never stored, never a decision; silence is never a refusal.
 * 3. The stalled referrals of an organisation (both families, as sender and as receiver), for the M10 « situations bloquées » list: what, why, who is
 *    next, for how long, the RESPONSIBLE member (never a departed one: the proposer, else the case's assignee, else the managers) and the BACKUP (the
 *    organisation's administrators and unit managers). Codes, dates and ids only: no reason of a colleague's case, no dossier, no text.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { activeMemberSql } from '../_utils/share-access.js';
import { caseworkSchemaInstalled, referralChainSchema } from '../_utils/schema-features.js';

export const REPLY_WINDOW_KEY = 'referralReplyWindow';
export const REPLY_WINDOW_BOUNDS = Object.freeze({ min: 2, max: 30 });
/** the historical defaults (unchanged when nothing is declared): referrals.js ACK_DAYS, social-referral-policy.js ANSWER_DAYS */
export const DEFAULT_REPLY_DAYS = Object.freeze({ pro: 5, social: 10 });
/** a step nobody moved for this long is flagged for a human (the same 14 days as referrals.js ACCEPTED_NO_PROGRESS_DAYS / UNRESOLVED_FOLLOW_UP_DAYS) */
export const FOLLOW_UP_DAYS = 14;
const day = 86400000;
const rowsOf = (r) => r?.rows || r || [];

/** a declared window, cleaned: an integer within the bounds, else null (an invalid stored value is ignored, never trusted) */
export function cleanReplyWindow(raw) {
  const n = Number(raw?.days ?? raw);
  return Number.isInteger(n) && n >= REPLY_WINDOW_BOUNDS.min && n <= REPLY_WINDOW_BOUNDS.max ? n : null;
}

/** the receiver's reply window for one family: { days, declared } (declared = the organisation stated it) */
export async function replyWindowOf(db, structureId, family) {
  const fallback = DEFAULT_REPLY_DAYS[family === 'social' ? 'social' : 'pro'];
  try {
    const [r] = rowsOf(await db.execute(sql`SELECT settings_json -> ${REPLY_WINDOW_KEY} AS w FROM "Structure" WHERE id = ${String(structureId || '')}`));
    const days = cleanReplyWindow(r?.w);
    return days ? { days, declared: true } : { days: fallback, declared: false };
  } catch { return { days: fallback, declared: false }; }
}

/** the due date of a referral sent now to `structureId` */
export async function replyDueAt(db, structureId, family, now = new Date()) {
  const { days } = await replyWindowOf(db, structureId, family);
  return new Date(now.getTime() + days * day);
}

/** the organisation's administrator declares its usual reply window (or clears it: days = null). Only the `referralReplyWindow` key changes. */
export async function setReplyWindow(ctx, days, db = defaultDb) {
  if (String(ctx?.role || '').toUpperCase() !== 'STRUCTURE_ADMIN') return { ok: false, status: 403, code: 'ADMIN_ONLY', message: 'Réservé aux responsables de la structure.' };
  if (!rowsOf(await db.execute(sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`)).length) return { ok: false, status: 403, code: 'forbidden', message: 'Accès refusé.' };
  if (days === null || days === undefined || days === '') {
    await db.execute(sql`UPDATE "Structure" SET settings_json = coalesce(settings_json, '{}'::jsonb) - ${REPLY_WINDOW_KEY} WHERE id = ${ctx.structureId}`);
    return { ok: true, status: 200, replyWindow: { days: null, declared: false, defaults: DEFAULT_REPLY_DAYS } };
  }
  const n = cleanReplyWindow(days);
  if (!n) return { ok: false, status: 400, code: 'INVALID_WINDOW', message: `Indiquez un nombre de jours entre ${REPLY_WINDOW_BOUNDS.min} et ${REPLY_WINDOW_BOUNDS.max}.` };
  const value = { days: n, declaredAt: new Date().toISOString() };
  await db.execute(sql`UPDATE "Structure" SET settings_json = jsonb_set(coalesce(settings_json, '{}'::jsonb), ${`{${REPLY_WINDOW_KEY}}`}::text[], ${JSON.stringify(value)}::jsonb, true) WHERE id = ${ctx.structureId}`);
  return { ok: true, status: 200, replyWindow: { days: n, declared: true, declaredAt: value.declaredAt, defaults: DEFAULT_REPLY_DAYS } };
}

/**
 * The next action of a SOCIAL referral (same vocabulary as referrals.js nextActionOf). `acknowledgedAt`: when the receiver confirmed reception (an
 * ACKNOWLEDGED event: the status stays SENT, the database list of statuses is unchanged). `hasNext`: a documented follow-up referral exists.
 * @returns {{ nextAction: { code: string, by: string, dueAt?: any } | null, needsFollowUp: boolean }}
 */
export function socialNextActionOf(r, { hasNext = false, now = new Date() } = {}) {
  const at = (d) => (d ? new Date(d).getTime() : null); const n = now.getTime();
  const olderThan = (d, days) => at(d) !== null && at(d) < n - days * day;
  const late = at(r.dueAt) !== null && at(r.dueAt) < n;
  switch (r.status) {
    case 'PENDING_CITIZEN': return { nextAction: { code: 'CITIZEN_DECIDE', by: 'CITIZEN', dueAt: r.claimExpiresAt || null }, needsFollowUp: false };
    case 'SENT': return { nextAction: { code: r.acknowledgedAt ? 'RECEIVER_ANSWER' : 'RECEIVER_ACKNOWLEDGE', by: 'RECEIVER', dueAt: r.dueAt || null }, needsFollowUp: late };
    case 'ACCEPTED': return { nextAction: { code: 'RECEIVER_RESULT', by: 'RECEIVER' }, needsFollowUp: olderThan(r.respondedAt, FOLLOW_UP_DAYS) };
    case 'DECLINED': case 'EXPIRED':
      if (hasNext) return { nextAction: null, needsFollowUp: false };
      return { nextAction: { code: 'SENDER_NEXT', by: 'SENDER' }, needsFollowUp: olderThan(r.respondedAt || r.closedAt, FOLLOW_UP_DAYS) };
    default: return { nextAction: null, needsFollowUp: false };
  }
}

/** the active administrators and unit managers of a structure (the backup of every stalled item) */
export async function backupManagers(db, structureId) {
  const units = await caseworkSchemaInstalled(db);
  return rowsOf(await db.execute(sql`SELECT DISTINCT u.id, coalesce(nullif(btrim(p."displayName"), ''), 'Membre ' || right(u.id, 4)) AS label FROM "ProUser" u LEFT JOIN "ProProfile" p ON p."proUserId" = u.id
    WHERE u."structureId" = ${structureId} AND u.status = 'active' AND (upper(u.role) = 'STRUCTURE_ADMIN'
      ${units ? sql`OR EXISTS (SELECT 1 FROM "OrgUnitMember" om WHERE om."proUserId" = u.id AND om."structureId" = ${structureId} AND om."roleInUnit" = 'MANAGER'
        AND om."validFrom" <= now() AND (om."validTo" IS NULL OR om."validTo" > now()))` : sql``})
    ORDER BY 2 LIMIT 50`));
}

/** the member responsible for the next step on OUR side: the first active one of the candidates, else the managers (never a departed member) */
/** R11-H (AUD-225): the member who holds an item on our side, kept as a NON-enumerable property (never serialised) so a unit manager's view can be
 * scoped to their units without sending colleagues' ids @param {string | null | undefined} owner @param {Record<string, any>} item */
function withOwner(owner, item) { Object.defineProperty(item, 'ownerProUserId', { value: owner || null, enumerable: false }); return item; }

function responsibleOf(candidates, members, managers) {
  for (const id of candidates) { const m = id && members.get(id); if (m) return { kind: 'MEMBER', id, label: m }; }
  return managers.length ? { kind: 'MANAGERS', count: managers.length } : { kind: 'NONE' };
}

/**
 * The stalled referrals of the caller's organisation (both families; as sender and as receiver). An administrator sees every item; another member sees
 * the items they are responsible for (proposed by them, or — pro family, receiving side — on a case assigned to them). Codes, ids and dates only.
 * @returns {Promise<Array<{ what: string, family: 'pro' | 'social', side: 'SENDER' | 'RECEIVER', referralId: string, status: string, why: string, next: string,
 *   nextAction: string | null, dueAt: any, since: any, days: number, responsible: any, backup: any }>>}
 */
export async function stalledReferralItems(ctx, db = defaultDb, { now = new Date(), limit = 200 } = {}) {
  const admin = String(ctx?.role || '').toUpperCase() === 'STRUCTURE_ADMIN';
  const members = new Map(rowsOf(await db.execute(sql`SELECT u.id, coalesce(nullif(btrim(p."displayName"), ''), 'Membre ' || right(u.id, 4)) AS label FROM "ProUser" u
    LEFT JOIN "ProProfile" p ON p."proUserId" = u.id WHERE u."structureId" = ${ctx.structureId} AND u.status = 'active'`)).map((m) => [m.id, m.label]));
  const managers = await backupManagers(db, ctx.structureId);
  const backup = managers.length ? { kind: 'MANAGERS', count: managers.length } : { kind: 'NONE' };
  const { nextActionOf } = await import('./referrals.js');
  const days = (d) => Math.max(0, Math.floor((now.getTime() - new Date(d).getTime()) / day));
  const items = [];
  // ── pro family (HDS referral of a dossier). The chain columns exist since 0047 (followed = a later referral follows it).
  const chain = (await referralChainSchema(db)).chain === true;
  const pro = rowsOf(await db.execute(sql`SELECT r.id, r.status, r."fromStructureId", r."toStructureId", r."createdByProUserId", r."dueAt", r."sentAt", r."respondedAt", r."closedAt", r."createdAt",
      ${chain ? sql`r."suggestedStructureId", EXISTS (SELECT 1 FROM "Referral" n WHERE n."previousReferralId" = r.id AND n.status <> 'CANCELLED')` : sql`NULL::text AS "suggestedStructureId", FALSE`} AS followed,
      sc."assigneeProUserId" AS "senderAssignee",
      (SELECT rc."assigneeProUserId" FROM "ProCase" rc WHERE rc."sharedDiagnosticId" = r."sharedDiagnosticId" AND rc."structureId" = r."toStructureId" LIMIT 1) AS "receiverAssignee"
    FROM "Referral" r LEFT JOIN "ProCase" sc ON sc.id = r."fromCaseId"
    WHERE (r."fromStructureId" = ${ctx.structureId} OR (r."toStructureId" = ${ctx.structureId} AND r."sentAt" IS NOT NULL))
      AND r.status IN ('SENT', 'ACKNOWLEDGED', 'NEEDS_INFO', 'ACCEPTED', 'DECLINED', 'EXPIRED')
    ORDER BY r."createdAt" LIMIT ${limit}`));
  for (const r of pro) {
    const sender = r.fromStructureId === ctx.structureId;
    const flag = nextActionOf(r, { hasNext: Boolean(r.followed), now });
    if (!flag.needsFollowUp || !flag.nextAction) continue;
    // the move is ours? the receiver's inbox is not flagged for a referral it declined (the next move is the sender's), as listBox
    const ours = (sender && flag.nextAction.by === 'SENDER') || (!sender && flag.nextAction.by === 'RECEIVER');
    if (!sender && !ours) continue;
    const candidates = sender ? [r.createdByProUserId, r.senderAssignee] : [r.receiverAssignee];
    const responsible = ours ? responsibleOf(candidates, members, managers) : { kind: 'OTHER_ORGANISATION' };
    if (!admin && !(responsible.kind === 'MEMBER' && responsible.id === ctx.userId) && !(sender && r.createdByProUserId === ctx.userId)) continue;
    const since = flag.nextAction.by === 'SENDER' ? (r.respondedAt || r.closedAt) : r.status === 'ACCEPTED' ? r.respondedAt : (r.dueAt || r.sentAt);
    items.push(withOwner(sender ? r.createdByProUserId : r.receiverAssignee, { what: 'REFERRAL', family: 'pro', side: sender ? 'SENDER' : 'RECEIVER', referralId: r.id, status: r.status,
      why: r.status === 'ACCEPTED' ? 'ACCEPTED_NO_STEP' : ['DECLINED', 'EXPIRED'].includes(r.status) ? 'ENDED_WITHOUT_FOLLOW_UP' : 'NO_ANSWER_IN_WINDOW',
      next: ours ? 'OUR_ORGANISATION' : 'OTHER_ORGANISATION', nextBy: flag.nextAction.by, nextAction: flag.nextAction.code, dueAt: flag.nextAction.dueAt || null, since, days: days(since || r.createdAt), responsible, backup }));
  }
  // ── social family (non-HDS): the acknowledgement is an event; the documented follow-up link is the audit row SOCIAL_REFERRAL_FOLLOW_UP_PROPOSED
  const socialOn = await (await import('./social-referrals.js')).socialReferralsAvailable(db);
  const social = !socialOn ? [] : rowsOf(await db.execute(sql`SELECT r.id, r.status, r."fromStructureId", r."toStructureId", r."createdByProUserId", r."dueAt", r."sentAt", r."respondedAt", r."closedAt", r."createdAt", r."claimExpiresAt",
      (SELECT min(e."createdAt") FROM "SocialReferralEvent" e WHERE e."referralId" = r.id AND e."toStatus" = 'ACKNOWLEDGED') AS "acknowledgedAt",
      EXISTS (SELECT 1 FROM "AuditLog" a JOIN "SocialReferral" n ON n.id = a.entity_id WHERE a.action = 'SOCIAL_REFERRAL_FOLLOW_UP_PROPOSED' AND a.details->>'previousReferralId' = r.id AND n.status <> 'CANCELLED') AS followed
    FROM "SocialReferral" r
    WHERE (r."fromStructureId" = ${ctx.structureId} OR (r."toStructureId" = ${ctx.structureId} AND r."sentAt" IS NOT NULL))
      AND r.status IN ('SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED') ORDER BY r."createdAt" LIMIT ${limit}`));
  for (const r of social) {
    const sender = r.fromStructureId === ctx.structureId;
    const flag = socialNextActionOf(r, { hasNext: Boolean(r.followed), now });
    if (!flag.needsFollowUp || !flag.nextAction) continue;
    const ours = (sender && flag.nextAction.by === 'SENDER') || (!sender && flag.nextAction.by === 'RECEIVER');
    if (!sender && !ours) continue;
    const responsible = ours ? responsibleOf(sender ? [r.createdByProUserId] : [], members, managers) : { kind: 'OTHER_ORGANISATION' };
    if (!admin && !(responsible.kind === 'MEMBER' && responsible.id === ctx.userId) && !(sender && r.createdByProUserId === ctx.userId)) continue;
    const since = flag.nextAction.by === 'SENDER' ? (r.respondedAt || r.closedAt) : r.status === 'ACCEPTED' ? r.respondedAt : (r.dueAt || r.sentAt);
    items.push(withOwner(sender ? r.createdByProUserId : null, { what: 'SOCIAL_REFERRAL', family: 'social', side: sender ? 'SENDER' : 'RECEIVER', referralId: r.id, status: r.status,
      why: r.status === 'ACCEPTED' ? 'ACCEPTED_NO_STEP' : ['DECLINED', 'EXPIRED'].includes(r.status) ? 'ENDED_WITHOUT_FOLLOW_UP' : 'NO_ANSWER_IN_WINDOW',
      next: ours ? 'OUR_ORGANISATION' : 'OTHER_ORGANISATION', nextBy: flag.nextAction.by, nextAction: flag.nextAction.code, dueAt: flag.nextAction.dueAt || null, since, days: days(since || r.createdAt), responsible, backup }));
  }
  return items;
}
