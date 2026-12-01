// @ts-nocheck
import { citizenHandler } from '../../_utils/citizen-handler.js';
import logger from '../../_utils/logger.js';
import { relationsOverview, setDisclosure, setProtectedComms } from '../../_services/relations.js';

/**
 * R11-X M01 / §18 — « Mes proches et mes représentants » (/compte/proches; api/_services/relations.js). Capability citizen.relations.
 *   GET                                                  -> { sources, relations, holds, protectedComms, disclosure: { structures, views }, minorAccountsClosed }
 *   POST { action: 'protected-comms', on }               the person's protected-communications choice (consent ledger)
 *   POST { action: 'disclose', mandateId, structureId, on }   make ONE verified representation known to ONE structure that follows her, or withdraw it
 * Each underlying mechanism keeps its own screen for its own actions (invite, revoke, declare, contest…); this view links to them.
 * M13: a database or provider failure answers 503 SERVICE_UNAVAILABLE (« rien n'a été enregistré »), never an empty list or a success.
 */
export default citizenHandler('relations', ['GET', 'POST'], async (citizen, req) => {
  try {
    if (req.method === 'GET') return await relationsOverview(citizen);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (body.action === 'protected-comms') return await setProtectedComms(citizen, body);
    if (body.action === 'disclose') return await setDisclosure(citizen, body);
    return { ok: false, status: 400, code: 'INVALID_ACTION', message: 'Action inconnue.' };
  } catch (error) {
    logger.error({ err: { name: error?.name, code: error?.code || error?.cause?.code } }, '[citizen/relations] failed');
    return { ok: false, status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Le service ne répond pas pour le moment : rien n’a été lu ni enregistré.' };
  }
});
