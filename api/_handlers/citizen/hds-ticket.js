// @ts-check
/**
 * G14-R3 / R4 — GET /api/citizen/hds-ticket?cap=<capability>[&conversation=<id>] — a single-use, 60-second ES256 ticket for the HDS service (services/hds),
 * so the browser reaches Mon Coffre, its shared dossiers and its appointment attachments there directly. This handler reads the session, the age policy and
 * (attachments) the conversation's two party ids only: it never receives, reads or stores a document, a file name or a dossier content
 * (tests/unit/g14-hds-no-health-payload.test.js). Fail-closed:
 *   - unknown cap → 400; capability closed (api/_utils/capabilities.js, gateway included in Production) → 503 CAPABILITY_NOT_OPEN;
 *   - gateway not configured (HDS_SERVICE_URL, signing key) → 503 HDS_GATEWAY_NOT_CONFIGURED: the browser then keeps the LAB path;
 *   - a module not ported to the HDS service (HDS_MODULES) is refused when deployed;
 *   - messaging.attachments: the person must be the citizen of that conversation (else 404); the ticket is bound to it (obj claim).
 */
import { citizenHandler } from '../../_utils/citizen-handler.js';
import { capabilityRefusal, capabilityState } from '../../_utils/capabilities.js';
import { hdsGatewayState, hdsModuleReady, isDeployed } from '../../_utils/hds-gateway.js';
import { parseTicketPrivateKey, signHdsTicket } from '../../lib/hds-ticket.js';

export const HDS_GATEWAY_NOT_CONFIGURED = 'HDS_GATEWAY_NOT_CONFIGURED';
/** the capabilities a citizen ticket may carry */
export const CITIZEN_TICKET_CAPS = Object.freeze(['citizen.vault', 'citizen.shared_dossier', 'messaging.attachments', 'pro.case_management']);

/** the conversation of THIS citizen, or null @param {string} conversationId @param {string} citizenId */
async function citizenConversation(conversationId, citizenId) {
  const { db } = await import('../../../src/db/index.js');
  const { sql } = await import('drizzle-orm');
  const [c] = (await db.execute(sql`SELECT id, "structureId" FROM "RdvConversation" WHERE id = ${conversationId} AND "citizenUserId" = ${citizenId}`)).rows;
  return c ? { id: String(c.id), structureId: String(c.structureId) } : null;
}

/** R11 phase B: a case of an organisation on a dossier THIS person owns (their own accompaniment), or null @param {string} caseId @param {string} citizenId */
async function citizenCase(caseId, citizenId) {
  const { db } = await import('../../../src/db/index.js');
  const { sql } = await import('drizzle-orm');
  const [c] = (await db.execute(sql`SELECT c.id, c."structureId" FROM "ProCase" c JOIN "SharedDiagnostic" d ON d.id = c."sharedDiagnosticId" WHERE c.id = ${caseId} AND d."ownerCitizenId" = ${citizenId}`)).rows;
  return c ? { id: String(c.id), structureId: String(c.structureId) } : null;
}

/** R11 phase C: a version of a case document with a live share / request for THIS person (and the document not withdrawn) @param {string} caseId @param {string} versionId @param {string} citizenId */
async function citizenDocument(caseId, versionId, citizenId) {
  const { db } = await import('../../../src/db/index.js');
  const { sql } = await import('drizzle-orm');
  const [r] = (await db.execute(sql`SELECT 1 AS ok FROM "AcknowledgementRequest" r JOIN "ProCaseDocumentVersion" v ON v.id = r."documentVersionId" JOIN "ProCaseDocument" d ON d.id = v."documentId"
    WHERE r."caseId" = ${caseId} AND r."documentVersionId" = ${versionId} AND r."signerCitizenUserId" = ${citizenId} AND r.status IN ('PENDING', 'ACKNOWLEDGED', 'DECLINED') AND r."expiresAt" > NOW() AND d.status = 'ACTIVE' LIMIT 1`)).rows;
  return Boolean(r);
}

/** @param {{ documentOf?: (caseId: string, versionId: string, citizenId: string) => Promise<boolean>, ageGate?: (id: string) => Promise<{ allowed: boolean }>, conversationOf?: (conversationId: string, citizenId: string) => Promise<{ id: string, structureId: string } | null>, caseOf?: (caseId: string, citizenId: string) => Promise<{ id: string, structureId: string } | null>, env?: Record<string, string | undefined> }} [deps] */
export function createHdsTicketHandler(deps = {}) {
  return citizenHandler('hds-ticket', ['GET'], async (/** @type {any} */ citizen, /** @type {any} */ req) => {
    const env = deps.env || process.env;
    const cap = String(req.query?.cap || '');
    if (!CITIZEN_TICKET_CAPS.includes(cap)) return { ok: false, status: 400, code: 'INVALID_CAPABILITY', message: 'Capacité inconnue.' };
    const state = capabilityState(cap, env);
    if (!state.open) return { ok: false, status: 503, code: capabilityRefusal(cap).code, message: capabilityRefusal(cap).message };
    if (isDeployed(env) && !hdsModuleReady(cap)) return { ok: false, status: 503, code: 'HDS_MODULE_NOT_PORTED', message: 'Cette fonction n’est pas encore disponible chez l’hébergeur certifié.' };
    const gw = hdsGatewayState(env);
    const key = parseTicketPrivateKey(env.HDS_TICKET_PRIVATE_KEY);
    if (!gw.ready || !key) return { ok: false, status: 503, code: HDS_GATEWAY_NOT_CONFIGURED, message: 'Le service certifié n’est pas configuré sur cet environnement.' };
    /** @type {string[]} */ const caps = [cap];
    /** @type {string | undefined} */ let obj;
    if (cap === 'citizen.vault') {
      const ageGate = deps.ageGate || (await import('../../_services/citizen-account.js')).ageGate;
      if ((await ageGate(citizen.id)).allowed) caps.push('vault.write');
    }
    if (cap === 'messaging.attachments') {
      const conversationId = String(req.query?.conversation || '');
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(conversationId)) return { ok: false, status: 400, code: 'INVALID_CONVERSATION', message: 'Conversation inconnue.' };
      const conv = await (deps.conversationOf || citizenConversation)(conversationId, String(citizen.id));
      if (!conv) return { ok: false, status: 404, code: 'not_found', message: 'Conversation introuvable.' };
      obj = `rdvconv:${conv.id}:${citizen.id}:${conv.structureId}`;
    }
    // R11 phase B: the narrative of the person's OWN accompaniment (what was written for them; the service returns CITIZEN-visible records only)
    if (cap === 'pro.case_management') {
      const caseId = String(req.query?.case || '');
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(caseId)) return { ok: false, status: 400, code: 'INVALID_CASE', message: 'Accompagnement inconnu.' };
      const c = await (deps.caseOf || citizenCase)(caseId, String(citizen.id));
      if (!c) return { ok: false, status: 404, code: 'not_found', message: 'Accompagnement introuvable.' };
      obj = `procasecit:${c.id}:${c.structureId}:${citizen.id}`;
      // R11 phase C: ONE document version shared with the person or awaiting her acknowledgement (a live request of HERS on it) — never the case's other documents
      if (req.query?.doc !== undefined) {
        const versionId = String(req.query.doc || '');
        if (!/^[A-Za-z0-9_-]{8,64}$/.test(versionId)) return { ok: false, status: 400, code: 'INVALID_DOCUMENT', message: 'Document inconnu.' };
        if (!(await (deps.documentOf || citizenDocument)(c.id, versionId, String(citizen.id)))) return { ok: false, status: 404, code: 'not_found', message: 'Document introuvable.' };
        obj = `procasecitdoc:${c.id}:${c.structureId}:${citizen.id}:${versionId}`;
      }
    }
    const t = signHdsTicket({ sub: citizen.id, typ: 'citizen', caps, ...(obj ? { obj } : {}) }, { privateKey: key, kid: String(env.HDS_TICKET_KID).trim() });
    return { ok: true, status: 200, ticket: t.ticket, expiresAt: t.expiresAt, origin: gw.origin };
  });
}

export default createHdsTicketHandler();
