// @ts-nocheck
import logger from '../../_utils/logger.js';
import { getCronAuth, scheduledByVercel } from '../../_utils/cronAuth.js';
import { runReferralTimeouts } from '../../_services/referrals.js';
import { runSocialReferralTimeouts } from '../../_services/social-referrals.js';
import { startCronRun, finishCronRun, countsOnly } from '../../_utils/cron-run.js';
import { db } from '../../../src/db/index.js';
import { capabilityOpen } from '../../_utils/capabilities.js';

/**
 * AUD-021 / AUD-022 (R11 audit): the case-work sweeps ride on this existing daily job (the cron budget of vercel.json is fixed at twelve entries):
 * due-task reminders (in-app, deduplicated by the unread coalescing) and the expiry of acknowledgement requests whose deadline passed (until now only
 * on read). Only while pro.case_management is open; on a database without the R11 tables (0066) they are skipped, never failed. Counts only.
 */
export async function runCaseworkSweeps({ open = capabilityOpen('pro.case_management'), deps = {} } = {}) {
  if (!open) return { caseworkSkipped: 'CAPABILITY_CLOSED' };
  const out = {};
  try {
    const { sendDueTaskReminders } = deps.tasks || (await import('../../_services/casework-tasks.js'));
    const r = await sendDueTaskReminders(deps.db || db, deps.send ? { send: deps.send } : {});
    out.dueTasks = r.due; out.dueTaskReminders = r.sent; out.dueTaskReminderFailed = r.due - r.sent;
  } catch (e) { out.dueTasksSkipped = e?.code === '42P01' || e?.cause?.code === '42P01' ? 'NO_TABLE' : 'FAILED'; }
  try {
    const { expireDue } = deps.acks || (await import('../../_services/case-acknowledgements.js'));
    out.acknowledgementsExpired = await expireDue(deps.db || db);
  } catch (e) { out.acknowledgementsSkipped = e?.code === '42P01' || e?.cause?.code === '42P01' ? 'NO_TABLE' : 'FAILED'; }
  return out;
}

/**
 * R12 P8-SEL (owner decision 02/12/2026, D-2026-12-02-01): the orientation-selection sweeps ride on this daily job too (fixed cron budget) — only while
 * pro.orientation_selections is open:
 *   - the discreet in-app reminder 30 days before an independent selection's 365-day expiry (selection_expiring, once per basket and retention cycle);
 *   - the backstop of the access-withdrawal rule: a basket linked to a case its organisation can no longer reach is deleted (every withdrawal path already
 *     does it in its own transaction; this catches a path that did not). Counts only; skipped (never failed) on a database without 0071.
 */
export async function runSelectionSweeps({ open = capabilityOpen('pro.orientation_selections'), deps = {} } = {}) {
  if (!open) return { selectionsSkipped: 'CAPABILITY_CLOSED' };
  const out = {};
  const svc = deps.baskets || (await import('../../_services/orientation-basket.js'));
  try {
    const r = await svc.sendExpiryReminders(deps.db || db, deps.send ? { send: deps.send } : {});
    out.selectionsExpiring = r.due; out.selectionExpiryReminders = r.sent;
  } catch (e) { out.selectionRemindersSkipped = e?.code === '42703' || e?.cause?.code === '42703' ? 'NO_COLUMN' : 'FAILED'; }
  try { out.selectionsShredded = await svc.shredUnreachableLinkedBaskets(deps.db || db); } catch { out.selectionShredSkipped = 'FAILED'; }
  return out;
}

/** PKG-4 / R10 — referral acknowledgement timeouts (GET|POST /api/cron/referral-timeouts, CRON_SECRET): notify the sender once when overdue, expire 14 days later (grant revoked). */
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!getCronAuth(req).ok) return res.status(401).json({ error: 'Unauthorized' });   // CRON_SECRET only (Vercel Cron sends it; a user-agent proves nothing)
  // RA-03: a run record around the job (the job itself, api/_services/referrals.js, is unchanged) — counts only, no referral or person identifier
  const startedAtMs = Date.now();
  const cronRunId = await startCronRun(db, 'referral-timeouts', { trigger: scheduledByVercel(req) ? 'vercel-cron' : 'manual' });
  try {
    // G14-PS: the social referrals' timeouts run in the same job (counts only; skipped on a database without 0061)
    const summary = { ...(await runReferralTimeouts()), ...(await runSocialReferralTimeouts().catch(() => ({ socialSkipped: 'FAILED' }))),
      ...(await runCaseworkSweeps().catch(() => ({ caseworkSkipped: 'FAILED' }))), ...(await runSelectionSweeps().catch(() => ({ selectionsSkipped: 'FAILED' }))) };
    logger.info(summary, '[Cron] referral timeouts');
    const failed = Number(summary?.expiredNoticeFailed || 0) + Number(summary?.pendingCitizenNoticeFailed || 0) + Number(summary?.overdueRetry || 0);
    await finishCronRun(db, cronRunId, summary?.skipped ? { status: 'skipped', skipReason: String(summary.skipped), startedAtMs, metrics: countsOnly(summary) }
      : { status: failed > 0 ? 'partial' : 'success', startedAtMs, metrics: countsOnly(summary) });
    return res.status(200).json({ ok: true, ...summary });
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[Cron] referral timeouts failed');
    await finishCronRun(db, cronRunId, { status: 'failed', startedAtMs, error: error?.name || 'Error' });
    return res.status(500).json({ error: 'Cron referral timeouts failed.' });
  }
}
