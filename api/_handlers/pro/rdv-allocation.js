/**
 * R11 phase D — the structure's side of the v2 allocation (route pro/rdv/allocation, capability pro.agenda through the pro/rdv prefix; the v2 parts also
 * need the structure's opt-in, the capability rdv.allocation_v2 and migration 0066 — api/_services/rdv-allocation.js allocationV2Active).
 *
 *   GET  ?view=why&appointmentId=…       « why this professional » (coordinators: full record; the assigned professional: own codes)
 *   GET  ?view=history&appointmentId=…   the request's actions (internal note: actor, assigned professional, coordinators)
 *   GET  ?view=queue                     exception queue: waiting list, unassigned requests, services nobody can take (coordinators)
 *   GET  ?view=fairness                  load / declared capacity per member, current Paris week (managers; never a ranking)
 *   GET  ?view=indicators&period=month_to_date   request / allocation indicators (managers; events, not people) over a Paris calendar period
 *                                         (month_to_date | month | quarter | year — the dictionary's req.* periods, R11-H AUD-224)
 *   GET  ?view=resources                 shared resources (every active member: to see what exists)
 *   POST { op: 'action', … }             a request action (api/_services/rdv-request-actions.js)
 *   POST { op: 'offer', entryId, startAt, proUserId?, mode? }   a waiting-list offer (coordinators)
 *   POST { op: 'resource', id?, kind, label, capacity, languageCodes?, stepFreeAccess?, isActive? }   create / update a resource (administrator or schedule manager)
 * Another structure's object answers 404 (no existence oracle). Free texts are never logged.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.js';
import { requireProStructureContext, logProAudit } from '../../_utils/auth.js';
import { clientIp } from '../../_utils/client-ip.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { canManageSchedule } from '../../_utils/schedule-permissions.js';
import { caseworkSchemaInstalled } from '../../_utils/schema-features.js';
import { RESOURCE_KINDS, readBookingConfig } from '../../_services/rdv-booking-config.js';
import { fairnessView, isAllocationManager, whyView } from '../../_services/rdv-allocation.js';

const send = (/** @type {any} */ res, /** @type {{ status: number, body: any }} */ out) => res.status(out.status).json(out.body);

/**
 * @param {import('../../_utils/http-types').ApiRequest} req
 * @param {import('../../_utils/http-types').ApiResponse} res
 */
async function handler(req, res) {
  const proCtx = requireProStructureContext(req, res);
  if (!proCtx) return;
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    const view = String(req.query?.view || '');
    const appointmentId = String(req.query?.appointmentId || '');
    if (view === 'why') return send(res, await whyView(proCtx, appointmentId, db));
    if (view === 'history') return send(res, await (await import('../../_services/rdv-request-actions.js')).requestHistory(proCtx, appointmentId));
    if (view === 'queue') return send(res, await (await import('../../_services/rdv-waitlist.js')).waitlistPro().queue(proCtx));
    if (view === 'fairness') return send(res, await fairnessView(proCtx, { config: await readBookingConfig(proCtx.structureId) }, db));
    if (view === 'indicators') {
      if (!(await isAllocationManager(proCtx, db))) return res.status(403).json({ error: 'FORBIDDEN', code: 'INDICATORS_MANAGERS_ONLY' });
      const kind = String(req.query?.period || 'month_to_date');
      if (!['month_to_date', 'month', 'quarter', 'year'].includes(kind)) return res.status(400).json({ error: 'INVALID_PERIOD', code: 'INVALID_PERIOD' });
      const { pilotagePeriod } = await import('../../_services/outcome-metrics.js');
      const { allocationIndicators } = await import('../../_services/rdv-allocation-indicators.js');
      return res.status(200).json(await allocationIndicators(proCtx.structureId, pilotagePeriod(kind), db));
    }
    if (view === 'resources') {
      if (!(await caseworkSchemaInstalled(db))) return res.status(200).json({ available: false, resources: [] });
      const rows = (await db.execute(sql`SELECT id, kind, label, capacity, "languageCodes", "stepFreeAccess", "isActive" FROM "StructureResource" WHERE "structureId" = ${proCtx.structureId} ORDER BY kind, label`)).rows;
      return res.status(200).json({ available: true, kinds: RESOURCE_KINDS, resources: rows });
    }
    return res.status(400).json({ error: 'INVALID_VIEW', code: 'INVALID_VIEW' });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (body.op === 'action') {
    const { requestAction } = await import('../../_services/rdv-request-actions.js');
    // the session's MFA claim travels for the transfer proposal (the social referral requires an MFA session, as its own route does)
    return send(res, await requestAction({ ...proCtx, mfa: req.user?.mfa === true }, { ...body, id: String(body.id || ''), ip: clientIp(req) }));
  }
  if (body.op === 'offer') return send(res, await (await import('../../_services/rdv-waitlist.js')).waitlistPro().offer(proCtx, body));
  if (body.op === 'resource') return send(res, await upsertResource(proCtx, body, clientIp(req)));
  return res.status(400).json({ error: 'INVALID_OP', code: 'INVALID_OP' });
}

/**
 * A shared resource of the structure (rooms, interpreters, equipment…): labels are operational, never a person's name or health detail.
 * @param {{ structureId: string, userId: string, role: string }} proCtx @param {Record<string, any>} body @param {string | null} ip
 */
async function upsertResource(proCtx, body, ip) {
  if (!(await canManageSchedule(proCtx, db))) return { status: 403, body: { error: 'FORBIDDEN', code: 'SCHEDULE_MANAGERS_ONLY' } };
  if (!(await caseworkSchemaInstalled(db))) return { status: 503, body: { error: 'RESOURCES_UNAVAILABLE', code: 'RESOURCES_UNAVAILABLE' } };
  const kind = String(body.kind || '');
  const label = typeof body.label === 'string' ? body.label.trim().replace(/\s+/g, ' ') : '';
  const capacity = Number(body.capacity ?? 1);
  const languages = Array.isArray(body.languageCodes) ? body.languageCodes.filter((x) => typeof x === 'string' && /^[a-z]{2,3}$/.test(x)).slice(0, 20) : [];
  if (!RESOURCE_KINDS.includes(kind)) return { status: 400, body: { error: 'INVALID_KIND', code: 'INVALID_KIND' } };
  if (!label || label.length > 120 || /<[^>]*>/.test(label)) return { status: 400, body: { error: 'INVALID_LABEL', code: 'INVALID_LABEL' } };
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) return { status: 400, body: { error: 'INVALID_CAPACITY', code: 'INVALID_CAPACITY' } };
  const active = body.isActive !== false;
  try {
    if (body.id) {
      const rows = (await db.execute(sql`UPDATE "StructureResource" SET kind = ${kind}, label = ${label}, capacity = ${capacity}, "languageCodes" = ${`{${languages.join(',')}}`}::text[],
        "stepFreeAccess" = ${body.stepFreeAccess === true}, "isActive" = ${active}, "updatedAt" = now() WHERE id = ${String(body.id)} AND "structureId" = ${proCtx.structureId} RETURNING id`)).rows;
      if (!rows.length) return { status: 404, body: { error: 'NOT_FOUND', code: 'NOT_FOUND' } };
      await logProAudit('RDV_RESOURCE_UPDATED', proCtx.userId, proCtx.structureId, { resourceId: String(body.id), kind, capacity, active }, ip);
      return { status: 200, body: { ok: true, id: String(body.id) } };
    }
    const id = crypto.randomUUID();
    await db.execute(sql`INSERT INTO "StructureResource" (id, "structureId", kind, label, capacity, "languageCodes", "stepFreeAccess", "isActive", "updatedAt")
      VALUES (${id}, ${proCtx.structureId}, ${kind}, ${label}, ${capacity}, ${`{${languages.join(',')}}`}::text[], ${body.stepFreeAccess === true}, ${active}, now())`);
    await logProAudit('RDV_RESOURCE_CREATED', proCtx.userId, proCtx.structureId, { resourceId: id, kind, capacity }, ip);
    return { status: 201, body: { ok: true, id } };
  } catch (/** @type {any} */ error) {
    if ((error?.cause?.code || error?.code) === '23505') return { status: 409, body: { error: 'RESOURCE_EXISTS', code: 'RESOURCE_EXISTS' } };
    throw error;
  }
}

export default withProRdvHandler('pro.rdv.allocation', handler);
