// @ts-nocheck
import logger from '../../_utils/logger.js';
import { adminGate } from '../../_utils/admin-gate.js';
import { db } from '../../../src/db/index.js';
import { kv } from '../../_utils/kv.js';
import { env } from '../../_utils/env.js';
import { buildOpsOverview } from '../../_services/ops-overview.js';

/**
 * R11-F (D4 § 8, § 45) — GET /api/admin/ops-overview: the unified read-only operations overview (api/_services/ops-overview.js). A named administrator
 * session WITH MFA (it shows the security posture and the support workload); nothing is written, nothing is sent, no provider is called.
 */
export default async function handler(req, res) {
  const auth = await adminGate(req, res, { write: true }); if (!auth) return;
  try {
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
    const overview = await buildOpsOverview({ db, kv, env: process.env, release: env.sentry?.release ?? null, environment: env.sentry?.environment ?? null });
    return res.status(200).json(overview);
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[OpsOverview] failed');
    return res.status(500).json({ error: 'OPS_OVERVIEW_FAILED', message: 'La vue d’ensemble des opérations n’a pas pu être lue. Réessayez.' });
  }
}
