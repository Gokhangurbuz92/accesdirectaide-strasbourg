// @ts-nocheck
import { citizenHandler } from '../../_utils/citizen-handler.js';
import { db } from '../../../src/db/index.js';
import { GuardianRelationship, CitizenUser, CitizenProfile } from '../../../src/db/schema.js';
import { appendConsent } from '../../_services/citizen-account.js';
import {
  declareGuardian, listGuardianships, confirmAsGuardian, requestStrongVerification, revokeGuardianship, contestAsMinor, guardianView, drizzleGuardianStore,
  MINOR_ACCOUNTS_CLOSED, GUARDIAN_ACCESS_CAPABILITY,
} from '../../_services/guardianship.js';
import { capabilityOpen } from '../../_utils/capabilities.js';

/** B12: the guardian's read-only view is its own capability, not openable by a switch before the legal validation (docs/adr/R12-minors-b12.md) */
const GUARDIAN_ACCESS_CLOSED = Object.freeze({ ok: false, status: 503, code: 'CAPABILITY_NOT_OPEN',
  message: 'La consultation par un représentant légal n’est pas encore ouverte sur ce service : elle attend une validation juridique. Aucune donnée n’a été lue.' });

/**
 * C05 — GET /api/citizen/guardians → { guardianships, ended, policy }
 *       GET /api/citizen/guardians?view=<id> → { view }   (B12: the guardian of an EFFECTIVE link, within its purposes; capability citizen.guardian_access)
 * POST /api/citizen/guardians { action: 'declare', guardianEmail } | { action: 'confirm' | 'request-strong' | 'revoke' | 'contest', id }
 * (closed in the public beta like every account route; the verification is recorded by an administrator, never by the two people themselves)
 */
export default citizenHandler('guardians', ['GET', 'POST'], async (citizen, req) => {
  const store = drizzleGuardianStore(db, { GuardianRelationship, CitizenUser, CitizenProfile }, appendConsent);
  if (req.method === 'GET') {
    const v = req.query?.view;
    if (v !== undefined) return capabilityOpen(GUARDIAN_ACCESS_CAPABILITY) ? guardianView(citizen.id, String(v), store) : { ...GUARDIAN_ACCESS_CLOSED };
    return listGuardianships(citizen.id, store);
  }
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  // G14-R3: no NEW link while minors' own accounts are closed (guardianship.js MINOR_ACCOUNTS_CLOSED); the LAB (enforcement off) keeps the full flow
  if (b.action === 'declare') return capabilityOpen('citizen.minor_accounts') ? declareGuardian(citizen.id, b, store) : { ...MINOR_ACCOUNTS_CLOSED };
  if (b.action === 'confirm') return confirmAsGuardian(citizen.id, b.id, store);
  if (b.action === 'request-strong') return requestStrongVerification(citizen.id, b.id, store);
  if (b.action === 'revoke') return revokeGuardianship(citizen.id, b.id, store);
  if (b.action === 'contest') return contestAsMinor(citizen.id, b.id, store);
  return { ok: false, status: 400, code: 'UNKNOWN_ACTION', message: 'Action inconnue.' };
});
