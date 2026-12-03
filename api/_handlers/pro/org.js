/**
 * R11-P — the structure's internal organisation (route pro/org; capabilities pro.structure_admin + pro.workspace_v2). api/_services/pro-org.js.
 *
 *   GET ?view=overview                     units, memberships (with validity), functions, members (administrator; a unit MANAGER reads without e-mails)
 *   GET ?view=library                      occupational library + organisation templates (codes and French source labels)
 *   GET ?view=readiness                    readiness checks (allocation eligibility module) + service-pool suggestions
 *   GET ?view=absences&days=60             absences, closures, temporary / replacement assignments, coverage
 *   GET ?view=preview&key=…&units=…&services=…   what a template would create (administrator)
 *   POST { op: 'template.apply', key, version, hash, units?, services?, mapFunctions?, confirm: true }
 *   POST { op: 'unit', id?, kind, name, parentId?, siret?, finessEt?, isActive?, endMemberships? }
 *   POST { op: 'membership', unitId, proUserId, roleInUnit?, assignmentKind?, validFrom?, validTo?, replacesProUserId? }
 *   POST { op: 'membership.end', membershipId }
 *   POST { op: 'functions', proUserIds, add?, remove?, primary?, confirm?, exceptionCode? }
 *   POST { op: 'functions.confirm', proUserIds? | all: true }
 *   POST { op: 'member.revoke', proUserId }
 *   POST { op: 'pool', serviceId, proUserIds }
 * Writes: the structure's administrator only. Another structure's object answers 404.
 */
import logger from '../../_utils/logger.js';
import { requireProAuth, requireProStructureContext } from '../../_utils/auth.js';
import { withProRateLimit } from '../../_utils/pro-rate-limit.js';
import { clientIp } from '../../_utils/client-ip.js';
import { caseworkSchemaInstalled } from '../../_utils/schema-features.js';
import { db } from '../../../src/db/index.js';
import * as org from '../../_services/pro-org.js';
import { requireStructureTerms, sendStructureTermsRefusal } from '../../_services/structure-terms.js';

/** R12 (03/12/2026): creating or modifying units, memberships, functions, templates and pools needs the structure's acceptance of the conditions-structures
 * version in force (role-3 clauses, art. 28(3)); ending a membership and revoking a member never depend on it */
const TERMS_GATED = new Set(['template.apply', 'unit', 'membership', 'functions', 'functions.confirm', 'pool']);

/** @param {any} res @param {{ status: number, body: any }} out */
const send = (res, out) => res.status(out.status).json(out.body);

/**
 * @param {import('../../_utils/http-types').ApiRequest} req
 * @param {import('../../_utils/http-types').ApiResponse} res
 */
async function handler(req, res) {
  const proCtx = requireProStructureContext(req, res);
  if (!proCtx) return;
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const view = String(req.query?.view || 'overview');
      if (view === 'library') {
        if (!(await org.canReadOrganisation(proCtx, db))) return res.status(403).json({ error: 'ORGANISATION_MANAGERS_ONLY', code: 'ORGANISATION_MANAGERS_ONLY' });
        return send(res, org.libraryView());
      }
      if (view === 'overview') return send(res, await org.organisationView(proCtx, {}, db));
      if (view === 'readiness') return send(res, await org.readinessView(proCtx, db));
      if (view === 'absences') {
        const days = Math.min(180, Math.max(1, Number.parseInt(String(req.query?.days || '60'), 10) || 60));
        return send(res, await org.absencesView(proCtx, { days }, db));
      }
      if (view === 'preview') return send(res, await org.templatePreview(proCtx, { key: req.query?.key, units: req.query?.units, services: req.query?.services }, db));
      return res.status(400).json({ error: 'INVALID_VIEW', code: 'INVALID_VIEW' });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (!org.isStructureAdmin(proCtx)) return res.status(403).json({ error: 'STRUCTURE_ADMIN_ONLY', code: 'STRUCTURE_ADMIN_ONLY' });
    if (!(await caseworkSchemaInstalled(db))) return res.status(503).json({ error: 'ORGANISATION_UNAVAILABLE', code: 'ORGANISATION_UNAVAILABLE' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (TERMS_GATED.has(body.op)) {
      const terms = await requireStructureTerms(proCtx, db);
      if (!terms.ok) return sendStructureTermsRefusal(res, terms);
    }
    const ip = clientIp(req);
    switch (body.op) {
      case 'template.apply': return send(res, await org.templateApply(proCtx, body, ip, db));
      case 'unit': return send(res, await org.upsertUnit(proCtx, body, ip, db));
      case 'membership': return send(res, await org.assignMember(proCtx, body, ip, db));
      case 'membership.end': return send(res, await org.endMembership(proCtx, body, ip, db));
      case 'functions': return send(res, await org.setFunctions(proCtx, body, ip, db));
      case 'functions.confirm': return send(res, await org.confirmFunctions(proCtx, body, ip, db));
      case 'member.revoke': return send(res, await org.revokeMember(proCtx, body, ip, db));
      case 'pool': return send(res, await org.applyPool(proCtx, body, ip, db));
      default: return res.status(400).json({ error: 'INVALID_OP', code: 'INVALID_OP' });
    }
  } catch (error) {
    logger.error({ err: error }, '[pro/org] failure');
    return res.status(500).json({ error: 'INTERNAL_ERROR', code: 'INTERNAL_ERROR' });
  }
}

export default requireProAuth(withProRateLimit('pro.org', handler));
