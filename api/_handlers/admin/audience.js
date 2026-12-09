// @ts-nocheck
import logger from '../../_utils/logger.js';
import { adminGate } from '../../_utils/admin-gate.js';
import { db } from '../../../src/db/index.js';
import { audienceCsv, audienceReport } from '../../_services/audience.js';

/**
 * A18 (docs/adr/ADR-024-first-party-audience-measurement.md) — GET /api/admin/audience[?days=30][&format=csv]: the first-party audience counters by day,
 * route template and language. A named administrator session WITH MFA; capability public.audience_measurement (route map). Every cell and marginal below
 * 5 is suppressed in the JSON and in the CSV export (api/_services/audience.js). Counts are page views, never persons. Nothing is written.
 */
export default async function handler(req, res, deps = {}) {
  const auth = await (deps.gate || adminGate)(req, res, { write: true }); if (!auth) return undefined;
  if (req.method !== 'GET') { res.setHeader?.('Allow', 'GET'); return res.status(405).json({ error: 'Method not allowed' }); }
  try {
    const url = new URL(req.url || '/', 'http://x');
    const report = await (deps.report || audienceReport)({ db: deps.db || db, days: Number(url.searchParams.get('days') || 30) });
    if (url.searchParams.get('format') === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="audience_${report.from}_${report.to}.csv"`);
      return res.status(200).send(audienceCsv(report));
    }
    return res.status(200).json(report);
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[audience] report failed');
    return res.status(500).json({ error: 'AUDIENCE_REPORT_FAILED', message: 'Les compteurs d’audience n’ont pas pu être lus. Réessayez.' });
  }
}
