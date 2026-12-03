// @ts-nocheck
import logger from '../../_utils/logger.js';
import { adminGate } from '../../_utils/admin-gate.js';
import { clearAbsence, deadlineCounts, extendDeadline, listOpenItems, readAbsence, setAbsence } from '../../_services/request-deadlines.js';

/**
 * R12 S2 (support AIPD risk S2) — the deadlines of support and rights requests, and the operator's absence (MFA administrator session; every write is
 * journaled by the service and by the gate). No message, contact or account is returned: references, kinds, categories, dates.
 *   GET                                                → { items, counts, absence }
 *   POST { action: 'extend', kind, id, months, reason, informedOtherwise? }   GDPR art. 12(3): once, before the first month ends; the person is told first
 *   POST { action: 'absence', from, until, planned }   a planned absence is refused (409 ABSENCE_CONFLICTS + the list) while a rights request would fall due
 *   POST { action: 'absence_clear' }
 */
export default async function handler(req, res) {
  const auth = await adminGate(req, res, { write: true }); if (!auth) return;
  try {
    if (req.method === 'GET') {
      const now = new Date();
      const items = await listOpenItems(undefined, { now });
      return res.status(200).json({ ok: true, items, counts: deadlineCounts(items), absence: await readAbsence(undefined, now) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    let out;
    if (b.action === 'extend') out = await extendDeadline(b, auth.email);
    else if (b.action === 'absence') out = await setAbsence(b, auth.email);
    else if (b.action === 'absence_clear') out = await clearAbsence(auth.email);
    else return res.status(400).json({ error: 'unknown_action' });
    if (out.ok) return res.status(200).json(out);
    const { ok: _ok, status, code, message, ...extra } = out;
    return res.status(status).json({ error: code, message, ...extra });
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[AdminRequestDeadlines] failed');
    return res.status(500).json({ error: 'REQUEST_DEADLINES_FAILED', message: 'Les délais des demandes n’ont pas pu être lus ou modifiés. Réessayez.' });
  }
}
