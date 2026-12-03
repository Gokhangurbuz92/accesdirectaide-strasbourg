// @ts-nocheck
/**
 * R11-X M03 — collective actions of the structure (route pro/collective; capabilities pro.account + pro.collective_actions + community.events, refused 503
 * before this handler while closed). Every rule is in api/_services/collective-actions.js.
 *   GET ?view=list                         the structure's sessions with COUNTS (registered, remaining, needs, attendance), staff labels, closed lists
 *   GET ?view=get&id=<itemId>              one session
 *   GET ?view=waitlist&id=<itemId>         R12: its waiting list in order, without any person (rank, state, joining time, offer deadline)
 *   GET ?view=report&from=YYYY-MM-DD&to=YYYY-MM-DD[&format=csv]   aggregate report (CSV: small cells masked)
 *   POST { action: 'create', programmeCode, registrationMode, responsibleProUserIds?, seriesLabel?, title, summary, body, startsAt, endsAt,
 *          registrationClosesAt?, venueName, venueAddress, venueCommune, capacity, accessibilityFeatures, accessibilityNote }
 *        | { action: 'update', id, … } | { action: 'submit', id } | { action: 'delete', id } | { action: 'cancel', id, note }
 *        | { action: 'attendance', id, registeredAttended, noShow, walkIn } | { action: 'settle_waitlist', id }   (R12: lapsed offers expire, freed places offered in order)
 * Another structure's session (or an ADA editorial event) answers 404. Identifiers travel in the query or the body; never a name.
 */
import logger from '../../_utils/logger.js';
import { requireProAuth, requireProStructureContext } from '../../_utils/auth.js';
import { withProRateLimit } from '../../_utils/pro-rate-limit.js';
import { collectiveActions } from '../../_services/collective-actions.js';
import { requireStructureTerms, sendStructureTermsRefusal } from '../../_services/structure-terms.js';

/** R12 (03/12/2026): creating or modifying a session needs the structure's acceptance of the conditions-structures version in force (role-3 clauses);
 * deleting, cancelling, attendance counts and the waiting list of an existing session (the registered persons' side) never depend on it */
const TERMS_GATED = new Set(['create', 'update', 'submit']);

const BOM = String.fromCharCode(0xfeff);   // spreadsheet software reads the CSV as UTF-8

async function handler(req, res) {
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  res.setHeader('Cache-Control', 'no-store');
  const svc = collectiveActions();
  const send = (out) => {
    if (out.ok === false) return res.status(out.status || 400).json({ error: out.code, code: out.code, ...(out.message ? { message: out.message } : {}), ...(out.problems ? { problems: out.problems } : {}) });
    const body = { ...out }; delete body.ok; delete body.status;
    return res.status(out.status || 200).json(body);
  };
  try {
    const q = req.query || {};
    if (req.method === 'GET') {
      switch (String(q.view || 'list')) {
        case 'list': return send(await svc.list(ctx));
        case 'get': return send(await svc.get(ctx, q.id));
        case 'waitlist': return send(await svc.waitlist(ctx, q.id));
        case 'report': {
          const out = await svc.report(ctx, { from: q.from, to: q.to, format: q.format === 'csv' ? 'csv' : 'json' });
          if (out.ok && out.csv !== undefined) {
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="actions-collectives-${out.period.from}-${out.period.to}.csv"`);
            return res.status(200).send(`${BOM}${out.csv}`);
          }
          return send(out);
        }
        default: return res.status(400).json({ error: 'INVALID_VIEW', code: 'INVALID_VIEW' });
      }
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    if (TERMS_GATED.has(b.action)) {
      const terms = await requireStructureTerms(ctx);
      if (!terms.ok) return sendStructureTermsRefusal(res, terms);
    }
    switch (b.action) {
      case 'create': return send(await svc.create(ctx, b));
      case 'update': return send(await svc.update(ctx, b.id, b));
      case 'submit': return send(await svc.submit(ctx, b.id));
      case 'delete': return send(await svc.remove(ctx, b.id));
      case 'cancel': return send(await svc.cancel(ctx, b.id, b.note));
      case 'attendance': return send(await svc.attendance(ctx, b.id, b));
      case 'settle_waitlist': return send(await svc.settleWaitlist(ctx, b.id));
      default: return res.status(400).json({ error: 'INVALID_ACTION', code: 'INVALID_ACTION' });
    }
  } catch (error) {
    logger.error({ err: { name: error?.name, code: error?.code } }, '[pro/collective] failure');
    return res.status(503).json({ error: 'SERVICE_UNAVAILABLE', code: 'SERVICE_UNAVAILABLE' });
  }
}

export default requireProAuth(withProRateLimit('pro.collective', handler));
