// @ts-nocheck
import { logProAudit, requireProStructureContext } from '../../_utils/auth.js';
import { clientIp } from '../../_utils/client-ip.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { listDeclarations, recordDeclaration } from '../../_services/legal-basis.js';

/**
 * R12 (owner decision 02/12/2026, D-2026-12-02-01) — the structure's legal-basis declarations for Pilotage and Sélections (api/_services/legal-basis.js).
 *   GET                                                         -> the structure's declarations (any active member) and whether the caller may declare
 *   POST { capability, legalBasis: e|c|f|b, liaReference?, art9Condition?, art9Reference?, linkedRetentionDays?, linkedRetentionReference?, confirmTextVersion,
 *          conditionsVersion, annexVersion }
 *                                                               -> a structure administrator records or updates one; journalised (AuditLog LEGAL_BASIS_DECLARED:
 *                                                                  codes and versions, never the references' text). No ADA-side approval.
 *                                                                  D0303: conditionsVersion / annexVersion = the structure's acceptance of the
 *                                                                  current conditions-structures and annex 2E (required, stored, journalised).
 * Gated on pro.structure_admin only (api/_utils/capabilities.js ROUTE_CAPABILITIES), so that GET always answers. R12 AIPD review (03/12/2026): a POST
 * records the acceptance of conditions-structures v12 / annex 2E v2, which are in force only once Sélections or Pilotage is open (they open in the release
 * that publishes v12): until then it is refused 503 TERMS_NOT_IN_FORCE by the service, before any database access and without a journal row. A structure
 * declares in that release, before its first real use (the use itself stays behind LEGAL_BASIS_NOT_RECORDED).
 */
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  const send = (out) => (out.ok === false
    ? res.status(out.status || 400).json({ error: out.code, message: out.message, ...(out.field ? { field: out.field } : {}) })
    : res.status(out.status || 200).json(Object.fromEntries(Object.entries(out).filter(([k]) => !['ok', 'status', 'previous'].includes(k)))));
  if (req.method === 'GET') return send(await listDeclarations(ctx));
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const out = await recordDeclaration(ctx, req.body || {});
  if (out.ok) {
    const d = out.declaration;
    await logProAudit('LEGAL_BASIS_DECLARED', ctx.userId, ctx.structureId, {
      capability: d.capability, legalBasis: d.legalBasis, liaRecorded: Boolean(d.liaReference), art9Condition: d.art9Condition, textVersion: d.textVersion, linkedRetentionDays: d.linkedRetention?.days ?? null,
      conditionsVersion: d.conditionsVersion, annexVersion: d.annexVersion,
      previousLegalBasis: out.previous?.legalBasis ?? null, previousArt9Condition: out.previous?.art9Condition ?? null,
    }, clientIp(req));
  }
  return send(out);
}

export default withProRdvHandler('pro.legal-basis', handler);
