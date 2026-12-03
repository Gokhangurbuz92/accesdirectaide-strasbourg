/**
 * R11-P — the composed workspace of the signed-in ADA Pro member (route pro/workspace; capabilities pro.account + pro.workspace_v2).
 *
 *   GET                                       the composition (navigation, dashboard widgets, shortcuts, tools, templates) + saved preferences
 *   GET ?export=1                             art. 15 (CR-01 C2, cgu-pro v15 org_access_v15): the member's OWN organisation data, history included (JSON
 *                                             attachment; tight PRO_EXPORT budget; journalised)
 *   PUT { layout?, savedViews? }              save the member's own widget order / hidden widgets and saved views (authorised items only)
 *
 * The composition never grants anything: every route keeps its own server-side checks (api/_services/pro-workspace.js).
 */
import logger from '../../_utils/logger.js';
import { requireProAuth, requireProStructureContext } from '../../_utils/auth.js';
import { withProRateLimit } from '../../_utils/pro-rate-limit.js';
import { clientIp } from '../../_utils/client-ip.js';
import { saveWorkspacePreferences, workspaceOwnExport, workspaceView } from '../../_services/pro-workspace.js';

/** @param {any} req */
const isExport = (req) => String(req.query?.export || '') === '1';

/**
 * @param {import('../../_utils/http-types').ApiRequest} req
 * @param {import('../../_utils/http-types').ApiResponse} res
 */
async function handler(req, res) {
  const proCtx = requireProStructureContext(req, res);
  if (!proCtx) return;
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET' && isExport(req)) {
      const out = await workspaceOwnExport(proCtx, undefined, clientIp(req));
      if (out.status === 200) res.setHeader('Content-Disposition', 'attachment; filename="export-mon-organisation.json"');
      return res.status(out.status).json(out.body);
    }
    if (req.method === 'GET') {
      const out = await workspaceView(proCtx);
      return res.status(out.status).json(out.body);
    }
    if (req.method === 'PUT') {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const out = await saveWorkspacePreferences(proCtx, body, clientIp(req));
      return res.status(out.status).json(out.body);
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    logger.error({ err: error }, '[pro/workspace] failure');
    return res.status(500).json({ error: 'INTERNAL_ERROR', code: 'INTERNAL_ERROR' });
  }
}

// the console reads it once per session (ProLayout), not on every page: the ordinary per-member read / write budgets; the export has the tight PRO_EXPORT budget
export default requireProAuth(withProRateLimit('pro.workspace', handler, { action: 'PRO_EXPORT', methods: ['GET'], when: isExport }));
