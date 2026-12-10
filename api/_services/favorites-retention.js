// @ts-nocheck
/**
 * R13 closure — C10 favourites: removal after 12 months of account inactivity, ALWAYS preceded by an advance notice (owner retention proposal of
 * 10/12/2026, « proposée, en attente de validation du responsable » — retention-policy.js FAVORITE_INACTIVE_DAYS / FAVORITE_NOTICE_LEAD_DAYS carry
 * pendingApproval, so nothing here runs until the owner validates the policy AND approves the step: dry run only).
 *
 *   inactivity   COALESCE(CitizenUser.lastSeenAt, createdAt) — the last successful sign-in (the same anchor as INACTIVE_ACCOUNT_DAYS)
 *   notice       an e-mail to the VERIFIED account address once the account has been inactive for FAVORITE_INACTIVE_DAYS − FAVORITE_NOTICE_LEAD_DAYS
 *                (335 days) and still holds favourites; its outcome is recorded in AuditLog (action FAVORITES_INACTIVITY_NOTICE, entity CitizenUser,
 *                outcome only — never an address). A failed or refused send is retried at most once every NOTICE_RETRY_DAYS days.
 *   removal      the favourites of an account inactive for FAVORITE_INACTIVE_DAYS (365) whose notice was ACCEPTED by the provider (PROVIDER_ACCEPTED,
 *                or TEST_RECORDED on a test outbox) after its last sign-in and at least FAVORITE_NOTICE_LEAD_DAYS (30) days ago. No accepted notice →
 *                nothing is removed (the favourites then go with the account, ON DELETE CASCADE). Signing in resets everything (the notice no longer
 *                counts: it predates the new activity).
 * Safeguards: an active legal hold on the account, a processing restriction or an open access / review request keeps the favourites (and no notice is sent).
 * The notices are sent only by the executing purge (gdpr-purge step favoritesInactiveDeleted, `before` hook, outside the deletion transaction): a deletion
 * is never announced that will not happen.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { policyDays } from './retention-policy.js';
import { CitizenFavorite, CitizenUser } from '../../src/db/schema.js';
import { sendMail as defaultSendMail } from '../_utils/mailer.js';
import { templates } from '../lib/email-service.js';
import { buildAppUrl } from '../_utils/user-auth.js';
import { citizenMailLanguage } from './mail-language.js';
import logger from '../_utils/logger.js';

export const FAVORITES_NOTICE_ACTION = 'FAVORITES_INACTIVITY_NOTICE';
/** a notice that counts: a real provider accepted it, or the LAB test outbox kept it — never a Mailjet SANDBOX validation (nothing reached the person) */
export const NOTICE_ACCEPTED = Object.freeze(['PROVIDER_ACCEPTED', 'TEST_RECORDED']);
/** the raw outcome of one sendMail() (api/_utils/mailer.js: PROVIDER_ACCEPTED, TEST_RECORDED, SANDBOX_VALIDATED, NOT_SENT, NOT_DELIVERED, INVALID…) @param {any} out */
export const noticeOutcome = (out) => (typeof out?.outcome === 'string' ? out.outcome : out?.delivered ? 'PROVIDER_ACCEPTED' : 'NOT_DELIVERED');
export const NOTICE_RETRY_DAYS = 7;
/** at most this many notices per run (Mailjet free plan: 200 e-mails a day for the whole service) */
export const NOTICE_BATCH = 50;
const DAY = 86_400_000;
/** @param {{ policy: any }} ctx @param {string} key */
const days = (ctx, key) => policyDays(ctx.policy, key);

const lastActive = sql`COALESCE(u."lastSeenAt", u."createdAt")`;
const accepted = sql.join(NOTICE_ACCEPTED.map((s) => sql`${s}`), sql`, `);

/** the account is not protected (hold, restriction, open access / review request) — `protectedSql(subject)` and `heldSql(...ids)` come from the purge job */
const safe = (deps) => sql`NOT ${deps.heldSql(sql`u.id`)} AND NOT ${deps.personProtectedSql(sql`u.id`)}`;

/** accounts holding favourites, inactive long enough to be told, not told since their last sign-in (alias u) */
export const noticeDueSql = (ctx, deps) => sql`u."emailVerifiedAt" IS NOT NULL
  AND ${lastActive} < ${new Date(ctx.now.getTime() - (days(ctx, 'FAVORITE_INACTIVE_DAYS') - days(ctx, 'FAVORITE_NOTICE_LEAD_DAYS')) * DAY)}
  AND EXISTS (SELECT 1 FROM "CitizenFavorite" f WHERE f."userId" = u.id)
  AND NOT EXISTS (SELECT 1 FROM "AuditLog" l WHERE l.action = ${FAVORITES_NOTICE_ACTION} AND l.entity = 'CitizenUser' AND l.entity_id = u.id
    AND l.timestamp > ${lastActive} AND (l.details->>'outcome' IN (${accepted}) OR l.timestamp > ${new Date(ctx.now.getTime() - NOTICE_RETRY_DAYS * DAY)}))
  AND ${safe(deps)}`;

/** accounts whose favourites may go: inactive FAVORITE_INACTIVE_DAYS, told (accepted) after the last sign-in and FAVORITE_NOTICE_LEAD_DAYS ago (alias u) */
export const removableSql = (ctx, deps) => sql`${lastActive} < ${ctx.cutoff('FAVORITE_INACTIVE_DAYS')}
  AND EXISTS (SELECT 1 FROM "AuditLog" l WHERE l.action = ${FAVORITES_NOTICE_ACTION} AND l.entity = 'CitizenUser' AND l.entity_id = u.id
    AND l.details->>'outcome' IN (${accepted}) AND l.timestamp > ${lastActive} AND l.timestamp < ${ctx.cutoff('FAVORITE_NOTICE_LEAD_DAYS')})
  AND ${safe(deps)}`;

const rowsOf = (r) => r?.rows || r || [];
const countOf = async (db, table, where) => Number((await db.select({ n: sql`count(*)::int` }).from(table).where(where))?.[0]?.n ?? 0);
/** the favourite's account is removable (correlated on CitizenFavorite.userId) */
const favoriteRemovableWhere = (ctx, deps) => sql`EXISTS (SELECT 1 FROM "CitizenUser" u WHERE u.id = ${CitizenFavorite.userId} AND ${removableSql(ctx, deps)})`;

/** favourites that the removal would delete now @returns {Promise<number>} */
export async function countRemovable(db, ctx, deps) {
  return countOf(db, CitizenFavorite, favoriteRemovableWhere(ctx, deps));
}
/** accounts that would be told now @returns {Promise<number>} */
export async function countNoticeDue(db, ctx, deps) {
  return countOf(db, CitizenUser, sql`EXISTS (SELECT 1 FROM "CitizenUser" u WHERE u.id = ${CitizenUser.id} AND ${noticeDueSql(ctx, deps)})`);
}
/** deletes the removable favourites @returns {Promise<number>} */
export async function deleteRemovable(db, ctx, deps) {
  const r = await db.delete(CitizenFavorite).where(favoriteRemovableWhere(ctx, deps));
  return Number(r?.rowCount ?? r?.length ?? 0);
}

/** « 12 janvier 2027 » (Paris) @param {Date} d */
const parisDate = (d) => d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });

/** the French text of the notice (no favourite, no record title: only the date and what to do) @param {Date} removalFrom */
export function favoritesNoticeText(removalFrom) {
  return [
    'Bonjour,',
    '',
    'Vous ne vous êtes pas connecté·e à votre compte AccesDirectAide depuis près d’un an.',
    `Vos favoris (la liste des fiches que vous avez gardées) seront effacés à partir du ${parisDate(removalFrom)}.`,
    '',
    'Pour les garder, il suffit de vous connecter avant cette date. Vous pouvez aussi les consulter ou les retirer vous-même dans « Mes favoris ».',
    'Le reste de votre compte n’est pas concerné par ce message.',
    '',
    `Se connecter : ${buildAppUrl('/compte/favoris')}`,
  ].join('\n');
}

/**
 * Sends the due notices (at most NOTICE_BATCH) and records each outcome. Never throws for one person; returns counts only.
 * @returns {Promise<{ due: number, accepted: number, failed: number }>}
 */
export async function sendFavoritesNotices(db, ctx, deps) {
  const sendMail = ctx.sendMail || deps.sendMail || defaultSendMail;
  const due = rowsOf(await db.execute(sql`SELECT u.id, u.email, ${lastActive} AS "lastActive" FROM "CitizenUser" u WHERE ${noticeDueSql(ctx, deps)}
    ORDER BY ${lastActive} LIMIT ${NOTICE_BATCH}`));
  const out = { due: due.length, accepted: 0, failed: 0 };
  for (const u of due) {
    let outcome = 'FAILED';
    try {
      const inactiveFrom = new Date(new Date(u.lastActive).getTime() + days(ctx, 'FAVORITE_INACTIVE_DAYS') * DAY);
      const removalFrom = new Date(Math.max(inactiveFrom.getTime(), ctx.now.getTime() + days(ctx, 'FAVORITE_NOTICE_LEAD_DAYS') * DAY));
      const mail = templates.accountNotice('favorites_inactivity_notice', await citizenMailLanguage(String(u.id), db), 'Vos favoris seront bientôt effacés - Accès Direct Aide',
        favoritesNoticeText(removalFrom), buildAppUrl('/compte/favoris'));
      outcome = noticeOutcome(await sendMail({ to: u.email, subject: mail.subject, text: mail.text, ...(mail.html ? { html: mail.html } : {}), category: 'favorites-retention',
        idempotencyKey: `favorites-notice/${u.id}/${new Date(u.lastActive).getTime()}` }));
    } catch (error) { logger.warn({ err: { name: error?.name } }, '[favorites-retention] notice failed'); }
    if (NOTICE_ACCEPTED.includes(outcome)) out.accepted += 1; else out.failed += 1;
    await db.execute(sql`INSERT INTO "AuditLog" (id, action, actor, entity, entity_id, details, ip_hash, timestamp)
      VALUES (${crypto.randomUUID()}, ${FAVORITES_NOTICE_ACTION}, 'cron/gdpr-purge', 'CitizenUser', ${String(u.id)}, ${JSON.stringify({ outcome })}::jsonb, 'SYSTEM', ${ctx.now})`);
  }
  return out;
}
