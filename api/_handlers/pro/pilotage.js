// @ts-nocheck
/**
 * R11-M — « Pilotage » of an organisation (directive 03 §13; directive 01 §9 PRO-07; addendum 02 §6). Capability pro.outcome_measurement (outside the
 * AIPD: a new measurement processing, closed until its line is signed) on top of pro.structure_admin. Rules: api/_services/outcome-metrics.js.
 *   GET ?view=caseload                         the caller's own counts (any active member; never a colleague's)
 *   GET ?view=structure&period=month|quarter|year|month_to_date   the organisation dashboard (administrators and unit managers)
 *   GET ?format=abs&period=month|quarter|year  the ABS-compatible CSV of a complete period (managers; export budget; journalised without content)
 * The aggregate « Impact » report (pro/reports) is unchanged: this is not a second copy of it.
 */
import { logProAudit, requireProStructureContext } from '../../_utils/auth.js';
import { clientIp } from '../../_utils/client-ip.js';
import { checkRateLimit, getRateLimitStatus } from '../../_utils/rateLimit.js';
import { withCapability } from '../../_utils/capabilities.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { absCsv, caseload, structurePilotage } from '../../_services/outcome-metrics.js';

const QUERY = ['view', 'period', 'format'];

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const q = req.query || {};
  const extra = Object.keys(q).filter((k) => !QUERY.includes(k));
  if (extra.length) return res.status(400).json({ error: 'FIELD_NOT_ALLOWED', fields: extra });
  const send = (out) => (out.ok === false ? res.status(out.status || 400).json({ error: out.code, message: out.message }) : res.status(out.status || 200).json(Object.fromEntries(Object.entries(out).filter(([k]) => k !== 'ok' && k !== 'status'))));
  if (String(q.format || '') === 'abs') {
    const limit = await checkRateLimit('PRO_EXPORT', `pro:${ctx.userId}`);
    if (!limit.allowed) return res.status(getRateLimitStatus(limit)).json({ ...(limit.error || { error: 'Too Many Requests' }), code: 'PRO_RATE_LIMITED', scope: 'PRO_EXPORT' });
    const out = await absCsv(ctx, { period: String(q.period || 'quarter') });
    if (!out.ok) return send(out);
    await logProAudit('PILOTAGE_ABS_EXPORTED', ctx.userId, ctx.structureId, { period: out.period.label, rows: out.rows }, clientIp(req));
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
