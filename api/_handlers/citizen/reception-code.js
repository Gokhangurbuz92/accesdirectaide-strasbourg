// @ts-nocheck
import { citizenHandler } from '../../_utils/citizen-handler.js';
import logger from '../../_utils/logger.js';
import { cancelCode, issueCode, myLinkedVisits, searchPlaces } from '../../_services/reception.js';

/**
 * R11-X M02 — the person's « code de passage » (/compte/code-passage): ONLY if she wants a walk-in visit recorded in her follow-up at the structure she
 * is visiting. Without it the visit is counted anonymously; nothing else is ever asked. Capability pro.reception (+ citizen.account).
 *   GET                         -> { liveCodeUntil, visits: [{ at, structureName }], places: [{ id, name }], minutes }
 *   GET ?q=<name>               -> { places: [{ id, name, town }] }   (find the structure she is visiting)
 *   POST { action: 'issue', structureId } -> 201 { code, expiresAt, minutes, structure }   (bound to that structure — AUD-124; a previous live code is
 *                                  cancelled; only its hash is stored)
 *   POST { action: 'cancel' }   -> { cancelled }
 */
export default citizenHandler('reception-code', ['GET', 'POST'], async (citizen, req) => {
  try {
    if (req.method === 'GET') return req.query?.q !== undefined ? await searchPlaces(req.query.q) : await myLinkedVisits(citizen);
    const action = req.body?.action;
    if (action === 'issue') return await issueCode(citizen, { structureId: req.body?.structureId });
    if (action === 'cancel') return await cancelCode(citizen);
    return { ok: false, status: 400, code: 'INVALID_ACTION', message: 'Action inconnue.' };
  } catch (error) {
    logger.error({ err: { name: error?.name, code: error?.code || error?.cause?.code } }, '[citizen/reception-code] failed');
    return { ok: false, status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Le service ne répond pas pour le moment : aucun code n’a été créé.' };
  }
});
