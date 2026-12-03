/**
 * R11 phase D (addendum 02 §3 « no eligible professional », D3 M04, register D2-§3-07) — truthful alternatives when no slot can be booked, and the
 * opt-in, service-level waiting list (ServiceWaitlistEntry, drizzle/0066). Only for a structure on the V2 allocation engine that enabled its waiting
 * list (rdvBooking.allocation.waitlist); nothing here exists for anyone else.
 *
 * Alternatives (never a fabricated slot): the next day with a real free slot (same engine, same checks, up to the booking horizon); the waiting list
 * (opt-in); the structure's own contact (the non-digital route: telephone, reception); external services the structure itself listed for that
 * service, shown only while they are verified and active in the catalogue. When no professional is eligible at all, the request a person leaves on the
 * waiting list is what the structure's coordinators see in their exception queue (api/_handlers/pro/rdv-allocation.js).
 *
 * Waiting list rules (transparent, shown to the person): opt-in with the notice version; one live entry per person and service (database); order =
 * date of entry (no hidden ranking); an OFFER is a slot RESERVED for that person under the booking locks (ProAppointment status `offered`, assigned by the
 * v2 engine — never a promise of an unreserved slot), one holder per offered slot (database), valid until offerExpiresAt (≤ offerHours, and at least one
 * hour before the slot). Accept → the appointment is confirmed; decline → the slot is released and the person keeps their place (or leaves); no answer →
 * the slot is released at expiry and the person keeps their place; entry expiry → EXPIRED. Concurrent answers: row lock + compare-and-set, one wins.
 * A failed notice never cancels an offer: it stays visible in Mes rendez-vous until it expires.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import logger from '../_utils/logger.js';
import { caseworkSchemaInstalled } from '../_utils/schema-features.js';
import { allocationV2Active, isAllocationCoordinator } from './rdv-allocation.js';
import { readBookingConfig } from './rdv-booking-config.js';
import { formatParis, noticeCitizen, noticeStructure } from './appointment-notices.js';
import { WAITLIST_NOTICE_CURRENT } from '../../src/config/waitlistNotice.js';

// the version of the information shown with « M'inscrire » (src/config/waitlistNotice.js maps every stored id to its text); r11-waitlist-2026-12-01 until 03/12/2026
export const WAITLIST_NOTICE_VERSION = WAITLIST_NOTICE_CURRENT;
export const WAITLIST_ENTRY_DAYS = 60;
/** @type {(r: any) => any[]} */
const rowsOf = (r) => (Array.isArray(r?.rows) ? r.rows : Array.isArray(r) ? r : []);
const bad = (/** @type {number} */ status, /** @type {string} */ code, /** @type {string} */ message) => ({ status, body: { error: code, code, message } });
const DAY = 86_400_000;
/** the structure-level subject of a waiting-list notice (no appointment yet) @param {string} structureId */
const waitlistNoticeOf = (structureId) => ({ id: null, structureId });

/**
 * The alternatives to show when the slot list is empty (or nobody is eligible). null when the structure is not on the V2 engine.
 * @param {{ structure: any, service: any, mode: string, config: any, citizenUserId: string, noEligible: boolean, after?: Date, choice?: any }} input @param {{ database?: any }} [deps]
 */
export async function alternativesFor({ structure, service, mode, config, citizenUserId, noEligible, after, choice }, deps = {}) {
  const database = deps.database ?? defaultDb;
  if (!(await allocationV2Active(config, database))) return null;
  let nextAvailableDay = null;
  if (!noEligible && choice && after) {
    const { slotsForChoice, MAX_BOOKING_AHEAD_DAYS, MAX_RANGE_DAYS } = await import('../_handlers/rdv.js');
    const horizon = Date.now() + MAX_BOOKING_AHEAD_DAYS * DAY;
    for (let from = new Date(after.getTime() + 1); from.getTime() < horizon && !nextAvailableDay; from = new Date(from.getTime() + MAX_RANGE_DAYS * DAY)) {
      const to = new Date(Math.min(horizon, from.getTime() + MAX_RANGE_DAYS * DAY - 1));
      const { slots } = await slotsForChoice(structure, service, mode, { from, to }, choice, { config });
      if (slots[0]) nextAvailableDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(slots[0].startAt));
    }
  }
  const [live] = config.allocation.waitlist ? rowsOf(await database.execute(sql`SELECT id, status FROM "ServiceWaitlistEntry"
    WHERE "serviceId" = ${service.id} AND "citizenUserId" = ${citizenUserId} AND status IN ('OPEN', 'OFFERED') LIMIT 1`)) : [];
  const externalIds = config.services[service.id]?.external || [];
  const external = externalIds.length ? rowsOf(await database.execute(sql`SELECT slug, nom AS name, ville AS city FROM "Structure"
    WHERE id = ANY(${`{${externalIds.join(',')}}`}::text[]) AND statut = 'actif' AND verification_status = 'VERIFIED' AND id <> ${structure.id} ORDER BY nom LIMIT 5`)) : [];
  // AUD-114: a booking contact e-mail that is a staff member's own login is never shown to the public (same rule as the directory, pro-resources.js)
  const [contact] = rowsOf(await database.execute(sql`SELECT "contactPhone" AS phone,
      CASE WHEN EXISTS (SELECT 1 FROM "ProUser" u WHERE lower(u.email) = lower(btrim(COALESCE(r."contactEmail", '')))) THEN NULL ELSE r."contactEmail" END AS email
    FROM "StructureRdvSettings" r WHERE r."structureId" = ${structure.id} LIMIT 1`));
  return {
    noEligibleProfessional: noEligible,
    nextAvailableDay,
    waitlist: config.allocation.waitlist ? { available: true, joined: live ? { id: live.id, status: live.status } : null, noticeVersion: WAITLIST_NOTICE_VERSION, offerHours: config.allocation.offerHours } : { available: false, joined: null },
    contact: { phone: contact?.phone || null, email: contact?.email || null },
    external: external.map((e) => ({ slug: e.slug, name: e.name, city: e.city })),
  };
}

/** loads a bookable service of a V2 structure with a waiting list, by slug (citizen side) @param {any} database @param {string} slug @param {string} serviceId */
async function waitlistTarget(database, slug, serviceId) {
  const { loadStructureBySlug } = await import('../_handlers/rdv.js');
  const structure = slug ? await loadStructureBySlug(slug) : null;
  if (!structure || !structure.bookable) return null;
  const [service] = rowsOf(await database.execute(sql`SELECT id, name, "durationMinutes", modes FROM "ProRdvService" WHERE id = ${serviceId} AND "structureId" = ${structure.id} AND "isActive" = true`));
  if (!service) return null;
  const config = await readBookingConfig(structure.id, database);
  if (!config.allocation.waitlist || !(await allocationV2Active(config, database))) return null;
  return { structure, service, config };
}

/**
 * Lazy expiry (no job): offers past their expiry release their slot and the person keeps their place; entries past their own expiry close.
 * @param {{ structureId?: string, citizenUserId?: string }} scope @param {{ database?: any, now?: Date }} [deps]
 */
export async function expireWaitlist(scope, deps = {}) {
  const database = deps.database ?? defaultDb;
  const now = deps.now ?? new Date();
  const where = scope.structureId ? sql`e."structureId" = ${scope.structureId}` : scope.citizenUserId ? sql`e."citizenUserId" = ${scope.citizenUserId}` : null;
  if (!where || !(await caseworkSchemaInstalled(database))) return 0;
  try {
    return await database.transaction(async (/** @type {any} */ tx) => {
      const offers = rowsOf(await tx.execute(sql`SELECT e.id, e."offeredAppointmentId" AS appt, e."expiresAt" FROM "ServiceWaitlistEntry" e
        WHERE ${where} AND e.status = 'OFFERED' AND e."offerExpiresAt" <= ${now} FOR UPDATE`));
      for (const o of offers) {
        await tx.execute(sql`UPDATE "ProAppointment" SET status = 'expired', "updatedAt" = now() WHERE id = ${o.appt} AND status = 'offered'`);
        const back = new Date(o.expiresAt) > now;
        await tx.execute(sql`UPDATE "ServiceWaitlistEntry" SET status = ${back ? 'OPEN' : 'EXPIRED'}, "offeredAppointmentId" = NULL, "offeredAt" = NULL, "offerExpiresAt" = NULL,
          "closedAt" = ${back ? null : now}, "closeReasonCode" = ${back ? null : 'ENTRY_EXPIRED'}, "updatedAt" = now() WHERE id = ${o.id} AND status = 'OFFERED'`);
      }
      const closed = rowsOf(await tx.execute(sql`UPDATE "ServiceWaitlistEntry" e SET status = 'EXPIRED', "closedAt" = ${now}, "closeReasonCode" = 'ENTRY_EXPIRED', "updatedAt" = now()
        WHERE ${where} AND e.status = 'OPEN' AND e."expiresAt" <= ${now} RETURNING id`));
      return offers.length + closed.length;
    });
  } catch (/** @type {any} */ error) {
    logger.warn({ err: { name: error instanceof Error ? error.name : 'Error' } }, '[rdv-waitlist] expiry failed');
    return 0;
  }
}

/** the person's side (Mes rendez-vous). Every route answers for the signed-in person only. @param {{ database?: any, now?: () => Date, notice?: any }} [deps] */
export function waitlistCitizen(deps = {}) {
  const database = deps.database ?? defaultDb;
  const now = deps.now ?? (() => new Date());
  return {
    /** @param {string} citizenUserId */
    async list(citizenUserId) {
      if (!(await caseworkSchemaInstalled(database))) return { status: 200, body: { available: false, entries: [] } };
      await expireWaitlist({ citizenUserId }, { database, now: now() });
      const rows = rowsOf(await database.execute(sql`SELECT e.id, e.status, e."createdAt", e."expiresAt", e."offerExpiresAt", e."offerCount", e."createdVia", s.nom AS structure, s.slug, v.name AS service,
        a."startAt" AS "offerStartAt", a."endAt" AS "offerEndAt", a.mode AS "offerMode"
        FROM "ServiceWaitlistEntry" e JOIN "Structure" s ON s.id = e."structureId" JOIN "ProRdvService" v ON v.id = e."serviceId" LEFT JOIN "ProAppointment" a ON a.id = e."offeredAppointmentId"
        WHERE e."citizenUserId" = ${citizenUserId} ORDER BY e."createdAt" DESC LIMIT 50`));
      return { status: 200, body: { available: true, entries: rows.map((r) => ({ id: r.id, status: r.status, structure: { name: r.structure, slug: r.slug }, service: r.service,
        createdAt: r.createdAt, expiresAt: r.expiresAt, createdVia: r.createdVia,
        offer: r.status === 'OFFERED' ? { startAt: r.offerStartAt, endAt: r.offerEndAt, mode: r.offerMode, expiresAt: r.offerExpiresAt } : null })) } };
    },
    /** opt-in: { structureSlug, serviceId, optIn: true } @param {string} citizenUserId @param {Record<string, unknown>} body */
    async join(citizenUserId, body) {
      if (body.optIn !== true) return bad(400, 'WAITLIST_OPT_IN_REQUIRED', 'Cochez la case pour vous inscrire sur la liste d’attente.');
      const target = await waitlistTarget(database, String(body.structureSlug || ''), String(body.serviceId || ''));
      if (!target) return bad(404, 'WAITLIST_UNAVAILABLE', 'La liste d’attente n’est pas proposée pour ce service.');
      const { isRestricted } = await import('./processing-restriction.js');
      if (await isRestricted(citizenUserId, database).catch(() => false)) return bad(409, 'PROCESSING_RESTRICTED', 'Le traitement de vos données est limité à votre demande : l’inscription n’est pas possible.');
      const t = now();
      const id = crypto.randomUUID();
      try {
        await database.execute(sql`INSERT INTO "ServiceWaitlistEntry" (id, "structureId", "serviceId", "citizenUserId", status, "createdVia", "optInAt", "noticeVersion", "expiresAt", "updatedAt")
          VALUES (${id}, ${target.structure.id}, ${target.service.id}, ${citizenUserId}, 'OPEN', 'CITIZEN_ONLINE', ${t}, ${WAITLIST_NOTICE_VERSION}, ${new Date(t.getTime() + WAITLIST_ENTRY_DAYS * DAY)}, now())`);
      } catch (/** @type {any} */ error) {
        if ((error?.cause?.code || error?.code) === '23505') return bad(409, 'ALREADY_ON_WAITLIST', 'Vous êtes déjà sur la liste d’attente de ce service.');
        throw error;
      }
      try { await noticeStructure(waitlistNoticeOf(target.structure.id), 'WAITLIST_UPDATE', { title: 'Nouvelle inscription sur la liste d’attente', text: 'Une personne s’est inscrite sur la liste d’attente d’un service. Voir la file des demandes à traiter.' }, { db: database }); } catch { /* the entry stands */ }
      return { status: 201, body: { ok: true, entry: { id, status: 'OPEN', expiresAt: new Date(t.getTime() + WAITLIST_ENTRY_DAYS * DAY).toISOString() } } };
    },
    /** @param {string} citizenUserId @param {string} entryId */
    async cancel(citizenUserId, entryId) {
      if (!(await caseworkSchemaInstalled(database))) return bad(404, 'NOT_FOUND', 'Inscription introuvable.');
      const t = now();
      return database.transaction(async (/** @type {any} */ tx) => {
        const [e] = rowsOf(await tx.execute(sql`SELECT id, status, "offeredAppointmentId" AS appt FROM "ServiceWaitlistEntry" WHERE id = ${entryId} AND "citizenUserId" = ${citizenUserId} FOR UPDATE`));
        if (!e) return bad(404, 'NOT_FOUND', 'Inscription introuvable.');
        if (!['OPEN', 'OFFERED'].includes(e.status)) return bad(409, 'WAITLIST_CLOSED', 'Cette inscription est déjà terminée.');
        if (e.appt) await tx.execute(sql`UPDATE "ProAppointment" SET status = 'cancelled', "cancelledAt" = ${t}, "cancelledBy" = 'citizen', "updatedAt" = now() WHERE id = ${e.appt} AND status = 'offered'`);
        await tx.execute(sql`UPDATE "ServiceWaitlistEntry" SET status = 'CANCELLED', "offeredAppointmentId" = NULL, "offerExpiresAt" = NULL, "offeredAt" = NULL, "closedAt" = ${t}, "closeReasonCode" = 'CANCELLED_BY_PERSON', "updatedAt" = now() WHERE id = ${e.id}`);
        return { status: 200, body: { ok: true, entry: { id: e.id, status: 'CANCELLED' } } };
      });
    },
    /**
     * accept / decline an offer. Row lock + compare-and-set: of two simultaneous answers exactly one is applied (the other gets the state it finds).
     * decline: { stay: true } keeps the person's place (OPEN), else DECLINED (closed).
     * @param {string} citizenUserId @param {string} entryId @param {'ACCEPT' | 'DECLINE'} answer @param {{ stay?: boolean }} [opts]
     */
    async answer(citizenUserId, entryId, answer, opts = {}) {
      if (!(await caseworkSchemaInstalled(database))) return bad(404, 'NOT_FOUND', 'Inscription introuvable.');
      const t = now();
      const out = await database.transaction(async (/** @type {any} */ tx) => {
        const [e] = rowsOf(await tx.execute(sql`SELECT id, status, "structureId", "offeredAppointmentId" AS appt, "offerExpiresAt", "expiresAt" FROM "ServiceWaitlistEntry"
          WHERE id = ${entryId} AND "citizenUserId" = ${citizenUserId} FOR UPDATE`));
        if (!e) return bad(404, 'NOT_FOUND', 'Inscription introuvable.');
        if (e.status !== 'OFFERED') return bad(409, e.status === 'ACCEPTED' ? 'OFFER_ALREADY_ACCEPTED' : 'NO_OFFER', 'Il n’y a pas de proposition en attente pour cette inscription.');
        if (new Date(e.offerExpiresAt) <= t) return bad(410, 'OFFER_EXPIRED', 'Cette proposition a expiré : le créneau a été libéré. Vous gardez votre place sur la liste.');
        if (answer === 'ACCEPT') {
          const [ok] = rowsOf(await tx.execute(sql`UPDATE "ProAppointment" SET status = 'confirmed', "updatedAt" = now() WHERE id = ${e.appt} AND "citizenUserId" = ${citizenUserId} AND status = 'offered' RETURNING id`));
          if (!ok) return bad(409, 'OFFER_CHANGED', 'Cette proposition vient de changer : rechargez la page.');
          await tx.execute(sql`UPDATE "ServiceWaitlistEntry" SET status = 'ACCEPTED', "respondedAt" = ${t}, "closedAt" = ${t}, "closeReasonCode" = 'OFFER_ACCEPTED', "updatedAt" = now() WHERE id = ${e.id} AND status = 'OFFERED'`);
          return { status: 200, body: { ok: true, entry: { id: e.id, status: 'ACCEPTED' }, appointment: { id: e.appt, status: 'CONFIRMED' } }, structureId: e.structureId };
        }
        await tx.execute(sql`UPDATE "ProAppointment" SET status = 'cancelled', "cancelledAt" = ${t}, "cancelledBy" = 'citizen', "updatedAt" = now() WHERE id = ${e.appt} AND status = 'offered'`);
        const stay = opts.stay === true && new Date(e.expiresAt) > t;
        await tx.execute(sql`UPDATE "ServiceWaitlistEntry" SET status = ${stay ? 'OPEN' : 'DECLINED'}, "offeredAppointmentId" = NULL, "offeredAt" = NULL, "offerExpiresAt" = NULL,
          "respondedAt" = ${t}, "closedAt" = ${stay ? null : t}, "closeReasonCode" = ${stay ? null : 'OFFER_DECLINED'}, "updatedAt" = now() WHERE id = ${e.id} AND status = 'OFFERED'`);
        return { status: 200, body: { ok: true, entry: { id: e.id, status: stay ? 'OPEN' : 'DECLINED' } }, structureId: e.structureId };
      });
      if (out.status === 200 && out.structureId) {
        try { await noticeStructure(waitlistNoticeOf(out.structureId), 'WAITLIST_UPDATE', { title: 'Réponse à une proposition de la liste d’attente', text: answer === 'ACCEPT' ? 'Une personne a accepté le créneau proposé depuis la liste d’attente.' : 'Une personne a refusé le créneau proposé depuis la liste d’attente.' }, { db: database }); } catch { /* the answer stands */ }
      }
      return { status: out.status, body: out.body };
    },
  };
}

/** the structure's side (coordinators). @param {{ database?: any, now?: () => Date, notice?: any }} [deps] */
export function waitlistPro(deps = {}) {
  const database = deps.database ?? defaultDb;
  const now = deps.now ?? (() => new Date());
  return {
    /**
     * the exception queue: waiting-list entries (date order, no identity beyond the position), pending requests without an assigned professional,
     * and the services where nobody is eligible (missing service mapping), with the codes that explain why.
     * @param {{ userId: string, structureId: string, role: string }} proCtx
     */
    async queue(proCtx) {
      if (!(await isAllocationCoordinator(proCtx, database))) return bad(403, 'COORDINATORS_ONLY', 'Réservé aux personnes chargées de la coordination ou du planning.');
      if (!(await caseworkSchemaInstalled(database))) return bad(503, 'ALLOCATION_V2_UNAVAILABLE', 'Cette fonction n’est pas disponible sur ce service.');
      await expireWaitlist({ structureId: proCtx.structureId }, { database, now: now() });
      const config = await readBookingConfig(proCtx.structureId, database);
      const entries = rowsOf(await database.execute(sql`SELECT e.id, e.status, e."serviceId", v.name AS service, e."createdAt", e."expiresAt", e."offerExpiresAt", e."offerCount", e."createdVia",
        row_number() OVER (PARTITION BY e."serviceId" ORDER BY e."createdAt", e.id) AS position
        FROM "ServiceWaitlistEntry" e JOIN "ProRdvService" v ON v.id = e."serviceId" WHERE e."structureId" = ${proCtx.structureId} AND e.status IN ('OPEN', 'OFFERED')
        ORDER BY e."serviceId", e."createdAt", e.id`));
      const unassigned = rowsOf(await database.execute(sql`SELECT a.id, a.status, a."startAt", a."serviceId", v.name AS service FROM "ProAppointment" a LEFT JOIN "ProRdvService" v ON v.id = a."serviceId"
        WHERE a."structureId" = ${proCtx.structureId} AND a."createdByProUserId" IS NULL AND a."citizenUserId" IS NOT NULL AND a."startAt" > ${now()}
          AND a.status IN ('requested', 'confirmed', 'booked', 'clarification_requested') ORDER BY a."startAt" LIMIT 100`));
      const services = rowsOf(await database.execute(sql`SELECT id, name, modes FROM "ProRdvService" WHERE "structureId" = ${proCtx.structureId} AND "isActive" = true ORDER BY name`));
      const { evaluateTeamV2 } = await import('./rdv-allocation.js');
      /** @type {any[]} */
      const uncovered = [];
      for (const s of services) {
        const ev = await evaluateTeamV2(database, { structureId: proCtx.structureId, serviceId: String(s.id), mode: null, config, at: now() });
        if (!ev.eligible.length) {
          /** @type {Record<string, number>} */
          const counts = {};
          for (const c of ev.considered) for (const code of c.codes) counts[code] = (counts[code] || 0) + 1;
          uncovered.push({ serviceId: s.id, service: s.name, reasons: counts });
        }
      }
      return { status: 200, body: { waitlist: entries.map((e) => ({ id: e.id, status: e.status, serviceId: e.serviceId, service: e.service, position: Number(e.position), since: e.createdAt,
        expiresAt: e.expiresAt, offerExpiresAt: e.offerExpiresAt, offerCount: e.offerCount, createdVia: e.createdVia })),
        unassigned: unassigned.map((a) => ({ id: a.id, status: a.status, startAt: a.startAt, serviceId: a.serviceId, service: a.service })), uncoveredServices: uncovered } };
    },
    /**
     * offers a slot to a waiting-list entry: the slot is RESERVED (status `offered`) through the v2 booking (allocation record, resources, locks) and
     * the entry marked OFFERED in the same transaction. { entryId, startAt, proUserId? }
     * @param {{ userId: string, structureId: string, role: string }} proCtx @param {Record<string, unknown>} body
     */
    async offer(proCtx, body) {
      if (!(await isAllocationCoordinator(proCtx, database))) return bad(403, 'COORDINATORS_ONLY', 'Réservé aux personnes chargées de la coordination ou du planning.');
      if (!(await caseworkSchemaInstalled(database))) return bad(503, 'ALLOCATION_V2_UNAVAILABLE', 'Cette fonction n’est pas disponible sur ce service.');
      const t = now();
      await expireWaitlist({ structureId: proCtx.structureId }, { database, now: t });
      const [e] = rowsOf(await database.execute(sql`SELECT id, status, "serviceId", "citizenUserId", "offerCount", "expiresAt" FROM "ServiceWaitlistEntry" WHERE id = ${String(body.entryId || '')} AND "structureId" = ${proCtx.structureId}`));
      if (!e) return bad(404, 'NOT_FOUND', 'Inscription introuvable.');
      if (e.status !== 'OPEN') return bad(409, 'ENTRY_NOT_OPEN', 'Cette inscription a déjà une proposition en cours ou est terminée.');
      const config = await readBookingConfig(proCtx.structureId, database);
      if (!(await allocationV2Active(config, database))) return bad(409, 'ALLOCATION_V2_NOT_ENABLED', 'Ces actions demandent l’allocation v2 de la structure.');
      const startAt = typeof body.startAt === 'string' ? new Date(body.startAt) : null;
      if (!startAt || Number.isNaN(startAt.getTime()) || startAt.getTime() < t.getTime() + 2 * 3_600_000) return bad(400, 'INVALID_SLOT', 'Choisissez un créneau à venir (au moins deux heures plus tard).');
      const [service] = rowsOf(await database.execute(sql`SELECT id, name, "durationMinutes", "bufferBeforeMinutes", "bufferAfterMinutes", modes FROM "ProRdvService" WHERE id = ${e.serviceId} AND "structureId" = ${proCtx.structureId} AND "isActive" = true`));
      if (!service) return bad(404, 'NOT_FOUND', 'Service introuvable.');
      const svc = { id: String(service.id), name: String(service.name), durationMinutes: Number(service.durationMinutes), bufferBeforeMinutes: Number(service.bufferBeforeMinutes || 0), bufferAfterMinutes: Number(service.bufferAfterMinutes || 0) };
      const mode = typeof body.mode === 'string' && body.mode ? body.mode : 'IN_PERSON';
      const endAt = new Date(startAt.getTime() + svc.durationMinutes * 60_000);
      const team = await import('./rdv-team.js');
      const rdv = await import('../_handlers/rdv.js');
      const eligible = await team.candidatesFor(proCtx.structureId, svc.id, config, database, { mode, at: startAt });
      const wanted = typeof body.proUserId === 'string' && body.proUserId ? eligible.filter((c) => c.id === body.proUserId) : eligible;
      if (!wanted.length) return bad(409, 'NO_ELIGIBLE_PROFESSIONAL', 'Personne de l’équipe ne peut recevoir ce service : complétez les services autorisés des membres.');
      const day = { from: new Date(startAt.getTime() - DAY), to: new Date(startAt.getTime() + DAY) };
      const { slots } = await team.teamSlots({ structure: { id: proCtx.structureId }, service: svc, mode, range: day, candidates: wanted, config });
      const slot = slots.find((s) => s.startAt === startAt.toISOString() && s.endAt === endAt.toISOString());
      const free = slot ? await team.calendarFree(wanted.filter((c) => slot.pros.includes(c.id)), svc, startAt, endAt) : [];
      if (!free.length) return bad(409, 'SLOT_TAKEN', 'Ce créneau n’est pas libre (horaires, agenda, absences, capacité ou ressources).');
      const offerExpiresAt = new Date(Math.min(t.getTime() + config.allocation.offerHours * 3_600_000, startAt.getTime() - 3_600_000));
      const [structure] = rowsOf(await database.execute(sql`SELECT id, slug, nom FROM "Structure" WHERE id = ${proCtx.structureId}`));
      const key = `wl:${e.id}:${Number(e.offerCount) + 1}`;
      const outcome = await rdv.bookTeamSlotV2({ structure, service: svc, mode, startAt, endAt,
        replay: async (/** @type {any} */ tx) => rowsOf(await tx.execute(sql`SELECT * FROM "ProAppointment" WHERE "citizenUserId" = ${e.citizenUserId} AND "idempotencyKey" = ${key}`))[0] || null,
        values: { structureId: proCtx.structureId, serviceId: svc.id, startAt, endAt, status: 'offered', beneficiaryName: 'Particulier', citizenUserId: e.citizenUserId, idempotencyKey: key, visioEnabled: false, mode },
        candidates: free, choiceKind: wanted.length === 1 && body.proUserId ? 'ONE' : 'ANY', citizenUserId: e.citizenUserId, decidedByProUserId: proCtx.userId,
        afterInsert: async (/** @type {any} */ tx, /** @type {any} */ appt) => {
          const [upd] = rowsOf(await tx.execute(sql`UPDATE "ServiceWaitlistEntry" SET status = 'OFFERED', "offeredAppointmentId" = ${appt.id}, "offeredAt" = ${t}, "offerExpiresAt" = ${offerExpiresAt},
            "offerCount" = "offerCount" + 1, "updatedAt" = now() WHERE id = ${e.id} AND status = 'OPEN' RETURNING id`));
          return upd ? null : { kind: 'conflict', code: 'ENTRY_NOT_OPEN' };
        } });
      if (outcome.kind === 'replay') return bad(409, 'ENTRY_NOT_OPEN', 'Cette proposition existe déjà.');
      if (outcome.kind !== 'created') return bad(409, outcome.code === 'ENTRY_NOT_OPEN' ? 'ENTRY_NOT_OPEN' : outcome.code === 'RESOURCE_UNAVAILABLE' ? 'RESOURCE_UNAVAILABLE' : 'SLOT_TAKEN', 'Ce créneau ne peut pas être proposé (déjà pris, ou inscription déjà servie).');
      let notification = 'FAILED';
      try {
        notification = String(await (deps.notice ?? noticeCitizen)({ id: outcome.appointment.id, structureId: proCtx.structureId, citizenUserId: e.citizenUserId }, 'WAITLIST_OFFER', {
          subject: 'Un créneau vous est proposé - Accès Direct Aide', mailKind: 'waitlist_offer',   // R11-H (AUD-218): its own neutral kind
          text: `Un créneau s’est libéré pour le service que vous attendiez : le ${formatParis(startAt)} (Europe/Paris). Il vous est réservé jusqu’au ${formatParis(offerExpiresAt)}.\n\nAcceptez-le ou refusez-le dans Mes rendez-vous. Sans réponse, il sera libéré et vous garderez votre place sur la liste.` }, { db: database }));
      } catch (/** @type {any} */ error) {
        logger.warn({ err: { name: error instanceof Error ? error.name : 'Error' } }, '[rdv-waitlist] offer notice failed');
      }
      return { status: 201, body: { ok: true, entry: { id: e.id, status: 'OFFERED', offerExpiresAt: offerExpiresAt.toISOString() }, appointment: { id: outcome.appointment.id }, notification: { citizenEmail: notification } } };
    },
  };
}
