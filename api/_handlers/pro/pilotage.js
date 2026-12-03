// @ts-nocheck
/**
 * R11-M — « Pilotage » of an organisation (directive 03 §13; directive 01 §9 PRO-07; addendum 02 §6). Capability pro.outcome_measurement (outside the
 * AIPD: a new measurement processing, closed until its line is signed) on top of pro.structure_admin. Rules: api/_services/outcome-metrics.js.
 *   GET ?view=caseload                         the caller's own counts (any active member; never a colleague's)
 *   GET ?view=structure&period=month|quarter|year|month_to_date   the dashboard: structure administrators read the structure, a unit manager the
 *                                              aggregates of their units' members and cases (same suppression); classification INTERNAL_RESTRICTED
 *   GET ?format=abs[&period=quarter]           the ABS-compatible CSV of the last complete calendar quarter (one time grain: differencing protection) —
 *                                              its own switch pro.outcome_measurement_export too (R12 AIPD review: 503 CAPABILITY_NOT_OPEN, nothing
 *                                              frozen or journalised while closed); structure administrators only; ANONYMOUS_AGGREGATE (k distinct people, complementary suppression); FROZEN on
 *                                              its first export (later exports of the quarter return the same file: PilotageAbsSnapshot); export
 *                                              budget; journalised BEFORE the file leaves, refused (503) if the journal cannot be written — AuditLog
 *                                              rows are kept AUDIT_LOG_DAYS = 365 days (api/_services/retention-policy.js)
 * The aggregate « Impact » report (pro/reports) is unchanged: this is not a second copy of it.
 */
import { requireProStructureContext } from '../../_utils/auth.js';
import { clientIp } from '../../_utils/client-ip.js';
import { checkRateLimit, getRateLimitStatus } from '../../_utils/rateLimit.js';
import { OUTCOME_EXPORT_CAPABILITY, requireCapability, withCapability } from '../../_utils/capabilities.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { caseload, exportAbs, structurePilotage } from '../../_services/outcome-metrics.js';
import { requireLegalBasis } from '../../_services/legal-basis.js';

const QUERY = ['view', 'period', 'format'];

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const q = req.query || {};
  const extra = Object.keys(q).filter((k) => !QUERY.includes(k));
  if (extra.length) return res.status(400).json({ error: 'FIELD_NOT_ALLOWED', fields: extra });
  // R12 AIPD review (03/12/2026): the export has its own switch — pro.outcome_measurement opens the views only. Refused before any database access, the
  // export budget, the computation, the freeze and the journal (the service checks it again: exportAbs → 503 CAPABILITY_NOT_OPEN)
  if (String(q.format || '') === 'abs' && !requireCapability(res, OUTCOME_EXPORT_CAPABILITY)) return undefined;
  // R12 (owner decision 02/12/2026): the structure (controller) must have recorded its legal basis for this processing before any real use — every view
  // and the export are refused until then (403 LEGAL_BASIS_NOT_RECORDED, before any figure is read)
  const basis = await requireLegalBasis(ctx, 'pro.outcome_measurement');
  if (!basis.ok) return res.status(basis.status).json({ error: basis.code, message: basis.message, capability: basis.capability });
  const send = (out) => (out.ok === false ? res.status(out.status || 400).json({ error: out.code, message: out.message, ...(out.capability ? { capability: out.capability } : {}) }) : res.status(out.status || 200).json(Object.fromEntries(Object.entries(out).filter(([k]) => k !== 'ok' && k !== 'status'))));
  if (String(q.format || '') === 'abs') {
    const limit = await checkRateLimit('PRO_EXPORT', `pro:${ctx.userId}`);
    if (!limit.allowed) return res.status(getRateLimitStatus(limit)).json({ ...(limit.error || { error: 'Too Many Requests' }), code: 'PRO_RATE_LIMITED', scope: 'PRO_EXPORT' });
    // fail closed: the journal row is written before anything is sent; without it the export is refused (exportAbs → 503 PILOTAGE_EXPORT_AUDIT_FAILED)
    const out = await exportAbs(ctx, { period: q.period === undefined ? undefined : String(q.period) }, clientIp(req));
    if (!out.ok) return send(out);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="indicateurs-abs-${out.period.label.replace(/[^0-9A-Za-z-]/g, '')}.csv"`);
    return res.status(200).send(out.csv);
  }
  const view = String(q.view || 'structure');
  if (view === 'caseload') return send(await caseload(ctx));
  if (view === 'structure') return send(await structurePilotage(ctx, { period: String(q.period || 'month') }));
  return res.status(400).json({ error: 'INVALID_VIEW' });
}

// outside the AIPD — refused before authentication and any database access while pro.outcome_measurement is closed
export default withCapability('pro.outcome_measurement', withProRdvHandler('pro.pilotage', handler));
