// @ts-nocheck
import logger from '../../_utils/logger.js';
import { checkRateLimit, getClientIp, getRateLimitStatus } from '../../_utils/rateLimit.js';
import { adminGate } from '../../_utils/admin-gate.js';
import { requireCapability } from '../../_utils/capabilities.js';
import { db } from '../../../src/db/index.js';
import { CitizenProfile, CitizenUser, GuardianRelationship } from '../../../src/db/schema.js';
import { appendConsent } from '../../_services/citizen-account.js';
import { adminContest, adminEnd, adminQueue, adminRefuse, adminReinstate, adminVerify, drizzleGuardianStore } from '../../_services/guardianship.js';

/**
 * R46 / C05, R12 / B12 — the administrator's side of the guardian lifecycle (api/_services/guardianship.js). The evidence of parental authority or
 * guardianship is examined OUTSIDE the platform (original shown, certified copy, confirmation by the court) — no file is received or stored here, none
 * passes through any AI; the administrator records the facts it confirms.
 *   POST { action: 'list' }                                                  under review, contested and held links (id, reference, date, codes) + policy
 *   POST { action: 'verify' | 'record', id, authorityKind, exercise, evidenceKind, method, majorityOn, validUntil?, note }   UNDER_REVIEW → VERIFIED
 *   POST { action: 'refuse', id, note }        → REFUSED          POST { action: 'contest', id, note }    → CONTESTED (information received outside)
 *   POST { action: 'reinstate', id, note }     CONTESTED → VERIFIED (still within its dates) or back to the review queue
 *   POST { action: 'end', id, reason, note }   → ENDED (EMANCIPATION, AUTHORITY_WITHDRAWN, DECISION_CHANGED, DECEASED, CONTEST_UPHELD, OTHER)
 * Named administrator session with MFA (adminGate write). No e-mail, name or account identifier of either person is returned. The note (10–500 characters)
 * goes to the AuditLog (entity = the minor's account), the consent ledger gets the transition. While the DPO has not configured
 * ADA_AGE_POLICY_JSON.guardianVerification, no method is allowed and every verification answers POLICY_PENDING (fail-closed); without migration 0069
 * every write answers VERIFICATION_NOT_INSTALLED. Capability citizen.guardians (closed outside the LAB until the AIPD extension).
 */
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const rate = await checkRateLimit('ADMIN_API', getClientIp(req));
  if (!rate.allowed) return res.status(getRateLimitStatus(rate)).json(rate.error);
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  if (!requireCapability(res, 'citizen.guardians')) return undefined;
  const auth = await adminGate(req, res, { write: true }); if (!auth) return undefined;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  try {
    const store = drizzleGuardianStore(db, { GuardianRelationship, CitizenUser, CitizenProfile }, appendConsent);
    const who = String(auth.email);
    const out = body.action === 'list' ? await adminQueue(store)
      : body.action === 'verify' || body.action === 'record' ? await adminVerify(who, body, store)
        : body.action === 'refuse' ? await adminRefuse(who, body, store)
          : body.action === 'contest' ? await adminContest(who, body, store)
            : body.action === 'reinstate' ? await adminReinstate(who, body, store)
              : body.action === 'end' ? await adminEnd(who, body, store)
                : { ok: false, status: 400, code: 'invalid_action', message: 'action : « list », « verify », « refuse », « contest », « reinstate » ou « end ».' };
    if (out.ok === false) return res.status(out.status || 400).json({ error: out.code, message: out.message });
    const { status, ...rest } = out;
    delete rest.ok;
    return res.status(status || 200).json(rest);
  } catch (error) {
    logger.error({ err: { name: error?.name, code: error?.code || error?.cause?.code } }, '[admin/guardianships] failed');
    return res.status(500).json({ error: 'GUARDIANSHIPS_FAILED' });
  }
}
