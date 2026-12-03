// @ts-nocheck
import { logProAudit, requireProStructureContext } from '../../_utils/auth.js';
import { clientIp } from '../../_utils/client-ip.js';
import { checkRateLimit, getRateLimitStatus } from '../../_utils/rateLimit.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { setReplyWindow } from '../../_services/referral-lifecycle.js';
import { exportOrganization, getProfile, propose, requestOrganizationClosure, withdraw } from '../../_services/structure-proposals.js';

/**
 * PKG-4 / E02 E05 E08 — Espace Structure profile (api/_services/structure-proposals.js holds every rule).
 *   GET                -> current public record + proposals         GET ?export=1 -> the organization's own data (administrators)
 *   POST { action: 'propose', field, value } | { action: 'withdraw', id }   -> proposals go to the ADA review queue; nothing is published directly (D-5)
 *   POST { action: 'reply_window', days: 2..30 | null }   -> R11-M: the declared reply window for referrals received (administrators; not a legal deadline)
 *   POST { action: 'request_closure', reason, waiveRestitutionWindow? }   -> PKG-11 / E08: ask ADA to close the space and erase the organization's data (administrators;
 *        two ADA reviewers decide; R12 T4: not before 30 days unless the requesting administrator waives it — « export effectué, effacement immédiat demandé »)
 */
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  const send = (out) => (out.ok === false ? res.status(out.status || 400).json({ error: out.code, message: out.message }) : res.status(out.status || 200).json((({ ok, status, ...b }) => b)(out)));
  if (req.method === 'GET') {
    if (String(req.query?.export || '') === '1') {
      // A23: exports have a tighter per-member budget than ordinary reads
      const limit = await checkRateLimit('PRO_EXPORT', `pro:${ctx.userId}`);
      if (!limit.allowed) return res.status(getRateLimitStatus(limit)).json({ ...(limit.error || { error: 'Too Many Requests' }), code: 'PRO_RATE_LIMITED', scope: 'PRO_EXPORT' });
      const out = await exportOrganization(ctx);
      if (out.ok) {
        res.setHeader('Content-Disposition', 'attachment; filename="export-structure.json"');
        // A15: the export of an organization's data is itself journalised (who, when, how much — never the content)
        const e = out.export;
        await logProAudit('ORGANIZATION_EXPORTED', ctx.userId, ctx.structureId, { members: e.team.length, services: e.services.length, absences: e.absences.length, selections: e.selections.length, journalLines: e.journal.length,
          // R12 T4: the role-3 blocks (counts only, never their content)
          orgUnits: e.organisation.units.length, unitMemberships: e.organisation.memberships.length, functions: e.organisation.functions.length,
          receptionDays: Object.keys(e.receptionCounts).length, collectiveActions: e.collectiveActions.length, allocationRecords: e.allocation.records.length,
          pilotageSnapshots: e.pilotageAbsSnapshots.length, workspacePreferences: e.workspacePreferences.length }, clientIp(req));
      }
      return send(out);
    }
    return send(await getProfile(ctx));
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const b = req.body || {};
  if (b.action === 'propose') return send(await propose(b, ctx));
  if (b.action === 'withdraw') return send(await withdraw(b.id, ctx));
  if (b.action === 'request_closure') return send(await requestOrganizationClosure(b, ctx));
  // R11-M (D1-§11B-08): the organisation's usual reply window for referrals it receives — an operational commitment, not a legal deadline (administrators)
  if (b.action === 'reply_window') {
    const out = await setReplyWindow(ctx, b.days ?? null);
    if (out.ok) await logProAudit('REFERRAL_REPLY_WINDOW_DECLARED', ctx.userId, ctx.structureId, { days: out.replyWindow.days }, clientIp(req));
    return send(out);
  }
  return res.status(400).json({ error: 'INVALID_ACTION' });
}

export default withProRdvHandler('pro.structure', handler);
