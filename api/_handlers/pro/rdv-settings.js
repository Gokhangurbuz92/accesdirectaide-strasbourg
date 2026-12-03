import crypto from 'node:crypto';
import { db } from '../../../src/db/index.js';
import { StructureRdvSettings, Structure } from '../../../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { AUTH_ROLE, logProAudit, requireProStructureContext } from '../../_utils/auth.js';
import { clientIp } from '../../_utils/client-ip.js';
import { getProRdvReadiness } from '../../_utils/pro-rdv-readiness.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { flagsOf, requestGuestSchema, settingsTable } from '../../_utils/schema-features.js';
import { RESOURCE_KINDS, MEMBER_MODES, asConfirmation, parseBookingConfig, parseCapacity, readBookingConfig, unconfirmedServiceScopes, writeBookingConfig } from '../../_services/rdv-booking-config.js';
import { sql } from 'drizzle-orm';
import { MEMBER_LABEL_SQL } from '../../_utils/member-label.js';

const BOOKING_MODES = new Set(['IN_PERSON', 'VIDEO', 'BOTH']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function normalizeOptionalString(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function normalizeBookingMode(value) {
  if (typeof value !== 'string') return null;
  const mode = value.trim().toUpperCase();
  return BOOKING_MODES.has(mode) ? mode : null;
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function normalizeEmail(value) {
  const normalized = normalizeOptionalString(value);
  if (!normalized) return null;
  const lower = normalized.toLowerCase();
  return EMAIL_RE.test(lower) ? lower : null;
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function normalizePhone(value) {
  const normalized = normalizeOptionalString(value);
  if (!normalized) return null;
  const compact = normalized.replace(/\s+/g, '');
  const safe = compact.replace(/[^\d+().-]/g, '');
  if (!safe) return null;
  return safe.slice(0, 32);
}

/**
 * @param {any} row
 */
function serialize(row) {
  return {
    id: row.id,
    structureId: row.structureId,
    structure_id: row.structureId,
    isPublished: row.isPublished,
    is_published: row.isPublished,
    bookingMode: row.bookingMode,
    booking_mode: row.bookingMode,
    contactEmail: row.contactEmail || null,
    contact_email: row.contactEmail || null,
    contactPhone: row.contactPhone || null,
    contact_phone: row.contactPhone || null,
    publishedAt: row.publishedAt || null,
    published_at: row.publishedAt || null,
    // R42 (DEC-R42-01): account-free booking is retired — always false; an account is required to ask for an appointment
    allowGuestBooking: false,
    accountRequired: true,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * @param {string} structureId
 */
async function getOrCreateSettings(structureId) {
  // R41-B: before migration 0043 (Production 0042) the table has no allowGuestBooking column: it is never named (select, insert, returning)
  const T = settingsTable(await requestGuestSchema(db));
  let settings = await db.query.StructureRdvSettings.findFirst({
    columns: flagsOf(T),
    where: eq(StructureRdvSettings.structureId, structureId),
  });

  if (settings) return settings;

  const structure = await db.query.Structure.findFirst({
    where: eq(Structure.id, structureId),
    columns: { id: true, is_pro_enabled: true },
  });

  const initialPublished = Boolean(structure?.is_pro_enabled);
  const [newSettings] = await db.insert(T).values({
      id: crypto.randomUUID(),
      structureId,
      isPublished: initialPublished,
      bookingMode: 'IN_PERSON',
      contactEmail: null,
      contactPhone: null,
      updatedAt: new Date(),
      ...(initialPublished ? { publishedAt: new Date() } : { publishedAt: null }),
  }).returning();
  
  settings = newSettings;

  return settings;
}

/**
 * @param {import('../../_utils/http-types').ApiRequest} req
 * @param {import('../../_utils/http-types').ApiResponse} res
 */
async function handler(req, res) {
  const proCtx = requireProStructureContext(req, res);
  if (!proCtx) return;

  const { structureId, role } = proCtx;
  const canWrite = role === AUTH_ROLE.STRUCTURE_ADMIN || role === AUTH_ROLE.SUPERADMIN;

  if (req.method === 'GET') {
    const settings = await getOrCreateSettings(structureId);
    // R46: one honest status line per communication channel (e-mail, SMS, video, connected calendar) — states and variable NAMES only, never a secret
    const { channelStatuses } = await import('../../lib/communication-channels.js');
    const booking = await bookingView(structureId);
    // A-27: the connected calendar's busy times remove slots only with team choice (each professional's own agenda, api/_services/rdv-team.js); in the
    // default single-agenda mode no professional's calendar is read for the public slots — the status line says so instead of claiming it
    const channels = channelStatuses().map((c) => (c.channel === 'calendar' ? { ...c, appliesToSlots: booking.team.enabled === true } : c));
    return res.status(200).json({ ...serialize(settings), booking, channels });
  }

  if (req.method !== 'PUT' && req.method !== 'PATCH') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!canWrite) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const current = await getOrCreateSettings(structureId);
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  const hasIsPublished = typeof body.isPublished !== 'undefined' || typeof body.is_published !== 'undefined';
  const requestedPublished = hasIsPublished
    ? Boolean(body.isPublished ?? body.is_published)
    : current.isPublished;

  const hasBookingMode = typeof body.bookingMode !== 'undefined' || typeof body.booking_mode !== 'undefined';
  const nextBookingMode = hasBookingMode
    ? normalizeBookingMode(body.bookingMode ?? body.booking_mode)
    : current.bookingMode;

  if (!nextBookingMode) {
    return res.status(400).json({ error: 'Invalid bookingMode' });
  }

  const hasContactEmail = typeof body.contactEmail !== 'undefined' || typeof body.contact_email !== 'undefined';
  const nextContactEmail = hasContactEmail
    ? normalizeEmail(body.contactEmail ?? body.contact_email)
    : current.contactEmail;

  if (hasContactEmail && body.contactEmail != null && body.contactEmail !== '' && !nextContactEmail) {
    return res.status(400).json({ error: 'Invalid contactEmail' });
  }
  if (hasContactEmail && body.contact_email != null && body.contact_email !== '' && !nextContactEmail) {
    return res.status(400).json({ error: 'Invalid contactEmail' });
  }

  const hasContactPhone = typeof body.contactPhone !== 'undefined' || typeof body.contact_phone !== 'undefined';
  const nextContactPhone = hasContactPhone
    ? normalizePhone(body.contactPhone ?? body.contact_phone)
    : current.contactPhone;

  if (requestedPublished && !current.isPublished) {
    // getProRdvReadiness checks table presence via information_schema.
    const readiness = await getProRdvReadiness(db);
    if (!readiness.ok) {
      return res.status(409).json({
        error: 'rdv_not_ready',
        message: 'Base RDV non prete',
        missingTables: readiness.missingTables,
      });
    }
  }

  // R38 account-free booking — R42 (DEC-R42-01): retired. « yes » is refused on every database level (never silently dropped); « no » turns a LAB 0044
  // opt-in off. The opt-in can no longer re-enable anything (the guest routes answer 410 whatever it says).
  const hasAllowGuest = typeof body.allowGuestBooking !== 'undefined';
  if (hasAllowGuest && typeof body.allowGuestBooking !== 'boolean') {
    return res.status(400).json({ error: 'Invalid allowGuestBooking' });
  }
  if (body.allowGuestBooking === true) {
    return res.status(409).json({ error: 'GUEST_BOOKING_RETIRED', code: 'GUEST_BOOKING_RETIRED', message: 'La réservation sans compte n’existe plus : un compte est nécessaire pour demander un rendez-vous.' });
  }
  const features = await requestGuestSchema(db);
  const nextAllowGuest = false;

  // R42-A03 / A04: confirmation mode (structure / per service) and team choice — validated against this structure's services and members
  const booking = await readBookingPatch(structureId, body);
  if ('error' in booking) return res.status(booking.status || 400).json({ error: booking.error, code: booking.code || 'INVALID_BOOKING_CONFIG', ...(booking.members ? { members: booking.members } : {}) });
  if (booking.changed) {
    const saved = await writeBookingConfig(structureId, booking.config);
    await logProAudit('RDV_BOOKING_CONFIG_UPDATED', proCtx.userId, structureId, { confirmation: saved.confirmation, serviceOverrides: Object.keys(saved.services).length,
      teamEnabled: saved.team.enabled, bookableMembers: Object.values(saved.team.members).filter((m) => m.bookable).length,
      selectableMembers: Object.values(saved.team.members).filter((m) => m.selectable).length,
      // R11: the v2 switches (codes and counts only)
      engine: saved.allocation.engine, continuity: saved.allocation.continuity, waitlist: saved.allocation.waitlist,
      nominative: saved.publicChoice.nominative === null ? 'LEGACY' : String(saved.publicChoice.nominative), previous: saved.publicChoice.previous === null ? 'LEGACY' : String(saved.publicChoice.previous) }, clientIp(req));
  }

  const noChanges =
    nextAllowGuest === Boolean(current.allowGuestBooking) &&
    requestedPublished === current.isPublished &&
    nextBookingMode === current.bookingMode &&
    (nextContactEmail || null) === (current.contactEmail || null) &&
    (nextContactPhone || null) === (current.contactPhone || null);

  if (noChanges) {
    return res.status(200).json({ ...serialize(current), booking: await bookingView(structureId) });
  }

  const now = new Date();
  // Sequential operations (neon-http driver doesn't support transactions)
  const [settings] = await db.update(settingsTable(features)).set({
      isPublished: requestedPublished,
      bookingMode: nextBookingMode === 'IN_PERSON' || nextBookingMode === 'VIDEO' || nextBookingMode === 'BOTH' ? nextBookingMode : current.bookingMode,
      contactEmail: nextContactEmail || null,
      contactPhone: nextContactPhone || null,
      publishedAt: requestedPublished ? current.publishedAt || now : current.publishedAt,
      ...(features.guestBooking ? { allowGuestBooking: nextAllowGuest } : {}),
  }).where(eq(StructureRdvSettings.id, current.id)).returning();

  await db.update(Structure).set({
      is_pro_enabled: requestedPublished,
  }).where(eq(Structure.id, structureId));
  // R14: publishing or withdrawing the organization's public booking is journaled
  await logProAudit(requestedPublished === Boolean(current.isPublished) ? 'RDV_SETTINGS_UPDATED' : requestedPublished ? 'RDV_BOOKING_PUBLISHED' : 'RDV_BOOKING_UNPUBLISHED', proCtx.userId, structureId, { bookingMode: settings?.bookingMode || null }, clientIp(req));
  if (nextAllowGuest !== Boolean(current.allowGuestBooking)) {
    await logProAudit(nextAllowGuest ? 'RDV_GUEST_BOOKING_ENABLED' : 'RDV_GUEST_BOOKING_DISABLED', proCtx.userId, structureId, { allowGuestBooking: nextAllowGuest }, clientIp(req));
  }

  const updated = settings;

  return res.status(200).json({ ...serialize(updated), booking: await bookingView(structureId) });
}

/**
 * R42 — the booking configuration with what an administrator needs to set it: the structure's services and its active members (with whether their
 * sign-in is verified by MFA and whether they have a public display name — a professional is never shown publicly by e-mail).
 * @param {string} structureId
 */
async function bookingView(structureId) {
  const config = await readBookingConfig(structureId);
  // 02/12/2026: no login e-mail in the member list — the screens name a member by display name or « Membre xxxx » (label)
  const members = await db.execute(sql`SELECT u.id, u.role, u.mfa_enabled AS "mfaEnabled", p."displayName" AS "displayName", p."jobTitle" AS "jobTitle", ${MEMBER_LABEL_SQL} AS label
    FROM "ProUser" u LEFT JOIN "ProProfile" p ON p."proUserId" = u.id WHERE u."structureId" = ${structureId} AND u.status = 'active' ORDER BY u."createdAt", u.id`);
  const services = await db.execute(sql`SELECT id, name FROM "ProRdvService" WHERE "structureId" = ${structureId} ORDER BY name`);
  // R11 phase D: the v2 settings, whether they can be used here, and the members whose empty service list would need an explicit confirmation
  const { caseworkSchemaInstalled } = await import('../../_utils/schema-features.js');
  const { capabilityOpen } = await import('../../_utils/capabilities.js');
  const v2Available = capabilityOpen('rdv.allocation_v2') && (await caseworkSchemaInstalled(db));
  return {
    confirmation: config.confirmation,
    serviceConfirmation: Object.fromEntries(Object.entries(config.services).filter(([, v]) => v.confirmation).map(([id, v]) => [id, v.confirmation])),
    serviceAllocation: Object.fromEntries(Object.entries(config.services).filter(([, v]) => v.requiredFunctions || v.resources || v.external)
      .map(([id, v]) => [id, { requiredFunctions: v.requiredFunctions || [], resources: v.resources || [], external: v.external || [] }])),
    allocation: { ...config.allocation, auto: config.team.enabled, available: v2Available },
    publicChoice: config.publicChoice,
    scopeToConfirm: unconfirmedServiceScopes(config),
    team: config.team,
    members: members.rows.map((m) => ({ id: String(m.id), label: String(m.label), role: String(m.role), verified: m.mfaEnabled === true,
      displayName: typeof m.displayName === 'string' ? m.displayName : null, jobTitle: typeof m.jobTitle === 'string' ? m.jobTitle : null })),
    services: services.rows.map((r) => ({ id: String(r.id), name: String(r.name) })),
  };
}

/**
 * The next booking configuration from a PUT / PATCH body: `confirmation` ('DIRECT' | 'APPROVAL'), `serviceConfirmation` ({ serviceId: mode | null }),
 * `team` ({ enabled, members: { proUserId: { bookable, selectable, serviceIds } } }). Only this structure's services and active members are accepted.
 * @param {string} structureId @param {Record<string, unknown>} body
 * @returns {Promise<{ error: string, code?: string, status?: number, members?: string[] } | { changed: boolean, config: import('../../_services/rdv-booking-config.js').BookingConfig }>}
 */
async function readBookingPatch(structureId, body) {
  const touches = ['confirmation', 'serviceConfirmation', 'team', 'allocation', 'publicChoice', 'serviceAllocation'].some((k) => typeof body[k] !== 'undefined');
  const current = await readBookingConfig(structureId);
  if (!touches) return { changed: false, config: current };
  const serviceRows = await db.execute(sql`SELECT id FROM "ProRdvService" WHERE "structureId" = ${structureId}`);
  const serviceIds = new Set(serviceRows.rows.map((r) => String(r.id)));
  const memberRows = await db.execute(sql`SELECT id FROM "ProUser" WHERE "structureId" = ${structureId} AND status = 'active'`);
  const memberIds = new Set(memberRows.rows.map((r) => String(r.id)));
  const next = parseBookingConfig(current);
  if (typeof body.confirmation !== 'undefined') {
    const mode = asConfirmation(body.confirmation);
    if (!mode) return { error: 'confirmation doit valoir DIRECT ou APPROVAL.' };
    next.confirmation = mode;
  }
  if (typeof body.serviceConfirmation !== 'undefined') {
    const map = body.serviceConfirmation;
    if (typeof map !== 'object' || map === null || Array.isArray(map)) return { error: 'serviceConfirmation doit être un objet { service: mode }.' };
    for (const [id, value] of Object.entries(map)) {
      if (!serviceIds.has(id)) return { error: 'Service inconnu pour cette structure.' };
      if (value === null) { if (next.services[id]) { delete next.services[id].confirmation; if (!Object.keys(next.services[id]).length) delete next.services[id]; } continue; }
      const mode = asConfirmation(value);
      if (!mode) return { error: 'Le mode de confirmation d’un service doit valoir DIRECT ou APPROVAL.' };
      next.services[id] = { ...(next.services[id] || {}), confirmation: mode };
    }
  }
  if (typeof body.team !== 'undefined') {
    const team = body.team;
    if (typeof team !== 'object' || team === null || Array.isArray(team)) return { error: 'team doit être un objet.' };
    const t = /** @type {Record<string, unknown>} */ (team);
    if (typeof t.enabled !== 'undefined') {
      if (typeof t.enabled !== 'boolean') return { error: 'team.enabled doit être vrai ou faux.' };
      next.team.enabled = t.enabled;
    }
    if (typeof t.members !== 'undefined') {
      if (typeof t.members !== 'object' || t.members === null || Array.isArray(t.members)) return { error: 'team.members doit être un objet.' };
      for (const [id, value] of Object.entries(t.members)) {
        if (!memberIds.has(id)) return { error: 'Membre inconnu pour cette structure.' };
        if (value === null) { delete next.team.members[id]; continue; }
        if (typeof value !== 'object' || Array.isArray(value)) return { error: 'Réglage de membre invalide.' };
        const m = /** @type {Record<string, unknown>} */ (value);
        if ((typeof m.bookable !== 'undefined' && typeof m.bookable !== 'boolean') || (typeof m.selectable !== 'undefined' && typeof m.selectable !== 'boolean')) return { error: 'bookable et selectable doivent être vrai ou faux.' };
        const ids = typeof m.serviceIds === 'undefined' ? (next.team.members[id]?.serviceIds || []) : m.serviceIds;
        if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string' || !serviceIds.has(x))) return { error: 'serviceIds doit lister des services de cette structure.' };
        const bookable = typeof m.bookable === 'boolean' ? m.bookable : Boolean(next.team.members[id]?.bookable);
        const selectable = typeof m.selectable === 'boolean' ? m.selectable : Boolean(next.team.members[id]?.selectable);
        const prev = next.team.members[id] || {};
        /** @type {import('../../_services/rdv-booking-config.js').MemberConfig} */
        const member = { bookable, selectable: bookable && selectable, serviceIds: ids.map(String) };
        // R11 v2 fields: explicit « every service » confirmation, the member's modalities, declared capacity (kept when not sent)
        const all = typeof m.allServices === 'undefined' ? prev.allServices === true : m.allServices;
        if (typeof all !== 'boolean') return { error: 'allServices doit être vrai ou faux.' };
        if (all) member.allServices = true;
        const modes = typeof m.modes === 'undefined' ? prev.modes : m.modes;
        if (modes !== undefined && modes !== null) {
          if (!Array.isArray(modes) || modes.some((x) => !MEMBER_MODES.includes(String(x)))) return { error: 'modes doit lister IN_PERSON et / ou VIDEO.' };
          if (modes.length) member.modes = modes.map(String);
        }
        const capacity = typeof m.capacity === 'undefined' ? prev.capacity : m.capacity === null ? undefined : parseCapacity(m.capacity);
        if (typeof m.capacity !== 'undefined' && m.capacity !== null && !capacity) return { error: 'Capacité invalide (minutes par semaine, rendez-vous par jour ou par semaine : nombres entiers positifs).' };
        if (capacity) member.capacity = capacity;
        next.team.members[id] = member;
      }
    }
  }
  // R11 phase D: the v2 switches — allocation (engine, continuity, waiting list, offer duration) and the public choice (nominative, previous)
  if (typeof body.allocation !== 'undefined') {
    const a = body.allocation;
    if (typeof a !== 'object' || a === null || Array.isArray(a)) return { error: 'allocation doit être un objet.' };
    const al = /** @type {Record<string, unknown>} */ (a);
    if (typeof al.auto !== 'undefined') { if (typeof al.auto !== 'boolean') return { error: 'allocation.auto doit être vrai ou faux.' }; next.team.enabled = al.auto; }
    if (typeof al.engine !== 'undefined') { if (al.engine !== 'LEGACY' && al.engine !== 'V2') return { error: 'allocation.engine doit valoir LEGACY ou V2.' }; next.allocation.engine = al.engine; }
    for (const k of /** @type {const} */ (['continuity', 'waitlist'])) {
      if (typeof al[k] !== 'undefined') { if (typeof al[k] !== 'boolean') return { error: `allocation.${k} doit être vrai ou faux.` }; next.allocation[k] = /** @type {boolean} */ (al[k]); }
    }
    if (typeof al.offerHours !== 'undefined') {
      if (!Number.isInteger(al.offerHours) || Number(al.offerHours) < 1 || Number(al.offerHours) > 24 * 14) return { error: 'allocation.offerHours doit être un nombre d’heures entre 1 et 336.' };
      next.allocation.offerHours = Number(al.offerHours);
    }
  }
  if (typeof body.publicChoice !== 'undefined') {
    const p = body.publicChoice;
    if (typeof p !== 'object' || p === null || Array.isArray(p)) return { error: 'publicChoice doit être un objet.' };
    const pc = /** @type {Record<string, unknown>} */ (p);
    for (const k of /** @type {const} */ (['nominative', 'previous'])) {
      if (typeof pc[k] !== 'undefined') { if (typeof pc[k] !== 'boolean') return { error: `publicChoice.${k} doit être vrai ou faux.` }; next.publicChoice[k] = /** @type {boolean} */ (pc[k]); }
    }
  }
  if (typeof body.serviceAllocation !== 'undefined') {
    const map = body.serviceAllocation;
    if (typeof map !== 'object' || map === null || Array.isArray(map)) return { error: 'serviceAllocation doit être un objet { service: réglages }.' };
    for (const [id, value] of Object.entries(map)) {
      if (!serviceIds.has(id)) return { error: 'Service inconnu pour cette structure.' };
      const cur = { ...(next.services[id] || {}) };
      delete cur.requiredFunctions; delete cur.resources; delete cur.external;
      if (value !== null) {
        if (typeof value !== 'object' || Array.isArray(value)) return { error: 'Réglage de service invalide.' };
        const v = /** @type {Record<string, unknown>} */ (value);
        if (typeof v.requiredFunctions !== 'undefined') {
          if (!Array.isArray(v.requiredFunctions) || v.requiredFunctions.some((x) => typeof x !== 'string' || !/^[a-z][a-z0-9_.-]{1,63}$/.test(x))) return { error: 'requiredFunctions doit lister des codes de fonction.' };
          if (v.requiredFunctions.length) cur.requiredFunctions = v.requiredFunctions.map(String).slice(0, 20);
        }
        if (typeof v.resources !== 'undefined') {
          if (!Array.isArray(v.resources) || v.resources.some((r) => typeof r !== 'object' || r === null || !RESOURCE_KINDS.includes(String(r.kind)) || !Number.isInteger(r.units ?? 1) || Number(r.units ?? 1) < 1)) return { error: 'resources doit lister { kind, units }.' };
          if (v.resources.length) cur.resources = v.resources.map((r) => ({ kind: String(r.kind), units: Number(r.units ?? 1) })).slice(0, 5);
        }
        if (typeof v.external !== 'undefined') {
          if (!Array.isArray(v.external) || v.external.some((x) => typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(x) || x === structureId)) return { error: 'external doit lister d’autres structures.' };
          const ext = /** @type {string[]} */ (v.external).slice(0, 5);
          if (ext.length) {
            const ok = await db.execute(sql`SELECT id FROM "Structure" WHERE id = ANY(${`{${ext.join(',')}}`}::text[]) AND statut = 'actif' AND verification_status = 'VERIFIED'`);
            if (ok.rows.length !== ext.length) return { error: 'Une structure recommandée n’est pas vérifiée ou pas active dans l’annuaire.' };
            cur.external = ext;
          }
        }
      }
      if (Object.keys(cur).length) next.services[id] = cur; else delete next.services[id];
    }
  }
  // R11 (D2-§3-04, D2-§2-07): switching to the V2 engine never silently narrows nor widens anyone's services — refused while a bookable member has an
  // empty service list without the explicit « every service » confirmation; and refused where the v2 engine cannot run (capability closed, no 0066)
  if (next.allocation.engine === 'V2' && current.allocation.engine !== 'V2') {
    const { caseworkSchemaInstalled } = await import('../../_utils/schema-features.js');
    const { capabilityOpen } = await import('../../_utils/capabilities.js');
    if (!capabilityOpen('rdv.allocation_v2') || !(await caseworkSchemaInstalled(db))) return { error: 'L’allocation v2 n’est pas encore disponible sur ce service.', code: 'ALLOCATION_V2_UNAVAILABLE', status: 409 };
    // R12 (03/12/2026): the v2 allocation is a role-3 processing (art. 28(3)): opting in needs the structure's acceptance of the conditions in force
    const { requireStructureTerms } = await import('../../_services/structure-terms.js');
    const terms = await requireStructureTerms({ structureId }, db);
    if (!terms.ok) return { error: terms.message, code: terms.code, status: terms.status };
    const unconfirmed = unconfirmedServiceScopes(next);
    if (unconfirmed.length) return { error: 'Avant de passer à l’allocation v2, indiquez pour chaque membre les services qu’il assure (ou confirmez « tous les services »).', code: 'SERVICE_SCOPE_CONFIRMATION_REQUIRED', status: 409, members: unconfirmed };
  }
  return { changed: true, config: next };
}

export default withProRdvHandler('pro.rdv.settings', handler);
