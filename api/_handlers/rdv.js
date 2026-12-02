// @ts-nocheck
import { localizedMail } from '../_utils/mail-catalogue.js';
import { MINIMAL_PATH, minimalMail, resolveNotificationPrivacy } from '../lib/notification-privacy.js';
import { citizenMailLanguage } from '../_services/mail-language.js';
import crypto from 'node:crypto';
import logger from '../_utils/logger.js';
import { db } from '../../src/db/index.js';
import * as schema from '../../src/db/schema.js';
import { eq, and, lt, gt, asc, count , sql, isNull, inArray } from 'drizzle-orm';
import { buildAppointmentIcs } from '../_utils/ics.js';
import { calendarAttachment } from '../_services/appointment-notices.js';
import { getMailerStatus, mailLedgerStatus, sendMail } from '../_utils/mailer.js';
import { ACTIVE_APPOINTMENT_STATUSES, generateSlots, toBusyWindows, validateDateRange } from '../_utils/pro-rdv.js';
import { checkRateLimit, getClientIp, getRateLimitStatus } from '../_utils/rateLimit.js';
import { requireCitizenUser } from '../_utils/rdv-public-auth.js';
import { activeAppointmentWhere } from '../_utils/rdv-active.js';
// R41-B: the account-based surface works on a 0042 database (no guest columns): what the database has, read at most once a minute per process
import { appointmentTable, flagsOf, requestGuestSchema } from '../_utils/schema-features.js';
import { buildAppUrl } from '../_utils/user-auth.js';
import { formatParis, noticeCitizen, noticeStructure, recordNotice } from '../_services/appointment-notices.js';
import { MODE_LABELS, modeLabel, locationOf, locationText, normalizeMode, offeredModes, rulesFor } from '../lib/appointment-modes.js';
import { issueJoin, joinRefusal, joinWindow, publicVideoStatus } from '../lib/video-provider.js';
import { encrypt } from '../lib/crypto.js';
// R42: account-required booking — age rule, optional message, structure-controlled confirmation (Mode A / Mode B) and professional choice
import { bookingAgeRefusal } from '../_utils/booking-age.js';
import { MESSAGE_CONSENT_REFUSAL, bookingMessageRefusal, messageConsentGiven, validateBookingMessage } from '../_utils/rdv-message.js';
import { confirmationModeFor, readBookingConfig } from '../_services/rdv-booking-config.js';
import { contentMode } from '../lib/publicVisibility.js';
// R45 (ENG-LR-2, GDPR art. 9): the verified sensitivity of a service gates its online booking (sensitive: closed until the art. 9 gate; unknown: refused where review is enforced)
import { SENSITIVITY_CODES, bookingDecision, sensitivityRefusal, treatAsSensitive } from '../lib/service-sensitivity.js';
import { readServiceSensitivity, readServiceSensitivityMap } from '../_services/service-sensitivity-review.js';   // R42-CDGG: a synthetic fixture is bookable in LAB mode only

export const MAX_RANGE_DAYS = 14;
export const MAX_BOOKING_AHEAD_DAYS = 60;
export const MIN_BOOKING_DELAY_MINUTES = 5;
// PKG-3 / D-2 (owner decision 2026-10-19): an appointment may be moved while it starts at least 24 hours later, at most twice, as an atomic swap under the booking lock.
export const RESCHEDULE_MIN_NOTICE_HOURS = 24;
export const MAX_RESCHEDULES = 2;
const RESCHEDULABLE_STATUSES = ['booked', 'requested', 'confirmed'];
const CONFIRMATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const CONFIRMATION_TOKEN_VERSION = 1;
const PROCESS_LOCAL_CONFIRMATION_SECRET = crypto.randomBytes(32);
const bookingCollisionLocks = new Map();

function getConfirmationTokenSecret() {
  const configured = [
    process.env.RDV_CONFIRMATION_TOKEN_SECRET,
    process.env.AUTH_SECRET,
    process.env.JWT_SECRET,
    process.env.SESSION_SECRET,
  ].find((value) => typeof value === 'string' && value.length >= 32);

  if (configured) return Buffer.from(configured, 'utf8');
  if (process.env.NODE_ENV === 'production' || process.env.WS7_REQUIRE_DURABLE_RDV_SECRET === '1') {
    throw new Error('A durable RDV confirmation secret of at least 32 characters is required');
  }
  return PROCESS_LOCAL_CONFIRMATION_SECRET;
}

function digestIdentifier(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('base64url');
}

function signConfirmationPayload(encodedPayload) {
  return crypto
    .createHmac('sha256', getConfirmationTokenSecret())
    .update(encodedPayload, 'utf8')
    .digest('base64url');
}

/**
 * Issues a short-lived, signed, non-sequential appointment confirmation token.
 * Raw user identifiers are never embedded in the token payload.
 *
 * @param {{
 *  appointmentId: string,
 *  citizenUserId: string,
 *  nowMs?: number,
 *  ttlMs?: number,
 * }} input
 */
export function issueAppointmentConfirmationToken(input) {
  const appointmentId = toTrimmedString(input?.appointmentId);
  const citizenUserId = toTrimmedString(input?.citizenUserId);
  const nowMs = Number(input?.nowMs ?? Date.now());
  const ttlMs = Number(input?.ttlMs ?? CONFIRMATION_TOKEN_TTL_MS);

  if (!appointmentId || !citizenUserId) {
    throw new Error('appointmentId and citizenUserId are required');
  }
  if (!Number.isFinite(nowMs) || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error('Invalid confirmation token lifetime');
  }

  const expiresAtMs = nowMs + ttlMs;
  const payload = {
    v: CONFIRMATION_TOKEN_VERSION,
    ah: digestIdentifier(appointmentId),
    uh: digestIdentifier(citizenUserId),
    exp: expiresAtMs,
    n: crypto.randomBytes(18).toString('base64url'),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signConfirmationPayload(encodedPayload);

  return {
    token: `${encodedPayload}.${signature}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

/**
 * @param {unknown} token
 * @param {{
 *  appointmentId?: string,
 *  citizenUserId?: string,
 *  nowMs?: number,
 * }=} expected
 */
export function verifyAppointmentConfirmationToken(token, expected = {}) {
  const raw = toTrimmedString(token);
  if (!raw || raw.length > 2048) {
    return { ok: false, code: 'INVALID_APPOINTMENT_TOKEN' };
  }

  const parts = raw.split('.');
  if (
    parts.length !== 2
    || !/^[A-Za-z0-9_-]+$/.test(parts[0])
    || !/^[A-Za-z0-9_-]+$/.test(parts[1])
  ) {
    return { ok: false, code: 'INVALID_APPOINTMENT_TOKEN' };
  }

  const [encodedPayload, providedSignature] = parts;
  const expectedSignature = signConfirmationPayload(encodedPayload);
  const providedBuffer = Buffer.from(providedSignature, 'utf8');
  const expectedBuffer = Buffer.from(expectedSignature, 'utf8');

  if (
    providedBuffer.length !== expectedBuffer.length
    || !crypto.timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    return { ok: false, code: 'INVALID_APPOINTMENT_TOKEN' };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, code: 'INVALID_APPOINTMENT_TOKEN' };
  }

  const nowMs = Number(expected.nowMs ?? Date.now());
  if (
    payload?.v !== CONFIRMATION_TOKEN_VERSION
    || !Number.isFinite(payload?.exp)
    || payload.exp <= nowMs
    || typeof payload?.n !== 'string'
    || !/^[A-Za-z0-9_-]{20,}$/.test(payload.n)
  ) {
    return { ok: false, code: 'INVALID_APPOINTMENT_TOKEN' };
  }

  if (
    expected.appointmentId
    && payload.ah !== digestIdentifier(expected.appointmentId)
  ) {
    return { ok: false, code: 'INVALID_APPOINTMENT_TOKEN' };
  }

  if (
    expected.citizenUserId
    && payload.uh !== digestIdentifier(expected.citizenUserId)
  ) {
    return { ok: false, code: 'INVALID_APPOINTMENT_TOKEN' };
  }

  return {
    ok: true,
    expiresAt: new Date(payload.exp).toISOString(),
  };
}

/**
 * Local-release collision guard. Serializes booking mutations for one
 * structure/day so the second contender re-runs the DB overlap check after
 * the first mutation has completed.
 *
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} task
 * @returns {Promise<T>}
 */
export async function withBookingCollisionLock(key, task) {
  const lockKey = toTrimmedString(key);
  if (!lockKey || typeof task !== 'function') {
    throw new TypeError('A booking lock key and task are required');
  }

  const previous = bookingCollisionLocks.get(lockKey) || Promise.resolve();
  let releaseCurrent;
  const currentGate = new Promise((resolve) => {
    releaseCurrent = resolve;
  });
  const tail = previous.then(
    () => currentGate,
    () => currentGate,
  );
  bookingCollisionLocks.set(lockKey, tail);

  await previous.catch(() => undefined);

  try {
    return await task();
  } finally {
    releaseCurrent();
    if (bookingCollisionLocks.get(lockKey) === tail) {
      bookingCollisionLocks.delete(lockKey);
    }
  }
}

/**
 * @param {import('../_utils/http-types').ApiRequest} req
 * @returns {URL}
 */
function getUrl(req) {
  return new URL(req.url || '/api/rdv', `https://${req.headers?.host || 'localhost'}`);
}

/**
 * @param {import('../_utils/http-types').ApiRequest} req
 * @returns {string[]}
 */
function getPathSegments(req) {
  const pathname = getUrl(req).pathname || '';
  const normalized = pathname
    .replace(/^\/api\/rdv\/?/i, '')
    .replace(/^\/rdv\/?/i, '')
    .replace(/\/+$/, '');
  if (!normalized) return [];
  return normalized.split('/').filter(Boolean).map((segment) => decodeURIComponent(segment));
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function toTrimmedString(value) {
  return String(value || '').trim();
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function normalizeDateInput(value) {
  const raw = toTrimmedString(value);
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return `${raw}T00:00:00.000Z`;
  }
  return raw;
}

/**
 * @param {unknown} value
 * @returns {string | null}
 */
function normalizeToDateInput(value) {
  const raw = toTrimmedString(value);
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return `${raw}T23:59:59.999Z`;
  }
  return raw;
}

/**
 * @param {Date} value
 * @returns {Date}
 */
function startOfUtcDay(value) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(), 0, 0, 0, 0));
}

/**
 * @param {Date} value
 * @returns {Date}
 */
function endOfUtcDay(value) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(), 23, 59, 59, 999));
}

/**
 * @param {Date} value
 * @returns {Date}
 */
function addDaysUtc(value, days) {
  return new Date(value.getTime() + Number(days || 0) * 24 * 60 * 60 * 1000);
}

/**
 * @param {Array<{ startAt: string, endAt: string }>} slots
 */
function groupSlotsByDay(slots) {
  /** @type {Map<string, Array<{ startAt: string, endAt: string }>>} */
  const byDay = new Map();
  for (const slot of slots) {
    const day = String(slot.startAt || '').slice(0, 10);
    if (!day) continue;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(slot);
  }

  return Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, daySlots]) => ({
      date,
      slots: daySlots,
    }));
}

/**
 * @param {string} slug
 */
export async function loadStructureBySlug(slug) {
  const guestColumn = (await requestGuestSchema(db)).guestBooking;   // R41-B: allowGuestBooking is a 0043 column
  const structure = await db.query.Structure.findFirst({
    where: (t, { eq, and }) => and(eq(t.slug, slug), eq(t.statut, 'actif')),
    columns: {
      id: true,
      slug: true,
      nom: true,
      is_pro_enabled: true,
      adresse: true,
      code_postal: true,
      ville: true,
      accessibilite_pmr: true,
      verification_status: true,
      data_origin: true,
    },
    with: {
      rdvSettings: {
        columns: {
          isPublished: true,
          bookingMode: true,
          ...(guestColumn ? { allowGuestBooking: true } : {}),
        },
      },
    },
  });

  if (!structure) return null;
  // R42-CDGG (DEC-R42-03): a synthetic fixture (the fictional LAB pilot « CDGG Conseil ») exists for LAB mode only: outside it (strict mode, always in
  // Production) it is not a structure of the booking either — the same answer as an unknown slug, on every booking route
  if (structure.data_origin === 'synthetic_fixture' && contentMode() !== 'lab') return null;

  // rdvSettings is a `many` relation → array in Drizzle
  const settings = Array.isArray(structure.rdvSettings) ? structure.rdvSettings[0] : structure.rdvSettings;
  const isPublished =
    settings && typeof settings.isPublished === 'boolean'
      ? settings.isPublished
      : Boolean(structure.is_pro_enabled);

  return {
    id: structure.id,
    slug: structure.slug,
    nom: structure.nom,
    isPublished,
    // PKG-5 / E01: NEW bookings (services, slots, booking, a move to a new slot) need an active, identity-verified organization (api/_utils/org-eligibility.js)
    bookable: Boolean(isPublished) && structure.verification_status === 'VERIFIED',
    bookingMode: settings?.bookingMode || 'IN_PERSON',
    // R38: account-free booking only when the structure explicitly opted in (no settings row = no)
    allowGuestBooking: Boolean(settings?.allowGuestBooking),
    location: locationOf(structure),
    // raw address fields, so appointment payloads composed in this request carry the same location as reloaded ones
    adresse: structure.adresse, code_postal: structure.code_postal, ville: structure.ville, accessibilite_pmr: structure.accessibilite_pmr, verification_status: structure.verification_status, data_origin: structure.data_origin,
  };
}

/**
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {string} kind
 * @param {string} userId
 */
async function enforcePublicRdvRateLimit(req, kind, userId) {
  const ip = getClientIp(req);
  const action = kind === 'write' ? 'RDV_PUBLIC_WRITE' : 'RDV_PUBLIC_READ';
  const key = `${userId || 'anonymous'}:${ip}`;
  const result = await checkRateLimit(action, key);
  if (!result.allowed) {
    return {
      allowed: false,
      status: getRateLimitStatus(result),
      error: result.error || { error: 'Too many requests' },
    };
  }

  return { allowed: true };
}

function buildAppointmentManageUrl(appointmentId, structureSlug, confirmationToken = '') {
  const safeSlug = toTrimmedString(structureSlug);
  if (!safeSlug) return null;

  const params = new URLSearchParams({
    appointment: toTrimmedString(appointmentId),
  });
  const token = toTrimmedString(confirmationToken);
  const fragment = new URLSearchParams();
  if (token) fragment.set('token', token);

  const url = new URL(buildAppUrl(`/rdv/${encodeURIComponent(safeSlug)}/booking?${params.toString()}`));
  if (token) url.hash = fragment.toString();
  return url.toString();
}

/**
 * @param {any} appointment
 * @param {{
 *  structureSlug?: string | null,
 *  confirmationToken?: string | null,
 *  confirmationExpiresAt?: string | null,
 *  includeCalendar?: boolean,
 *  extraSequence?: number,
 * }=} options
 */
function serializeAppointment(appointment, options = {}) {
  const structureSlug = toTrimmedString(options.structureSlug || appointment?.structure?.slug || '');
  const manageUrl = buildAppointmentManageUrl(
    appointment.id,
    structureSlug,
    options.confirmationToken || '',
  );

  const startsAt = appointment.startAt instanceof Date ? appointment.startAt : null;
  const endsAt = appointment.endAt instanceof Date ? appointment.endAt : null;
  const structureName = appointment?.structure?.nom || '';
  const serviceName = appointment?.service?.name || '';
  const state = appointmentState(appointment);
  // R42: a pending request is never presented as confirmed — no calendar file until the structure accepts it
  const calendar = options.includeCalendar && state === 'CONFIRMED' && startsAt && endsAt && structureName && serviceName
    ? {
        filename: `acces-direct-aide-rdv-${appointment.id}.ics`,
        contentType: 'text/calendar; charset=utf-8',
        content: buildAppointmentIcs({
          appointmentId: appointment.id,
          startAt: startsAt,
          endAt: endsAt,
          structureName,
          serviceName,
          manageUrl,
          sequence: Number(appointment.rescheduleCount || 0) + Number(options.extraSequence || 0),   // R47: + the structure's own moves
          location: icsLocation(appointment),
        }),
      }
    : null;

  return {
    id: appointment.id,
    status: String(appointment.status || '').toUpperCase(),
    // R42: the true state shown to the person (REQUESTED = awaiting the structure's approval; never shown as confirmed)
    state,
    awaitingApproval: state === 'REQUESTED',
    rescheduled: Number(appointment.rescheduleCount || 0) > 0,
    // R43 (E6): whether the person's own optional message is kept (never its text: the person's JSON does not echo it).
    // R45 (ENG-LR-1, art. 7(3)): withdrawable at any time while it exists — before or after the start, whatever the status
    hasMessage: Boolean(appointment.citizenUserId && appointment.notes),
    canWithdrawMessage: Boolean(appointment.citizenUserId && appointment.notes),
    startsAt: startsAt ? startsAt.toISOString() : null,
    endsAt: endsAt ? endsAt.toISOString() : null,
    cancelledAt: appointment.cancelledAt instanceof Date ? appointment.cancelledAt.toISOString() : null,
    cancelledBy: appointment.cancelledBy || null,
    mode: appointment.mode || 'IN_PERSON',
    location: (appointment.mode || 'IN_PERSON') === 'IN_PERSON' ? locationOf(appointment.structure) : null,
    video: appointment.mode === 'VIDEO'
      ? {
          approved: Boolean(appointment.visioApprovedAt),
          consent: Boolean(appointment.visioCitizenConsentAt),
          opensAt: startsAt && endsAt ? joinWindow(appointment).opensAt.toISOString() : null,
          closesAt: startsAt && endsAt ? joinWindow(appointment).closesAt.toISOString() : null,
          service: publicVideoStatus(),
        }
      : null,
    reschedule: startsAt
      ? {
          count: Number(appointment.rescheduleCount || 0),
          max: MAX_RESCHEDULES,
          until: new Date(startsAt.getTime() - RESCHEDULE_MIN_NOTICE_HOURS * 3_600_000).toISOString(),
        }
      : null,
    structure: appointment.structure
      ? {
          id: appointment.structure.id,
          slug: appointment.structure.slug,
          name: appointment.structure.nom,
        }
      : null,
    service: appointment.service
      ? {
          id: appointment.service.id,
          name: appointment.service.name,
          durationMinutes: appointment.service.durationMinutes,
        }
      : null,
    manageUrl,
    confirmation: options.confirmationToken
      ? {
          token: options.confirmationToken,
          expiresAt: options.confirmationExpiresAt || null,
        }
      : null,
    calendar,
  };
}

/**
 * R42 — the state of an appointment as the person sees it, from the stored status (a free-text column on 0042: no new status needs a migration).
 *   requested -> REQUESTED (Mode B, awaiting the structure) or EXPIRED once its start passed unanswered; booked / confirmed / locked -> CONFIRMED;
 *   refused -> REFUSED; expired -> EXPIRED; cancelled -> CANCELLED; done -> COMPLETED; no_show -> NO_SHOW. « Rescheduled » is a flag (rescheduleCount).
 * @param {{ status?: string, startAt?: Date | string }} row @param {number} [now]
 */
export function appointmentState(row, now = Date.now()) {
  const status = String(row?.status || '').toLowerCase();
  if (status === 'requested') return row?.startAt && new Date(row.startAt).getTime() <= now ? 'EXPIRED' : 'REQUESTED';
  if (status === 'booked' || status === 'confirmed' || status === 'locked') return 'CONFIRMED';
  if (status === 'refused') return 'REFUSED';
  if (status === 'expired') return 'EXPIRED';
  if (status === 'cancelled') return 'CANCELLED';
  if (status === 'done') return 'COMPLETED';
  if (status === 'no_show') return 'NO_SHOW';
  // R11 phase D: the pending states of the v2 request handling (a proposal is never shown as a confirmed appointment)
  if (['clarification_requested', 'alternative_proposed', 'reassignment_proposed', 'offered'].includes(status)) {
    return row?.startAt && new Date(row.startAt).getTime() <= now ? 'EXPIRED' : status.toUpperCase();
  }
  if (status === 'transfer_proposed') return 'TRANSFER_PROPOSED';
  return 'UNKNOWN';
}

/** LOCATION of the calendar event: the address for an in-person appointment; never a meeting link for a video one (the secure access is in Mes rendez-vous). */
export function icsLocation(appointment) {
  if (appointment.mode === 'VIDEO') return 'À distance (visio) - accès sécurisé depuis Mes rendez-vous';
  const loc = locationOf(appointment.structure);
  return loc ? loc.address : '';
}

/** The modality part of a confirmation / reminder text. */
export function modalityText(appointment) {
  if (appointment.mode === 'VIDEO') {
    return `Modalité : ${MODE_LABELS.VIDEO}. L’accès sécurisé à la visio se fait depuis Mes rendez-vous (${buildAppUrl('/compte/rendez-vous')}), `
      + `à partir de 15 minutes avant l’heure, une fois la visio validée par la structure. Aucun lien n’est envoyé par e-mail. Aucun enregistrement.`;
  }
  return `Modalité : ${MODE_LABELS.IN_PERSON}.\n${locationText(locationOf(appointment.structure))}`;
}

function createConfirmedAppointmentPayload(appointment, options = {}) {
  const citizenUserId = toTrimmedString(options.citizenUserId || appointment?.citizenUserId || '');
  const structureSlug = toTrimmedString(options.structureSlug || appointment?.structure?.slug || '');

  const confirmation = issueAppointmentConfirmationToken({
    appointmentId: appointment.id,
    citizenUserId,
  });

  return {
    confirmation,
    payload: serializeAppointment(appointment, {
      structureSlug,
      confirmationToken: confirmation.token,
      confirmationExpiresAt: confirmation.expiresAt,
      includeCalendar: true,
    }),
  };
}

/**
 * @param {{
 *  appointment: any,
 *  structureName: string,
 *  structureSlug: string,
 *  serviceName: string,
 *  toEmail: string,
 *  confirmationToken: string,
 * }} input
 */
async function sendAppointmentConfirmationEmail(input) {
  // R45 / ENG-LR-3: the confirmation follows the appointment's privacy level (api/lib/notification-privacy.js; minimal by default: no structure, service,
  // date, place, link with an id or slug, nor calendar file)
  if ((await resolveNotificationPrivacy(input.appointment)).level === 'minimal') {
    const minimal = minimalMail(await citizenMailLanguage(input.appointment?.citizenUserId), { url: buildAppUrl(MINIMAL_PATH) });
    return sendMail({ to: input.toEmail, subject: minimal.subject, text: minimal.text, html: minimal.html, category: minimal.category });
  }
  const startsAt = new Date(input.appointment.startAt);
  const endsAt = new Date(input.appointment.endAt);
  const manageUrl = buildAppointmentManageUrl(
    input.appointment.id,
    input.structureSlug,
    input.confirmationToken,
  );

  const startsAtLocal = startsAt.toLocaleString('fr-FR', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'Europe/Paris',
  });

  const calendar = calendarAttachment({
    appointmentId: input.appointment.id,
    startAt: startsAt,
    endAt: endsAt,
    structureName: input.structureName,
    serviceName: input.serviceName,
    manageUrl,
    location: icsLocation(input.appointment),
  }, input.toEmail);

  const text = [
    `Votre rendez-vous est confirme avec ${input.structureName}.`,
    '',
    `Service: ${input.serviceName}`,
    `Date: ${startsAtLocal} (Europe/Paris)`,
    modalityText(input.appointment),
    '',
    `Gerer mon rendez-vous: ${manageUrl}`,
    '',
    "Si vous n'etes pas a l'origine de cette demande, ignorez cet email.",
  ].join('\n');

  // R42: neutral subject (the structure / service can reveal a sensitive context: body only); R43-MAIL: in the person's stored language
  const mail = localizedMail('appointment_confirmation', await citizenMailLanguage(input.appointment?.citizenUserId), text);
  return sendMail({
    to: input.toEmail,
    subject: mail.subject,
    text: mail.text,
    category: 'appointment_confirmation',
    attachments: [calendar],
  });
}

/**
 * R42 — what the person is told about the e-mail of this action: the REAL outcome, never an assumed delivery.
 *   ACCEPTED_BY_PROVIDER  a real provider accepted the message (not a proof of delivery)
 *   TEST_RECORDED         recorded in the test outbox, or validated by the provider sandbox (LAB / tests: nothing left, nothing delivered)
 *   NO_PROVIDER           no e-mail provider is configured: nothing was sent
 *   NOT_SENT              not sent (provider refusal or failure, no verified address, e-mails switched off by the person)
 * @param {unknown} out a sendMail() result, or a noticeCitizen() ledger status
 * @returns {'ACCEPTED_BY_PROVIDER' | 'TEST_RECORDED' | 'NO_PROVIDER' | 'NOT_SENT'}
 */
export function mailOutcome(out) {
  const v = typeof out === 'string' ? out : (out && typeof out === 'object' ? out.outcome : null);
  if (v === 'PROVIDER_ACCEPTED') return 'ACCEPTED_BY_PROVIDER';
  if (v === 'TEST_RECORDED' || v === 'SANDBOX_VALIDATED') return 'TEST_RECORDED';   // R45: a provider sandbox delivered nothing — simulated, never « sent »
  if (v === 'NOT_SENT' || (typeof out === 'string' && out !== 'PROVIDER_ACCEPTED' && !getMailerStatus().deliverable)) return 'NO_PROVIDER';
  return 'NOT_SENT';
}

/**
 * Helper: load appointment with service + structure relations
 * @param {string} appointmentId
 * @param {{ citizenUserId?: string, idempotencyKey?: string }=} where
 */
export async function loadAppointmentWithRelations(appointmentId, where = {}) {
  const columns = flagsOf(appointmentTable(await requestGuestSchema(db)));   // R41-B: only the columns this database has
  if (appointmentId) {
    return db.query.ProAppointment.findFirst({
      columns,
      where: (a, { eq }) => eq(a.id, appointmentId),
      with: {
        service: { columns: { id: true, name: true, durationMinutes: true } },
        structure: { columns: { id: true, slug: true, nom: true, adresse: true, code_postal: true, ville: true, accessibilite_pmr: true, verification_status: true, data_origin: true } },
      },
    });
  }
  if (where.citizenUserId && where.idempotencyKey) {
    return db.query.ProAppointment.findFirst({
      columns,
      where: (a, { eq, and }) => and(eq(a.citizenUserId, where.citizenUserId), eq(a.idempotencyKey, where.idempotencyKey)),
      with: {
        service: { columns: { id: true, name: true, durationMinutes: true } },
        structure: { columns: { id: true, slug: true, nom: true, adresse: true, code_postal: true, ville: true, accessibilite_pmr: true, verification_status: true, data_origin: true } },
      },
    });
  }
  return null;
}

/**
 * Helper: find overlapping appointments using Query Builder (supports lt/gt/in)
 * @param {any} dbOrTx - db or tx instance
 * @param {{ structureId: string, statuses: string[], startBefore: Date, endAfter: Date }} params
 */
async function findOverlappingAppointments(dbOrTx, params) {
  const features = await requestGuestSchema(db);
  const rows = await dbOrTx
    .select()
    .from(appointmentTable(features))
    .where(
      and(
        eq(schema.ProAppointment.structureId, params.structureId),
        activeAppointmentWhere(schema.ProAppointment, new Date(), features),   // R38: the shared « still active » rule (params.statuses is ACTIVE_APPOINTMENT_STATUSES)
        lt(schema.ProAppointment.startAt, params.startBefore),
        gt(schema.ProAppointment.endAt, params.endAfter),
      ),
    );

  // Load service relation for buffer minutes
  const withService = await Promise.all(
    rows.map(async (appt) => {
      const service = appt.serviceId
        ? await db.query.ProRdvService.findFirst({
            where: (s, { eq }) => eq(s.id, appt.serviceId),
            columns: { bufferBeforeMinutes: true, bufferAfterMinutes: true },
          })
        : null;
      return { ...appt, service };
    }),
  );

  return withService;
}

/**
 * Helper: find time-offs overlapping a range using Query Builder
 * @param {any} dbOrTx
 * @param {{ structureId: string, startBefore: Date, endAfter: Date }} params
 */
async function findOverlappingTimeOffs(dbOrTx, params) {
  return dbOrTx
    .select({ startAt: schema.ProTimeOff.startAt, endAt: schema.ProTimeOff.endAt })
    .from(schema.ProTimeOff)
    .where(
      and(
        eq(schema.ProTimeOff.structureId, params.structureId),
        isNull(schema.ProTimeOff.proUserId),   // R24 (owner decision R18.5): only a closure of the structure removes public slots, not one member's absence
        lt(schema.ProTimeOff.startAt, params.startBefore),
        gt(schema.ProTimeOff.endAt, params.endAfter),
      ),
    );
}

/**
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function getServices(req, res) {
  const segments = getPathSegments(req);
  const structureSlug = toTrimmedString(segments[1]);

  if (!structureSlug) {
    return res.status(400).json({ error: 'structure slug is required' });
  }

  const auth = await requireCitizenUser(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  }

  const rateLimit = await enforcePublicRdvRateLimit(req, 'read', auth.user.id);
  if (!rateLimit.allowed) {
    return res.status(rateLimit.status).json(rateLimit.error);
  }

  const structure = await loadStructureBySlug(structureSlug);
  if (!structure || !structure.bookable) {
    return res.status(404).json({ error: 'RDV indisponible' });
  }

  const services = await db.query.ProRdvService.findMany({
    where: (s, { eq, and }) => and(eq(s.structureId, structure.id), eq(s.isActive, true)),
    columns: {
      id: true,
      name: true,
      durationMinutes: true,
      bufferBeforeMinutes: true,
      bufferAfterMinutes: true,
      modes: true,
    },
    orderBy: (s, { asc }) => [asc(s.name)],
  });
  // PKG-3: each service lists the modalities really bookable now (structure x service x video activation); ?mode= keeps only the services offering it
  const video = publicVideoStatus();
  const wanted = normalizeMode(req.query?.mode);
  const items = services.map((service) => ({
    id: service.id,
    name: service.name,
    durationMinutes: service.durationMinutes,
    bufferBeforeMinutes: service.bufferBeforeMinutes,
    bufferAfterMinutes: service.bufferAfterMinutes,
    modes: offeredModes(structure.bookingMode, service.modes, video),
  })).filter((service) => service.modes.length && (!wanted || service.modes.includes(wanted)));
  const modes = ['IN_PERSON', 'VIDEO'].filter((m) => services.some((service) => offeredModes(structure.bookingMode, service.modes, video).includes(m)));
  // R42: how each service's requests are confirmed (Mode A / Mode B) and whether a professional can be chosen (the list itself: GET …/team)
  const config = await readBookingConfig(structure.id);
  for (const item of items) item.confirmation = confirmationModeFor(config, item.id);
  // R45 (ENG-LR-2): whether each service is bookable online now. Describes the SERVICE, never the person: OPEN, or CONTACT_STRUCTURE (the person is
  // pointed to the structure's public channels); explicitConsent = the separate art. 9 box will be asked; protectedPrivacy = no analytics / URL context.
  const sensitivity = await readServiceSensitivityMap(structure.id);
  for (const item of items) {
    const value = sensitivity.get(item.id) || 'unknown';
    const decision = bookingDecision(value);
    item.onlineBooking = decision.allowed ? 'OPEN' : 'CONTACT_STRUCTURE';
    item.explicitConsent = decision.allowed ? decision.requiresConsent : false;
    item.protectedPrivacy = treatAsSensitive(value);
  }

  return res.status(200).json({
    teamChoice: config.team.enabled,
    structure: {
      slug: structure.slug,
      name: structure.nom,
      bookingMode: structure.bookingMode,
      modes,
      location: structure.location,
    },
    video,
    items,
  });
}

/**
 * The bookable slots of one service and modality in a range (rules of that modality, minus the active appointments with their buffers and the closures of the
 * structure, never inside the minimum delay nor beyond the booking horizon). R38: shared by the citizen and the account-free slot lists.
 * @param {any} structure @param {any} service @param {string} mode @param {{ from: Date, to: Date }} range
 */
export async function computePublicSlots(structure, service, mode, range, { exceptId = null } = {}) {
  const rules = rulesFor(await db.query.ProAvailabilityRule.findMany({
    where: (r, { eq, and }) => and(eq(r.structureId, structure.id), eq(r.isActive, true)),
    orderBy: (r, { asc }) => [asc(r.weekday), asc(r.startTime)],
  }), mode);

  const appointments = (await findOverlappingAppointments(db, {
    structureId: structure.id,
    statuses: ACTIVE_APPOINTMENT_STATUSES,
    startBefore: range.to,
    endAfter: range.from,
  })).filter((a) => a.id !== exceptId);   // a moved appointment does not block its own new slot

  const timeOffs = await findOverlappingTimeOffs(db, {
    structureId: structure.id,
    startBefore: range.to,
    endAfter: range.from,
  });

  const busyWindows = [
    ...toBusyWindows(appointments),
    ...timeOffs.map((timeOff) => ({ start: timeOff.startAt, end: timeOff.endAt })),
  ];

  const slots = generateSlots({
    rules,
    from: range.from,
    to: range.to,
    durationMinutes: service.durationMinutes,
    bufferBeforeMinutes: service.bufferBeforeMinutes,
    bufferAfterMinutes: service.bufferAfterMinutes,
    busyWindows,
    maxSlots: 800,
  }).filter(withinBookingWindow);   // PKG-3 / B02 (DTA-B26): a slot the booking would refuse is never listed

  return { rules, slots };
}

/** PKG-3 / B02: never offer a slot the booking would refuse (already started / within the minimum delay / beyond the booking horizon) @param {{ startAt: string }} slot */
export function withinBookingWindow(slot) {
  const t = new Date(slot.startAt).getTime();
  return t >= Date.now() + MIN_BOOKING_DELAY_MINUTES * 60_000 && t <= addDaysUtc(new Date(), MAX_BOOKING_AHEAD_DAYS).getTime();
}

/**
 * R42: the bookable slots for a resolved professional choice — the structure's single agenda when it has no team choice (computePublicSlots), else the
 * union of the chosen professionals' own availability (api/_services/rdv-team.js). Only { startAt, endAt } leaves this function.
 * @param {any} structure @param {any} service @param {string} mode @param {{ from: Date, to: Date }} range @param {any} choice @param {{ exceptId?: string | null, config?: any }} [opts]
 */
export async function slotsForChoice(structure, service, mode, range, choice, { exceptId = null, config = null } = {}) {
  if (!choice || choice.kind === 'NONE') return computePublicSlots(structure, service, mode, range, { exceptId });
  const team = await import('../_services/rdv-team.js');
  const out = await team.teamSlots({ structure, service, mode, range, candidates: choice.candidates, exceptId, accept: withinBookingWindow, config });
  return { rules: out.rules, slots: out.slots.map((slot) => ({ startAt: slot.startAt, endAt: slot.endAt })) };
}

/**
 * A-26 — the slots a person's OWN appointment can be moved to: ONE source for the list shown in « Mes rendez-vous » (GET …/slots?appointment=<id>) and for
 * the move itself (POST …/appointments/:id/reschedule), so the panel never lists a slot the move refuses. With team choice the appointment keeps its
 * professional: only that professional's free slots (own hours, absences, connected calendar); otherwise the structure's single agenda. In both cases the
 * appointment being moved does not block its own neighbourhood (exceptId) and the booking window applies.
 * @param {{ structure: any, service: any, mode: string, range: { from: Date, to: Date }, appointment: any, config: any }} input
 * @returns {Promise<{ kind: 'PROFESSIONAL_UNAVAILABLE' } | { kind: 'TEAM' | 'SINGLE', assigned: any[], rules: any[], slots: Array<{ startAt: string, endAt: string }> }>}
 */
export async function slotsForMove({ structure, service, mode, range, appointment, config }) {
  if (config.team.enabled && appointment.createdByProUserId) {
    const team = await import('../_services/rdv-team.js');
    const assigned = (await team.candidatesFor(structure.id, service.id, config)).filter((c) => c.id === appointment.createdByProUserId);
    if (!assigned.length) return { kind: 'PROFESSIONAL_UNAVAILABLE' };
    const out = await team.teamSlots({ structure, service, mode, range, candidates: assigned, exceptId: appointment.id, accept: withinBookingWindow });
    return { kind: 'TEAM', assigned, rules: out.rules, slots: out.slots.map((slot) => ({ startAt: slot.startAt, endAt: slot.endAt })) };
  }
  const out = await computePublicSlots(structure, service, mode, range, { exceptId: appointment.id });
  return { kind: 'SINGLE', assigned: [], rules: out.rules, slots: out.slots };
}

/**
 * R42 — the structure's public booking profile, WITHOUT an account (discovery stays open): verified structure, its bookable services with their
 * confirmation mode, whether a professional can be chosen, the first day with a free slot in the next 14 days (no slot list, no names), and that an
 * account is required to ask for an appointment. GET /api/rdv/structures/:slug/profile
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function getPublicProfile(req, res) {
  const structureSlug = toTrimmedString(getPathSegments(req)[1]);
  const rateLimit = await enforcePublicRdvRateLimit(req, 'read', 'profile');
  if (!rateLimit.allowed) return res.status(rateLimit.status).json(rateLimit.error);
  const structure = structureSlug ? await loadStructureBySlug(structureSlug) : null;
  if (!structure || !structure.bookable) return res.status(404).json({ error: 'RDV indisponible' });
  const services = await db.query.ProRdvService.findMany({
    where: (s, { eq, and }) => and(eq(s.structureId, structure.id), eq(s.isActive, true)),
    columns: { id: true, name: true, durationMinutes: true, bufferBeforeMinutes: true, bufferAfterMinutes: true, modes: true },
    orderBy: (s, { asc }) => [asc(s.name)],
  });
  const video = publicVideoStatus();
  const config = await readBookingConfig(structure.id);
  const team = await import('../_services/rdv-team.js');
  const from = startOfUtcDay(new Date()); const to = endOfUtcDay(addDaysUtc(from, MAX_RANGE_DAYS - 1));
  let nextDay = null; let teamChoice = false;
  const items = [];
  // A-29: the same sensitivity gate as the signed-in routes (services, slots, booking). A service whose online booking is not open (verified sensitive
  // while the art. 9 gate is closed, or unreviewed where the review is enforced) is listed as CONTACT_STRUCTURE and no availability is computed or
  // disclosed for it — it never feeds nextAvailableDay nor the team-choice flag. It describes the SERVICE, never the person.
  const sensitivity = await readServiceSensitivityMap(structure.id);
  for (const service of services) {
    const modes = offeredModes(structure.bookingMode, service.modes, video);
    if (!modes.length) continue;
    const open = bookingDecision(sensitivity.get(service.id) || 'unknown').allowed;
    if (open) {
      const candidates = await team.candidatesFor(structure.id, service.id, config);
      if (candidates.some((c) => c.selectable)) teamChoice = true;
      const choice = config.team.enabled ? (candidates.length ? { kind: 'ANY', candidates } : null) : { kind: 'NONE' };
      if (choice) {
        const { slots } = await slotsForChoice(structure, service, modes[0], { from, to }, choice, { config });
        const first = slots[0] ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(slots[0].startAt)) : null;
        if (first && (!nextDay || first < nextDay)) nextDay = first;
      }
    }
    items.push({ id: service.id, name: service.name, durationMinutes: service.durationMinutes, modes, confirmation: confirmationModeFor(config, service.id),
      onlineBooking: open ? 'OPEN' : 'CONTACT_STRUCTURE' });
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    structure: { slug: structure.slug, name: structure.nom, location: structure.location },
    accountRequired: true,
    services: items,
    teamChoice,
    nextAvailableDay: nextDay,
    timezone: 'Europe/Paris',
  });
}

/**
 * R42 — the professional choice for one service, for the SIGNED-IN person: no preference, the publicly selectable professionals (opaque handles, display
 * name, role), and « the person of my previous appointment » only when this account really had one here. GET /api/rdv/structures/:slug/team?serviceId=
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function getTeamChoice(req, res) {
  const structureSlug = toTrimmedString(getPathSegments(req)[1]);
  const auth = await requireCitizenUser(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  const rateLimit = await enforcePublicRdvRateLimit(req, 'read', auth.user.id);
  if (!rateLimit.allowed) return res.status(rateLimit.status).json(rateLimit.error);
  const structure = structureSlug ? await loadStructureBySlug(structureSlug) : null;
  if (!structure || !structure.bookable) return res.status(404).json({ error: 'RDV indisponible' });
  const serviceId = toTrimmedString(req.query?.serviceId);
  const service = serviceId ? await db.query.ProRdvService.findFirst({
    where: (s, { eq, and }) => and(eq(s.id, serviceId), eq(s.structureId, structure.id), eq(s.isActive, true)), columns: { id: true },
  }) : null;
  if (!service) return res.status(404).json({ error: 'Service not found' });
  const config = await readBookingConfig(structure.id);
  const team = await import('../_services/rdv-team.js');
  const view = await team.teamChoiceView({ structureId: structure.id, serviceId: service.id, citizenUserId: auth.user.id, config });
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ...view, confirmation: confirmationModeFor(config, service.id) });
}

/**
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function getSlots(req, res) {
  const segments = getPathSegments(req);
  const structureSlug = toTrimmedString(segments[1]);

  if (!structureSlug) {
    return res.status(400).json({ error: 'structure slug is required' });
  }

  const auth = await requireCitizenUser(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  }

  const rateLimit = await enforcePublicRdvRateLimit(req, 'read', auth.user.id);
  if (!rateLimit.allowed) {
    return res.status(rateLimit.status).json(rateLimit.error);
  }

  const structure = await loadStructureBySlug(structureSlug);
  if (!structure || !structure.bookable) {
    return res.status(404).json({ error: 'RDV indisponible' });
  }

  const serviceId = toTrimmedString(req.query?.serviceId);
  const fromInput = normalizeDateInput(req.query?.from);
  const toInput = normalizeToDateInput(req.query?.to);

  if (!serviceId || !fromInput || !toInput) {
    return res.status(400).json({ error: 'serviceId, from and to are required' });
  }

  let range;
  try {
    range = validateDateRange(fromInput, toInput, MAX_RANGE_DAYS);
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid date range' });
  }

  const service = await db.query.ProRdvService.findFirst({
    where: (s, { eq, and }) => and(eq(s.id, serviceId), eq(s.structureId, structure.id), eq(s.isActive, true)),
    columns: {
      id: true,
      name: true,
      durationMinutes: true,
      bufferBeforeMinutes: true,
      bufferAfterMinutes: true,
      modes: true,
    },
  });

  if (!service) {
    return res.status(404).json({ error: 'Service not found' });
  }
  // R45 (ENG-LR-2): no slots for a service whose online booking is not open (same neutral refusal as the booking itself)
  const sensitivityGate = bookingDecision(await readServiceSensitivity(structure.id, service.id));
  if (!sensitivityGate.allowed) { const refused = sensitivityRefusal(sensitivityGate.code); return res.status(refused.status).json(refused.body); }
  // A-26: ?appointment=<id> = the slots THIS appointment of the signed-in person can be moved to (same source and rules as the move itself). Someone
  // else's appointment, or one of another structure / service, answers like an unknown one; an appointment that can no longer be moved answers the
  // move's own refusal.
  const moveId = toTrimmedString(req.query?.appointment);
  let moving = null;
  if (moveId) {
    moving = await loadAppointmentWithRelations(moveId);
    if (!moving || moving.citizenUserId !== auth.user.id || moving.structureId !== structure.id || moving.serviceId !== service.id) {
      return res.status(404).json({ error: 'Appointment not found' });
    }
    const late = rescheduleRefusal(moving);
    if (late) return res.status(late.status).json({ error: late.code, code: late.code, message: late.error });
  }
  // PKG-3: slots are computed for ONE modality (default in person; for a move, the appointment's own); a modality the service / structure / video
  // activation does not offer has no slots at all (a move may keep the appointment's current modality, as the move itself does)
  const currentMode = moving ? (moving.mode || 'IN_PERSON') : null;
  const mode = req.query?.mode ? normalizeMode(req.query.mode) : (currentMode || 'IN_PERSON');
  if (!mode || (mode !== currentMode && !offeredModes(structure.bookingMode, service.modes, publicVideoStatus()).includes(mode))) {
    return res.status(409).json({ error: 'MODE_UNAVAILABLE', code: 'MODE_UNAVAILABLE', message: 'Cette modalité n’est pas proposée pour ce service.' });
  }

  // R42: with team choice, the slots of the chosen professional(s) (?professional= ANY | a public handle | PREVIOUS); the answer never says who is free
  const config = await readBookingConfig(structure.id);
  const team = await import('../_services/rdv-team.js');
  let rules; let slots; let moveConsentRequired = false; let alternatives = null;
  if (moving) {
    const source = await slotsForMove({ structure, service, mode, range, appointment: moving, config });
    if (source.kind === 'PROFESSIONAL_UNAVAILABLE') return res.status(409).json(team.PROFESSIONAL_UNAVAILABLE);
    const currentStart = new Date(moving.startAt).toISOString();
    rules = source.rules; slots = source.slots.filter((slot) => slot.startAt !== currentStart);   // the current slot is not a move (SAME_SLOT)
    // A-30: whether the move will ask for the separate art. 9 agreement (a sensitive service with the gate open, and no active consent for THIS
    // appointment) — the same rule as the move, so the panel shows the box exactly when the server expects it
    if (sensitivityGate.requiresConsent) {
      const consent = await import('../_services/sensitive-booking-consent.js');
      moveConsentRequired = !(await consent.hasActiveSensitiveConsent(auth.user.id, moving.id));
    }
  } else {
    const choice = await team.resolveChoice({ choice: req.query?.professional, structureId: structure.id, serviceId: service.id, citizenUserId: auth.user.id, config, mode });
    if (choice.kind === 'UNAVAILABLE') {
      // R11 (V2): no eligible professional for this service at all — truthful alternatives instead of a bare refusal (never a fabricated slot)
      const { alternativesFor } = await import('../_services/rdv-waitlist.js');
      const alternatives = await alternativesFor({ structure, service, mode, config, citizenUserId: auth.user.id, noEligible: true });
      return res.status(409).json(alternatives ? { ...team.PROFESSIONAL_UNAVAILABLE, alternatives } : team.PROFESSIONAL_UNAVAILABLE);
    }
    ({ rules, slots } = await slotsForChoice(structure, service, mode, range, choice, { config }));
    if (!slots.length) {
      const { alternativesFor } = await import('../_services/rdv-waitlist.js');
      alternatives = await alternativesFor({ structure, service, mode, config, citizenUserId: auth.user.id, noEligible: false, after: range.to, choice });
    }
  }

  return res.status(200).json({
    timezone: rules[0]?.timezone || 'Europe/Paris',
    mode,
    confirmation: confirmationModeFor(config, service.id),
    service: {
      id: service.id,
      name: service.name,
      durationMinutes: service.durationMinutes,
      bufferBeforeMinutes: service.bufferBeforeMinutes,
      bufferAfterMinutes: service.bufferAfterMinutes,
    },
    from: range.from.toISOString(),
    to: range.to.toISOString(),
    total: slots.length,
    slots,
    days: groupSlotsByDay(slots),
    ...(moving ? { move: { appointmentId: moving.id, sensitiveConsentRequired: moveConsentRequired } } : {}),
    ...(alternatives ? { alternatives } : {}),
  });
}

/**
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function createAppointment(req, res) {
  // R42 (DEC-R42-01): every appointment request / hold / booking needs a signed-in, verified citizen account — no public account-free booking
  const auth = await requireCitizenUser(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  }

  const rateLimit = await enforcePublicRdvRateLimit(req, 'write', auth.user.id);
  if (!rateLimit.allowed) {
    return res.status(rateLimit.status).json(rateLimit.error);
  }

  // R42-A07: no appointment for a non-adult account — isAdultAccount() of api/_utils/age-policy.js (the registration stream's single entry point)
  const ageRefused = await bookingAgeRefusal(auth.user.id);
  if (ageRefused) return res.status(ageRefused.status).json(ageRefused.body);

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const structureSlug = toTrimmedString(body.structureSlug);
  const serviceId = toTrimmedString(body.serviceId);
  const startAtRaw = toTrimmedString(body.startAt);
  const idempotencyKey = toTrimmedString(body.idempotencyKey);

  if (!structureSlug || !serviceId || !startAtRaw || !idempotencyKey) {
    return res.status(400).json({ error: 'structureSlug, serviceId, startAt and idempotencyKey are required' });
  }
  // R42-A06: the optional short message — plain text, bounded; sealed like the other notes of an appointment; never logged, never in a notice
  const message = validateBookingMessage(body.message);
  if (!message.ok) {
    const refused = bookingMessageRefusal(message.code);
    return res.status(refused.status).json(refused.body);
  }
  // R43 (E6): a non-empty message travels only with the person's explicit, never pre-ticked consent (art. 9(2)(a) proposal) — refused, never dropped
  if (message.value && !messageConsentGiven(body.messageConsent)) return res.status(MESSAGE_CONSENT_REFUSAL.status).json(MESSAGE_CONSENT_REFUSAL.body);

  const existingByKey = await loadAppointmentWithRelations(null, {
    citizenUserId: auth.user.id,
    idempotencyKey,
  });

  if (existingByKey) {
    const confirmed = createConfirmedAppointmentPayload(existingByKey, {
      citizenUserId: auth.user.id,
    });
    return res.status(200).json(confirmed.payload);
  }

  const startAt = new Date(startAtRaw);
  if (Number.isNaN(startAt.getTime())) {
    return res.status(400).json({ error: 'Invalid startAt' });
  }

  const now = new Date();
  const minStartAt = new Date(now.getTime() + MIN_BOOKING_DELAY_MINUTES * 60_000);
  const maxStartAt = addDaysUtc(now, MAX_BOOKING_AHEAD_DAYS);
  if (startAt < minStartAt || startAt > maxStartAt) {
    return res.status(400).json({ error: 'startAt out of allowed range' });
  }

  const structure = await loadStructureBySlug(structureSlug);
  if (!structure || !structure.bookable) {
    return res.status(404).json({ error: 'RDV indisponible' });
  }

  const service = await db.query.ProRdvService.findFirst({
    where: (s, { eq, and }) => and(eq(s.id, serviceId), eq(s.structureId, structure.id), eq(s.isActive, true)),
    columns: {
      id: true,
      name: true,
      durationMinutes: true,
      bufferBeforeMinutes: true,
      bufferAfterMinutes: true,
      modes: true,
    },
  });

  if (!service) {
    return res.status(404).json({ error: 'Service not found' });
  }

  // R45 (ENG-LR-2, GDPR art. 9 — D2 P5s [PROPOSITION]): a verified sensitive service is never booked online while the art. 9 gate is closed (every
  // environment); an unreviewed one is refused where the review is enforced (Production, Preview, restricted beta); with the gate open, a sensitive service
  // needs the separate, never pre-ticked explicit consent (only the boolean true). Nothing about it is logged or audited; the refusal is neutral.
  const sensitivityGate = bookingDecision(await readServiceSensitivity(structure.id, service.id));
  if (!sensitivityGate.allowed) { const refused = sensitivityRefusal(sensitivityGate.code); return res.status(refused.status).json(refused.body); }
  if (sensitivityGate.requiresConsent && body.sensitiveConsent !== true) {
    return res.status(400).json({ error: SENSITIVITY_CODES.CONSENT_REQUIRED, code: SENSITIVITY_CODES.CONSENT_REQUIRED,
      message: 'Pour demander ce rendez-vous en ligne, cochez la case d’accord. Sans cet accord, vous pouvez contacter directement la structure.' });
  }

  // PKG-3: the modality is part of the booking (absent = in person, the historical behaviour). It must be offered now; video needs the person's explicit agreement.
  const mode = body.mode === undefined ? 'IN_PERSON' : normalizeMode(body.mode);
  if (!mode || !offeredModes(structure.bookingMode, service.modes, publicVideoStatus()).includes(mode)) {
    return res.status(409).json({ error: 'MODE_UNAVAILABLE', code: 'MODE_UNAVAILABLE', message: 'Cette modalité n’est pas proposée pour ce service.' });
  }
  if (mode === 'VIDEO' && body.videoConsent !== true) {
    return res.status(400).json({ error: 'VIDEO_CONSENT_REQUIRED', code: 'VIDEO_CONSENT_REQUIRED', message: 'Pour un rendez-vous en visio, confirmez votre accord (caméra et micro, sans enregistrement).' });
  }

  // R42-A03 / A04: the structure's confirmation mode for this service (Mode A direct, Mode B approval) and the professional choice
  const config = await readBookingConfig(structure.id);
  const confirmation = confirmationModeFor(config, service.id);
  const team = await import('../_services/rdv-team.js');
  const choice = await team.resolveChoice({ choice: body.professional, structureId: structure.id, serviceId: service.id, citizenUserId: auth.user.id, config, mode });
  if (choice.kind === 'UNAVAILABLE') return res.status(409).json(team.PROFESSIONAL_UNAVAILABLE);
  // R11 phase D: the V2 engine (opt-in, 0066 present) — explainable, capacity-relative allocation with resources, in one transaction
  const { allocationV2Active } = await import('../_services/rdv-allocation.js');
  const v2 = choice.kind !== 'NONE' && await allocationV2Active(config, db);

  const endAt = new Date(startAt.getTime() + service.durationMinutes * 60_000);
  const dayStart = startOfUtcDay(startAt);
  const dayEnd = endOfUtcDay(startAt);
  const values = {
    structureId: structure.id,
    serviceId: service.id,
    startAt,
    endAt,
    // Mode B: a REQUEST (it holds the slot while the structure decides; shown as « en attente », never as confirmed)
    status: confirmation === 'APPROVAL' ? 'requested' : 'confirmed',
    beneficiaryName: 'Particulier',
    beneficiaryPhone: null,
    notes: message.value ? encrypt(message.value) : null,
    citizenUserId: auth.user.id,
    citizenEmailSnapshot: auth.user.email,
    idempotencyKey,
    visioEnabled: false,
    mode,
    visioCitizenConsentAt: mode === 'VIDEO' ? new Date() : null,
  };
  const replay = () => loadAppointmentWithRelations(null, { citizenUserId: auth.user.id, idempotencyKey });
  // 02/12/2026 (PR #1 CI, rdv-cross-process test 3): the idempotency pre-check runs BEFORE the slot is re-read; when this citizen's first click commits in
  // between, the slot reads busy for the retry. Before answering « no longer available », look up this citizen's own booking under the same key (replay).
  const slotGone = async () => {
    const existing = await replay();
    if (existing) return res.status(200).json(createConfirmedAppointmentPayload(existing, { citizenUserId: auth.user.id }).payload);
    return res.status(409).json({ error: 'Slot no longer available' });
  };

  let outcome;
  if (choice.kind === 'NONE') {
    const rules = rulesFor(await db.query.ProAvailabilityRule.findMany({
      where: (r, { eq, and }) => and(eq(r.structureId, structure.id), eq(r.isActive, true)),
      orderBy: (r, { asc }) => [asc(r.weekday), asc(r.startTime)],
    }), mode);

    const appointmentsForDay = await findOverlappingAppointments(db, {
      structureId: structure.id,
      statuses: ACTIVE_APPOINTMENT_STATUSES,
      startBefore: dayEnd,
      endAfter: dayStart,
    });

    const timeOffs = await findOverlappingTimeOffs(db, {
      structureId: structure.id,
      startBefore: dayEnd,
      endAfter: dayStart,
    });

    const busyWindows = [
      ...toBusyWindows(appointmentsForDay),
      ...timeOffs.map((timeOff) => ({ start: timeOff.startAt, end: timeOff.endAt })),
    ];

    const availableSlots = generateSlots({
      rules,
      from: dayStart,
      to: dayEnd,
      durationMinutes: service.durationMinutes,
      bufferBeforeMinutes: service.bufferBeforeMinutes,
      bufferAfterMinutes: service.bufferAfterMinutes,
      busyWindows,
      maxSlots: 600,
    });

    const slotExists = availableSlots.some((slot) => slot.startAt === startAt.toISOString() && slot.endAt === endAt.toISOString());
    if (!slotExists) return slotGone();

    // R38: the locked part (advisory lock, replay, overlap + closure re-checks, insert) is the shared bookSlot() below
    try {
      // DTA S8: the idempotency pre-check above runs BEFORE the lock; bookSlot re-checks it under the lock (same key => replay)
      outcome = await bookSlot({ structure, service, startAt, endAt, replay, values });
    } catch (error) {
      logger.error({ err: { name: error?.name, code: error?.cause?.code || error?.code } }, '[rdv] booking transaction failed');
      return res.status(500).json({ error: 'Internal Server Error' });
    }
  } else {
    // R42 team choice: the slot must be free for at least one of the chosen professionals (their agenda, absences and, when connected, their calendar)
    const { slots } = await team.teamSlots({ structure, service, mode, range: { from: dayStart, to: dayEnd }, candidates: choice.candidates, config });
    const slot = slots.find((s) => s.startAt === startAt.toISOString() && s.endAt === endAt.toISOString());
    const free = slot ? await team.calendarFree(choice.candidates.filter((c) => slot.pros.includes(c.id)), service, startAt, endAt) : [];
    if (!free.length) return slotGone();
    try {
      outcome = v2
        ? await bookTeamSlotV2({ structure, service, mode, startAt, endAt, replay, values, candidates: free, choiceKind: choice.kind === 'ANY' ? 'ANY' : String(body.professional) === team.PREVIOUS ? 'PREVIOUS' : 'ONE',
          citizenUserId: auth.user.id, calendarExcluded: choice.candidates.filter((c) => slot && slot.pros.includes(c.id) && !free.some((f) => f.id === c.id)).map((c) => c.id) })
        : await bookTeamSlot({ structure, service, startAt, endAt, replay, values, candidates: free, leastBookedFirst: choice.kind === 'ANY' });
    } catch (error) {
      logger.error({ err: { name: error?.name, code: error?.cause?.code || error?.code } }, '[rdv] team booking transaction failed');
      return res.status(500).json({ error: 'Internal Server Error' });
    }
  }

  // R12: the answer is sent AFTER the transaction committed; a replay answers 200 and sends no second confirmation e-mail
  if (outcome.kind === 'replay') {
    return res.status(200).json(createConfirmedAppointmentPayload(outcome.appointment, { citizenUserId: auth.user.id }).payload);
  }
  if (outcome.kind === 'duplicate') return slotGone();
  if (outcome.kind === 'conflict') return slotGone();
  if (outcome.kind !== 'created') return res.status(500).json({ error: 'Internal Server Error' });

  // R45 (ENG-LR-2): the art. 9 consent of a sensitive-service booking, one ConsentLog row; without its proof the booking is not kept (fail closed, before any notice)
  if (sensitivityGate.requiresConsent) {
    const { recordSensitiveConsent } = await import('../_services/sensitive-booking-consent.js');
    try { await recordSensitiveConsent(auth.user.id, outcome.appointment.id, true); }
    catch (error) {
      logger.warn({ err: { name: error?.name, code: error?.cause?.code || error?.code } }, '[rdv] booking consent not recorded: booking withdrawn');
      await db.delete(schema.ProAppointment).where(and(eq(schema.ProAppointment.id, outcome.appointment.id), eq(schema.ProAppointment.citizenUserId, auth.user.id)));
      return res.status(500).json({ error: 'Internal Server Error' });
    }
  }
  // R43 (E6): the consent to transmit the message, one ConsentLog row for this appointment; if it cannot be recorded the message is erased (fail closed)
  if (message.value) {
    const { recordMessageConsent } = await import('../_services/rdv-message-consent.js');
    try { await recordMessageConsent(auth.user.id, outcome.appointment.id, true); }
    catch (error) {
      logger.warn({ err: { name: error?.name, code: error?.cause?.code || error?.code } }, '[rdv] message consent not recorded: message erased');
      await db.update(schema.ProAppointment).set({ notes: null }).where(eq(schema.ProAppointment.id, outcome.appointment.id));
      outcome.appointment.notes = null;
    }
  }
  // The new row is not committed yet when it is inserted, so the relations are composed from the rows already loaded in this request.
  const appointmentForResponse = withLoadedRelations(outcome.appointment, structure, service);
  const confirmed = createConfirmedAppointmentPayload(appointmentForResponse, {
    citizenUserId: auth.user.id,
    structureSlug: structure.slug,
  });
  const when = formatParis(startAt);
  if (confirmation === 'APPROVAL') {
    // Mode B: the person is told it is a REQUEST (no calendar file); the structure is asked to decide. No message content in any notice.
    const noticed = await noticeCitizen(appointmentForResponse, 'REQUEST_RECEIVED', {
      subject: 'Votre demande de rendez-vous - Accès Direct Aide',
      text: `Votre demande de rendez-vous du ${when} (Europe/Paris) avec ${structure.nom} (${service.name}) est envoyée.\n\nElle n’est pas encore confirmée : la structure doit l’accepter. Vous serez informé(e) de sa réponse.\n\nSuivre ma demande : ${buildAppUrl('/compte/rendez-vous')}`,
    });
    await noticeStructure(appointmentForResponse, 'REQUEST_RECEIVED', { title: 'Nouvelle demande de rendez-vous à valider', text: `Une demande de rendez-vous pour le ${when} attend votre réponse (accepter ou refuser) dans l’agenda.` });
    return res.status(201).json({ ...confirmed.payload, notification: { email: mailOutcome(noticed) } });
  }
  // The confirmation e-mail is sent AFTER the transaction commits: a slow/hung provider must not hold the
  // per-structure/day advisory lock and a DB connection, and no mail may announce a rolled-back booking.
  // R42: the answer says what really happened to the e-mail (never « an e-mail was sent » by assumption)
  let mailed = null;
  try {
    mailed = await sendAppointmentConfirmationEmail({
      appointment: appointmentForResponse,
      structureName: structure.nom,
      structureSlug: structure.slug,
      serviceName: service.name,
      toEmail: auth.user.email,
      confirmationToken: confirmed.confirmation.token,
    });
  } catch {
    // Email is best-effort: booking must stay successful even if provider is unavailable (reported as NOT_SENT).
  }
  // R43-E: the confirmation e-mail's outcome in the ledger too (kind BOOKED_BY_CITIZEN: recorded from migration 0045, skipped and counted before it)
  await recordNotice(appointmentForResponse.id, 'BOOKED_BY_CITIZEN', 'citizen', 'email', mailed ? mailLedgerStatus(mailed) : 'FAILED');
  await noticeStructure(appointmentForResponse, 'BOOKED_BY_CITIZEN', { title: 'Nouveau rendez-vous', text: `Un rendez-vous a été pris en ligne pour le ${when}.` });
  return res.status(201).json({ ...confirmed.payload, notification: { email: mailOutcome(mailed) } });
}

/**
 * R42 — the team variant of bookSlot(): same in-process FIFO lock and PostgreSQL advisory lock of the structure / Paris day, same transaction shape (replay
 * under the lock, then the checks, then the insert). The checks are per professional: the first free candidate (least booked that day for a no-preference
 * request) is assigned (ProAppointment.createdByProUserId); a closure of the structure blocks everyone. Returns the bookSlot() outcomes.
 * @param {{ structure: any, service: any, startAt: Date, endAt: Date, replay: () => Promise<any>, values: Record<string, any>, candidates: Array<{ id: string }>, leastBookedFirst: boolean }} input
 */
export async function bookTeamSlot({ structure, service, startAt, endAt, replay, values, candidates, leastBookedFirst }) {
  const bookingLockKey = bookingLockKeyOf(structure.id, startAt);
  const T = appointmentTable(await requestGuestSchema(db));
  const { pickFreeUnderLock } = await import('../_services/rdv-team.js');
  return withBookingCollisionLock(bookingLockKey, async () => db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${bookingLockKey}, 0))`);
    try {
      const replayUnderLock = await replay(tx);
      if (replayUnderLock) return { kind: 'replay', appointment: replayUnderLock };
      const proId = await pickFreeUnderLock(tx, { structureId: structure.id, service, startAt, endAt, candidates, leastBookedFirst });
      if (!proId) return { kind: 'conflict' };
      const [createdAppointment] = await tx.insert(T).values({ ...values, createdByProUserId: proId }).returning();
      return { kind: 'created', appointment: createdAppointment };
    } catch (error) {
      const pgCode = error?.cause?.code || error?.code;
      if (pgCode === '23505') return { kind: 'duplicate' };
      logger.error({ err: { name: error?.name, code: pgCode } }, '[rdv] team booking failed under the lock');
      return { kind: 'error' };
    }
  }));
}

/**
 * R11 (V2): under the move's locks — are the resources reserved for this appointment (AppointmentResource, 0066) still free over the new [startAt, endAt)?
 * true when the database has no 0066 or the appointment reserved nothing.
 * @param {any} tx @param {string} structureId @param {string} appointmentId @param {Date} startAt @param {Date} endAt
 */
export async function movedResourcesFree(tx, structureId, appointmentId, startAt, endAt) {
  const { caseworkSchemaInstalled } = await import('../_utils/schema-features.js');
  if (!(await caseworkSchemaInstalled(db))) return true;
  const mine = (await tx.execute(sql`SELECT ar."resourceId" AS id, ar."unitsReserved" AS units, r.kind FROM "AppointmentResource" ar JOIN "StructureResource" r ON r.id = ar."resourceId"
    WHERE ar."appointmentId" = ${appointmentId} AND ar."structureId" = ${structureId}`)).rows;
  if (!mine.length) return true;
  const { reserveUnderLock } = await import('../_services/rdv-allocation.js');
  for (const r of mine) {
    const ok = await reserveUnderLock(tx, { structureId, startAt, endAt, needs: [{ kind: String(r.kind), units: Number(r.units) }], exceptAppointmentId: appointmentId, only: [String(r.id)] });
    if (!ok) return false;
  }
  return true;
}

/** R11: a refusal raised inside the V2 booking transaction to roll it back (nothing written) and answer `outcome` */
class BookingRollback extends Error { constructor(outcome) { super('BOOKING_ROLLBACK'); this.outcome = outcome; } }

/**
 * R11 phase D — the V2 team booking (structure opted into allocation v2, database with 0066): the SAME in-process FIFO lock and PostgreSQL advisory
 * lock of the structure / Paris day and the same transaction shape as bookTeamSlot(), plus, in ONE transaction:
 *   replay under the lock → explainable choice (api/_services/rdv-team.js pickUnderLockV2) → the chosen member's row locked (SELECT … FOR UPDATE) →
 *   the service's shared resources reserved (rows locked, capacity re-checked) → insert → DB re-check that no other active appointment of that member
 *   (or an unassigned one) overlaps (a violation rolls everything back) → AppointmentResource rows → AppointmentAllocation row → the caller's
 *   afterInsert(tx, row) (e.g. the waiting-list offer). Either all of it is written or nothing. Returns the bookSlot() outcomes + `decision`.
 * @param {{ structure: any, service: any, mode: string, startAt: Date, endAt: Date, replay: (tx: any) => Promise<any>, values: Record<string, any>, candidates: Array<{ id: string }>,
 *   choiceKind: 'ANY' | 'ONE' | 'PREVIOUS', citizenUserId: string | null, calendarExcluded?: string[], afterInsert?: (tx: any, row: any) => Promise<any>, decidedByProUserId?: string | null }} input
 */
export async function bookTeamSlotV2({ structure, service, mode, startAt, endAt, replay, values, candidates, choiceKind, citizenUserId, calendarExcluded = [], afterInsert = null, decidedByProUserId = null }) {
  const bookingLockKey = bookingLockKeyOf(structure.id, startAt);
  const T = appointmentTable(await requestGuestSchema(db));
  const team = await import('../_services/rdv-team.js');
  const alloc = await import('../_services/rdv-allocation.js');
  try {
    return await withBookingCollisionLock(bookingLockKey, async () => db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${bookingLockKey}, 0))`);
      const replayUnderLock = await replay(tx);
      if (replayUnderLock) return { kind: 'replay', appointment: replayUnderLock };
      const decision = await team.pickUnderLockV2(tx, { structureId: structure.id, service, mode, startAt, endAt, candidates, choiceKind, citizenUserId, calendarExcluded });
      if (!decision.chosenId) return { kind: 'conflict', decision };
      await tx.execute(sql`SELECT id FROM "ProUser" WHERE id = ${decision.chosenId} AND "structureId" = ${structure.id} FOR UPDATE`);
      const needs = decision.config.services[service.id]?.resources || [];
      const reserved = await alloc.reserveUnderLock(tx, { structureId: structure.id, startAt, endAt, needs });
      if (!reserved) return { kind: 'conflict', code: 'RESOURCE_UNAVAILABLE', decision };
      const [createdAppointment] = await tx.insert(T).values({ ...values, createdByProUserId: decision.chosenId }).returning();
      await alloc.assertNoOverlapUnderLock(tx, { appointmentId: createdAppointment.id, structureId: structure.id, proUserId: decision.chosenId, startAt, endAt });
      await alloc.insertReservations(tx, structure.id, createdAppointment.id, reserved);
      await alloc.recordAllocation(tx, { structureId: structure.id, appointmentId: createdAppointment.id, mode: decision.mode, considered: decision.considered,
        eligibleCount: decision.eligibleCount, chosenProUserId: decision.chosenId, reasonCodes: decision.reasonCodes, continuity: decision.continuity,
        capacityBasis: decision.capacityBasis, decidedByProUserId });
      if (typeof afterInsert === 'function') {
        const refused = await afterInsert(tx, createdAppointment);
        if (refused) throw new BookingRollback(refused);
      }
      return { kind: 'created', appointment: createdAppointment, decision };
    }));
  } catch (error) {
    if (error instanceof BookingRollback) return error.outcome;
    if (error?.code === 'OVERLAP_UNDER_LOCK' || error?.cause?.code === 'OVERLAP_UNDER_LOCK') return { kind: 'conflict', code: 'OVERLAP_UNDER_LOCK' };
    const pgCode = error?.cause?.code || error?.code;
    if (pgCode === '23505') return { kind: 'duplicate' };
    logger.error({ err: { name: error?.name, code: pgCode } }, '[rdv] V2 team booking failed under the lock');
    return { kind: 'error' };
  }
}

/** the appointment row with the structure / service relations loaded in this request (a row inserted in a transaction is not visible to the pool yet) */
export function withLoadedRelations(row, structure, service) {
  return {
    ...row,
    structure: { id: structure.id, slug: structure.slug, nom: structure.nom, adresse: structure.adresse, code_postal: structure.code_postal, ville: structure.ville, accessibilite_pmr: structure.accessibilite_pmr, verification_status: structure.verification_status, data_origin: structure.data_origin },
    service: { id: service.id, name: service.name, durationMinutes: service.durationMinutes },
  };
}

/** the booking lock key of a slot: the structure and the Paris day of the slot (R12; R14: the same key for the professional booking and the reschedule) */
export function bookingLockKeyOf(structureId, startAt) {
  return `${structureId}:${new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(startAt)}`;
}

/**
 * R38 — the booking core shared by the citizen booking (POST rdv/appointments) and the account-free hold (POST rdv/guest/hold): under the in-process FIFO lock
 * AND the PostgreSQL advisory lock of the structure/Paris day, in one transaction: replay check (same identity + same key) -> overlap re-check with buffers
 * (the shared « still active » rule: an expired guest hold no longer blocks) -> closure re-check -> insert. Nothing is answered or e-mailed from inside;
 * the caller replies after COMMIT. Returns { kind: 'created', appointment } | { kind: 'replay', appointment } | { kind: 'conflict' } | { kind: 'duplicate' }
 * (unique violation: the caller looks the row up) | { kind: 'error' }. A failed transaction throws.
 * R39: an optional `guard(tx)` runs last, under the same locks, just before the insert (after the slot checks, so a refused slot answers exactly as for
 * anyone else); a non-null result is returned as is and nothing is inserted (the account-free « one active booking per structure and address » rule).
 * @param {{ structure: any, service: any, startAt: Date, endAt: Date, replay: (tx: any) => Promise<any>, values: Record<string, any>, guard?: (tx: any) => Promise<any> }} input
 */
export async function bookSlot({ structure, service, startAt, endAt, replay, values, guard }) {
  const bookingLockKey = bookingLockKeyOf(structure.id, startAt);   // R12: the Paris day of the slot (was the UTC day)
  const features = await requestGuestSchema(db);   // R41-B
  const T = appointmentTable(features);
  return withBookingCollisionLock(bookingLockKey, async () => db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${bookingLockKey}, 0))`);
    try {
      const replayUnderLock = await replay(tx);
      if (replayUnderLock) return { kind: 'replay', appointment: replayUnderLock };

      // 1. Check overlapping appointments
      const overlaps = await tx
        .select()
        .from(T)
        .where(
          and(
            eq(schema.ProAppointment.structureId, structure.id),
            activeAppointmentWhere(schema.ProAppointment, new Date(), features),
            lt(schema.ProAppointment.startAt, endAt),
            gt(schema.ProAppointment.endAt, startAt),
          ),
        );

      // Load service buffers for overlap check
      const overlapsWithService = await Promise.all(
        overlaps.map(async (appt) => {
          const svc = appt.serviceId
            ? await tx
                .select({
                  bufferBeforeMinutes: schema.ProRdvService.bufferBeforeMinutes,
                  bufferAfterMinutes: schema.ProRdvService.bufferAfterMinutes,
                })
                .from(schema.ProRdvService)
                .where(eq(schema.ProRdvService.id, appt.serviceId))
                .then((rows) => rows[0] || null)
            : null;
          return { ...appt, service: svc };
        }),
      );

      const overlapBusyWindows = toBusyWindows(overlapsWithService);
      const candidateBusyStart = new Date(startAt.getTime() - service.bufferBeforeMinutes * 60_000);
      const candidateBusyEnd = new Date(endAt.getTime() + service.bufferAfterMinutes * 60_000);
      if (overlapBusyWindows.some((window) => candidateBusyStart < window.end && window.start < candidateBusyEnd)) {
        return { kind: 'conflict' };
      }

      // 2. Check time-offs
      const [timeOffCount] = await tx
        .select({ value: count() })
        .from(schema.ProTimeOff)
        .where(
          and(
            eq(schema.ProTimeOff.structureId, structure.id),
            isNull(schema.ProTimeOff.proUserId),   // R24: closures of the structure only
            lt(schema.ProTimeOff.startAt, endAt),
            gt(schema.ProTimeOff.endAt, startAt),
          ),
        );
      if (Number(timeOffCount.value) > 0) return { kind: 'conflict' };

      // R39: the caller's last check under the locks (nothing is inserted when it refuses)
      if (typeof guard === 'function') {
        const refused = await guard(tx);
        if (refused) return refused;
      }

      // 3. Insert (the unique indexes on the identity + idempotency key catch races)
      const [createdAppointment] = await tx.insert(T).values(values).returning();
      return { kind: 'created', appointment: createdAppointment };
    } catch (error) {
      // Drizzle wraps pg errors in error.cause
      const pgCode = error?.cause?.code || error?.code;
      if (pgCode === '23505') return { kind: 'duplicate' };
      logger.error({ err: { name: error?.name, code: pgCode } }, '[rdv] booking failed under the lock');
      return { kind: 'error' };
    }
  }));
}

/**
 * Token-only confirmation lookup.
 * Invalid, expired, mismatched and malformed tokens all fail closed with the
 * same not-found response so the endpoint does not disclose appointment state.
 *
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function getAppointmentConfirmation(req, res) {
  const segments = getPathSegments(req);
  const appointmentId = toTrimmedString(segments[1]);
  const token = toTrimmedString(req.body?.token);

  if (!appointmentId || !token) {
    return res.status(404).json({ error: 'Appointment not found' });
  }

  const rateLimit = await enforcePublicRdvRateLimit(
    req,
    'read',
    `confirmation:${digestIdentifier(token).slice(0, 24)}`,
  );
  if (!rateLimit.allowed) {
    return res.status(rateLimit.status).json(rateLimit.error);
  }

  const appointment = await loadAppointmentWithRelations(appointmentId);
  if (!appointment) {
    return res.status(404).json({ error: 'Appointment not found' });
  }

  const verified = verifyAppointmentConfirmationToken(token, {
    appointmentId: appointment.id,
    citizenUserId: appointment.citizenUserId,
  });
  if (!verified.ok) {
    return res.status(404).json({ error: 'Appointment not found' });
  }

  return res.status(200).json(
    serializeAppointment(appointment, {
      structureSlug: appointment?.structure?.slug || '',
      confirmationToken: token,
      confirmationExpiresAt: verified.expiresAt,
      includeCalendar: true,
    }),
  );
}

/**
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function getAppointment(req, res) {
  const segments = getPathSegments(req);
  const appointmentId = toTrimmedString(segments[1]);
  if (!appointmentId) {
    return res.status(400).json({ error: 'Appointment id is required' });
  }

  const auth = await requireCitizenUser(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  }

  const rateLimit = await enforcePublicRdvRateLimit(req, 'read', auth.user.id);
  if (!rateLimit.allowed) {
    return res.status(rateLimit.status).json(rateLimit.error);
  }

  // R43 (E4): this person's unanswered requests whose start passed are written `expired` first (the state already said EXPIRED)
  await (await import('../_services/rdv-requests.js')).expireStaleRequests({ citizenUserId: auth.user.id });
  const appointment = await loadAppointmentWithRelations(appointmentId);

  // R12: someone else's appointment answers exactly like an unknown one (no existence oracle)
  if (!appointment || appointment.citizenUserId !== auth.user.id) {
    return res.status(404).json({ error: 'Appointment not found' });
  }

  return res.status(200).json(serializeAppointment(appointment));
}

/**
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function cancelAppointment(req, res) {
  const segments = getPathSegments(req);
  const appointmentId = toTrimmedString(segments[1]);
  if (!appointmentId) {
    return res.status(400).json({ error: 'Appointment id is required' });
  }

  // R12 (B04): the link of the confirmation e-mail (capability token, in the page fragment, sent in the POST body only) cancels too — before, only a signed-in
  // account could, so « annuler depuis le lien du message » did not exist. The token is bound to this appointment and its owner, and expires.
  const token = toTrimmedString(req.body?.token);
  let appointment;
  if (token) {
    const rateLimit = await enforcePublicRdvRateLimit(req, 'write', `cancel-token:${digestIdentifier(token).slice(0, 24)}`);
    if (!rateLimit.allowed) return res.status(rateLimit.status).json(rateLimit.error);
    appointment = await loadAppointmentWithRelations(appointmentId);
    const verified = appointment ? verifyAppointmentConfirmationToken(token, { appointmentId: appointment.id, citizenUserId: appointment.citizenUserId }) : { ok: false };
    if (!appointment || !verified.ok) return res.status(404).json({ error: 'Appointment not found' });
  } else {
    const auth = await requireCitizenUser(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
    }

    const rateLimit = await enforcePublicRdvRateLimit(req, 'write', auth.user.id);
    if (!rateLimit.allowed) {
      return res.status(rateLimit.status).json(rateLimit.error);
    }

    appointment = await loadAppointmentWithRelations(appointmentId);

    // R12: someone else's appointment answers exactly like an unknown one (no existence oracle)
    if (!appointment || appointment.citizenUserId !== auth.user.id) {
      return res.status(404).json({ error: 'Appointment not found' });
    }
  }

  if (String(appointment.status || '').toLowerCase() === 'cancelled') {
    return res.status(200).json(serializeAppointment(appointment));
  }
  // R42: only an active appointment (a pending request included) can be cancelled — a refused, expired, attended or missed one keeps its true state
  if (!RESCHEDULABLE_STATUSES.includes(String(appointment.status || '').toLowerCase()) && String(appointment.status || '').toLowerCase() !== 'locked') {
    return res.status(409).json({ error: 'APPOINTMENT_NOT_ACTIVE', code: 'APPOINTMENT_NOT_ACTIVE', message: 'Ce rendez-vous n’est plus actif.' });
  }

  const cancelled = await db.update(schema.ProAppointment).set({
    status: 'cancelled',
    cancelledAt: new Date(),
    cancelledBy: 'USER',
  }).where(and(eq(schema.ProAppointment.id, appointment.id), inArray(schema.ProAppointment.status, [...RESCHEDULABLE_STATUSES, 'locked']))).returning({ id: schema.ProAppointment.id });

  // Reload with relations after update
  const updated = await loadAppointmentWithRelations(appointment.id);
  let notification = null;
  // PKG-3 / B04: the structure is told, and the person gets a confirmation with a calendar CANCEL (once: only the request that really cancelled it)
  if (cancelled.length && updated) {
    const when = formatParis(updated.startAt);
    const structureName = updated.structure?.nom || 'la structure';
    await noticeStructure(updated, 'CANCELLED_BY_CITIZEN', { title: 'Rendez-vous annulé par la personne', text: `Le rendez-vous du ${when} a été annulé par la personne. Le créneau est de nouveau libre.` });
    notification = { email: mailOutcome(await noticeCitizen(updated, 'CANCELLED_BY_CITIZEN', {
      subject: 'Annulation de votre rendez-vous - Accès Direct Aide',
      text: `Votre rendez-vous du ${when} (Europe/Paris) avec ${structureName} est annulé.\n\nPour reprendre rendez-vous : ${buildAppUrl('/compte/rendez-vous')}`,
      calendar: { appointmentId: updated.id, startAt: updated.startAt, endAt: updated.endAt, structureName, serviceName: updated.service?.name || 'Rendez-vous', sequence: Number(updated.rescheduleCount || 0) + 1, cancelled: true },
    })) };
  }

  return res.status(200).json({ ...serializeAppointment(updated || appointment), ...(notification ? { notification } : {}) });
}

/**
 * PKG-3 — my appointments (newest first, at most 50), each with what the D-2 policy still allows. GET /api/rdv/appointments
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function listMyAppointments(req, res) {
  const auth = await requireCitizenUser(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  }
  const rateLimit = await enforcePublicRdvRateLimit(req, 'read', auth.user.id);
  if (!rateLimit.allowed) {
    return res.status(rateLimit.status).json(rateLimit.error);
  }
  const requests = await import('../_services/rdv-requests.js');
  await requests.expireStaleRequests({ citizenUserId: auth.user.id });   // R43 (E4)
  // R11 phase D: the v2 pending states and waiting-list offers past their time expire the same lazy way (no-op without 0066)
  const actions = await import('../_services/rdv-request-actions.js');
  await actions.expirePending({ citizenUserId: auth.user.id });
  await (await import('../_services/rdv-waitlist.js')).expireWaitlist({ citizenUserId: auth.user.id });
  const rows = await db.query.ProAppointment.findMany({
    columns: flagsOf(appointmentTable(await requestGuestSchema(db))),   // R41-B
    where: (a, { eq }) => eq(a.citizenUserId, auth.user.id),
    orderBy: (a, { desc }) => [desc(a.startAt)],
    limit: 50,
    with: {
      service: { columns: { id: true, name: true, durationMinutes: true } },
      structure: { columns: { id: true, slug: true, nom: true, adresse: true, code_postal: true, ville: true, accessibilite_pmr: true, verification_status: true, data_origin: true } },
    },
  });
  const now = Date.now();
  // R44: the fixed reason of a refused request (journal row of the decision, same structure only), shown to the person in their language
  const reasons = await requests.refusalReasonsFor(rows);
  // R11 phase D: what the structure answered (standard explanation, the additional text meant for the person — never the internal note —, proposal, transfer)
  const details = await actions.requestInfoFor(rows);
  // R47: the moves made by the structure (journal rows, same structure only): shown to the person, and counted in the calendar file's SEQUENCE
  const moves = await (await import('../_services/rdv-team-moves.js')).teamMovesFor(rows.map((a) => ({ id: a.id, structureId: a.structureId })));
  // R45 (ENG-LR-2): the appointments with an active art. 9 booking consent (withdrawable here; withdrawal cancels an upcoming one)
  const { activeSensitiveConsents } = await import('../_services/sensitive-booking-consent.js');
  let consented = new Set();
  try { consented = await activeSensitiveConsents(auth.user.id, rows.map((a) => a.id)); } catch { /* shown without the withdrawal button; the route still works */ }
  return res.status(200).json({
    appointments: rows.map((a) => {
      const active = RESCHEDULABLE_STATUSES.includes(String(a.status || '').toLowerCase());
      const upcoming = new Date(a.startAt).getTime() > now;
      const inTime = new Date(a.startAt).getTime() - now >= RESCHEDULE_MIN_NOTICE_HOURS * 3_600_000;
      // R12 (C19): an active upcoming appointment carries its calendar file (« Ajouter au calendrier » in Mes rendez-vous)
      return { ...serializeAppointment(a, { includeCalendar: active && upcoming, extraSequence: moves.get(a.id)?.count || 0 }), ...(moves.has(a.id) ? { movedByStructure: { count: moves.get(a.id)?.count, lastAt: moves.get(a.id)?.lastAt } } : {}), canCancel: active && upcoming, canReschedule: active && inTime && Number(a.rescheduleCount || 0) < MAX_RESCHEDULES,
        ...(reasons.has(a.id) ? { refusal: { reasonCode: reasons.get(a.id) } } : {}), ...(consented.has(a.id) ? { sensitiveConsent: true } : {}),
        ...(details.has(a.id) ? { request: details.get(a.id) } : {}) };
    }),
  });
}

/**
 * PKG-3 / B07 — video of MY appointment. POST /api/rdv/appointments/:id/visio { action: 'consent' | 'withdraw' | 'join' }
 * Only the person of the appointment. 'join' returns a room-bound, time-bound token (no-store JSON, never a URL) when: the provider is activated, the appointment is a VIDEO
 * one, active, approved by the structure, consented by the person, and now is inside the join window. Every refusal says why; nothing is logged with the token or the room.
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function citizenVisio(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const appointmentId = toTrimmedString(getPathSegments(req)[1]);
  const auth = await requireCitizenUser(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  const rateLimit = await enforcePublicRdvRateLimit(req, 'write', auth.user.id);
  if (!rateLimit.allowed) return res.status(rateLimit.status).json(rateLimit.error);
  const appointment = appointmentId ? await loadAppointmentWithRelations(appointmentId) : null;
  if (!appointment || appointment.citizenUserId !== auth.user.id) return res.status(404).json({ error: 'Appointment not found' });
  if (appointment.mode !== 'VIDEO') return res.status(409).json({ error: 'NOT_A_VIDEO_APPOINTMENT', code: 'NOT_A_VIDEO_APPOINTMENT', message: 'Ce rendez-vous a lieu en présentiel.' });
  const action = toTrimmedString(req.body?.action);
  if (action === 'consent' || action === 'withdraw') {
    // R45 / ENG-LR-6: video is outside the AIPD — no new agreement is recorded while the capability is closed (withdrawing one always stays possible; the
    // join is refused by joinRefusal, and the router refuses the whole route while the capability is closed)
    if (action === 'consent') { const { requireCapability } = await import('../_utils/capabilities.js'); if (!requireCapability(res, 'video')) return undefined; }
    await db.update(schema.ProAppointment).set({ visioCitizenConsentAt: action === 'consent' ? new Date() : null }).where(eq(schema.ProAppointment.id, appointment.id));
    return res.status(200).json(serializeAppointment(await loadAppointmentWithRelations(appointment.id)));
  }
  if (action !== 'join') return res.status(400).json({ error: 'INVALID_ACTION' });
  const refusal = joinRefusal(appointment);
  if (refusal) return res.status(refusal.status).json({ error: refusal.code, code: refusal.code, message: refusal.message, ...(refusal.opensAt ? { opensAt: refusal.opensAt } : {}) });
  return res.status(200).json({ join: issueJoin(appointment, 'citizen') });
}

/** PKG-3 / D-2: why this appointment can no longer be moved (null = it can) @param {any} row */
export function rescheduleRefusal(row) {
  if (!RESCHEDULABLE_STATUSES.includes(String(row.status || '').toLowerCase())) return { status: 409, code: 'APPOINTMENT_NOT_ACTIVE', error: 'Ce rendez-vous ne peut plus être modifié.' };
  if (new Date(row.startAt).getTime() - Date.now() < RESCHEDULE_MIN_NOTICE_HOURS * 3_600_000) return { status: 409, code: 'RESCHEDULE_TOO_LATE', error: `Un rendez-vous peut être déplacé au plus tard ${RESCHEDULE_MIN_NOTICE_HOURS} heures avant. Contactez la structure.` };
  if (Number(row.rescheduleCount || 0) >= MAX_RESCHEDULES) return { status: 409, code: 'RESCHEDULE_LIMIT', error: `Ce rendez-vous a déjà été déplacé ${MAX_RESCHEDULES} fois. Contactez la structure.` };
  return null;
}

/**
 * R38 — the atomic move shared by the citizen reschedule and the account-free one: under the booking locks of both Paris days (fixed order: no deadlock), on
 * the row itself (FOR UPDATE): owner check, policy re-check, overlap re-check with buffers (shared « still active » rule), closure re-check, then a
 * compare-and-set update on rescheduleCount. Either the appointment moves or nothing changes.
 * R47: `personMove: false` = a move by the STRUCTURE (api/_services/rdv-pro-reschedule.js): the same locks and re-checks, but the person's own move
 * allowance (rescheduleCount, rescheduledAt) is left as it is; the compare-and-set is then on the status the row had under the lock.
 * @param {{ appointment: any, structure: any, service: any, startAt: Date, endAt: Date, refuse: (row: any) => any, owns: (row: any) => boolean, set?: Record<string, any>, personMove?: boolean }} input
 * @returns {Promise<{ moved: any, outcome: { status: number, body: any } }>}
 */
export async function moveSlot({ appointment, structure, service, startAt, endAt, refuse, owns, set = {}, counts = () => true, guard = null, personMove = true }) {
  const keys = [...new Set([`${structure.id}:${new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(appointment.startAt))}`, `${structure.id}:${new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(startAt)}`])].sort();   // R14: the Paris day, as the booking lock (was the UTC day: two locks for one slot near midnight)
  const withLocks = (i, task) => (i >= keys.length ? task() : withBookingCollisionLock(keys[i], () => withLocks(i + 1, task)));
  let moved = null;
  const features = await requestGuestSchema(db);   // R41-B: a 0042 database has no guest column (and no account-free booking to move)
  const T = appointmentTable(features);
  const outcome = await withLocks(0, () => db.transaction(async (tx) => {
    for (const k of keys) await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${k}, 0))`);
    // re-check everything under the locks, on the row itself (FOR UPDATE)
    const [row] = (await tx.execute(sql`SELECT id, status, "startAt", (extract(epoch from "startAt") * 1000)::bigint AS "startMs", "structureId", "citizenUserId", ${features.guestBooking ? sql`"guestManageTokenHash"` : sql`NULL AS "guestManageTokenHash"`}, "rescheduleCount" FROM "ProAppointment" WHERE id = ${appointment.id} FOR UPDATE`)).rows;
    if (!row || !owns(row)) return { status: 404, body: { error: 'Appointment not found' } };
    const late = refuse(row);
    if (late) return { status: late.status, body: { error: late.code, code: late.code, message: late.error } };
    const overlaps = (await tx.select().from(T).where(and(eq(schema.ProAppointment.structureId, structure.id), activeAppointmentWhere(schema.ProAppointment, new Date(), features),
      lt(schema.ProAppointment.startAt, new Date(endAt.getTime() + 24 * 3_600_000)), gt(schema.ProAppointment.endAt, new Date(startAt.getTime() - 24 * 3_600_000))))).filter((a) => a.id !== appointment.id && counts(a));   // R42: `counts` = which appointments block (team: the professional's and the unassigned ones)
    const withSvc = await Promise.all(overlaps.map(async (a) => ({ ...a, service: a.serviceId ? (await tx.select({ bufferBeforeMinutes: schema.ProRdvService.bufferBeforeMinutes, bufferAfterMinutes: schema.ProRdvService.bufferAfterMinutes })
      .from(schema.ProRdvService).where(eq(schema.ProRdvService.id, a.serviceId)))[0] || null : null })));
    const busyStart = new Date(startAt.getTime() - service.bufferBeforeMinutes * 60_000); const busyEnd = new Date(endAt.getTime() + service.bufferAfterMinutes * 60_000);
    if (toBusyWindows(withSvc).some((w) => busyStart < w.end && w.start < busyEnd)) return { status: 409, body: { error: 'Slot no longer available', code: 'SLOT_TAKEN', message: 'Ce créneau n’est plus libre. Choisissez-en un autre.' } };
    const [off] = await tx.select({ value: count() }).from(schema.ProTimeOff).where(and(eq(schema.ProTimeOff.structureId, structure.id), isNull(schema.ProTimeOff.proUserId), lt(schema.ProTimeOff.startAt, endAt), gt(schema.ProTimeOff.endAt, startAt)));   // R24: closures only
    if (Number(off.value) > 0) return { status: 409, body: { error: 'Slot no longer available', code: 'SLOT_TAKEN', message: 'Ce créneau n’est plus libre. Choisissez-en un autre.' } };
    // R42: the caller's last check under the same locks (team: the assigned professional is still free, absences included)
    if (typeof guard === 'function' && !(await guard(tx))) return { status: 409, body: { error: 'Slot no longer available', code: 'SLOT_TAKEN', message: 'Ce créneau n’est plus libre. Choisissez-en un autre.' } };
    const [updated] = await tx.update(T).set({ startAt, endAt, ...(personMove ? { rescheduleCount: Number(row.rescheduleCount || 0) + 1, rescheduledAt: new Date() } : {}), reminder_sent_at: null, reminder_locked_at: null,
      ...set })
      .where(and(eq(schema.ProAppointment.id, appointment.id), personMove ? eq(schema.ProAppointment.rescheduleCount, Number(row.rescheduleCount || 0)) : eq(schema.ProAppointment.status, String(row.status)))).returning();
    if (!updated) return { status: 409, body: { error: 'Slot no longer available', code: 'SLOT_TAKEN', message: 'Ce créneau n’est plus libre. Choisissez-en un autre.' } };
    moved = { ...updated, structure: appointment.structure, service: appointment.service };   // structure carries the address fields (loader)
    return { status: 200, body: null };
  }));
  return { moved, outcome };
}

/**
 * PKG-3 / D-2 — move my appointment to another free slot of the same structure and service.
 * Allowed while the CURRENT appointment starts at least RESCHEDULE_MIN_NOTICE_HOURS later and at most MAX_RESCHEDULES times (also a DB CHECK). The new slot is validated
 * and taken in the SAME transaction that releases the old one, under the booking locks of both days (taken in a fixed order: no deadlock): either the appointment moves or
 * nothing changes. The J-1 reminder is re-armed for the new time; the confirmation e-mail is sent after the commit (best effort).
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function rescheduleAppointment(req, res) {
  const segments = getPathSegments(req);
  const appointmentId = toTrimmedString(segments[1]);
  const auth = await requireCitizenUser(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  }
  const rateLimit = await enforcePublicRdvRateLimit(req, 'write', auth.user.id);
  if (!rateLimit.allowed) {
    return res.status(rateLimit.status).json(rateLimit.error);
  }
  // R42-A07: moving an appointment is a booking write too (a new slot is taken)
  const ageRefusedMove = await bookingAgeRefusal(auth.user.id);
  if (ageRefusedMove) return res.status(ageRefusedMove.status).json(ageRefusedMove.body);
  const startAt = new Date(toTrimmedString(req.body?.startAt));
  if (!appointmentId || Number.isNaN(startAt.getTime())) {
    return res.status(400).json({ error: 'Appointment id and a valid startAt are required' });
  }
  const appointment = await loadAppointmentWithRelations(appointmentId);
  // R12: someone else's appointment answers exactly like an unknown one (no existence oracle)
  if (!appointment || appointment.citizenUserId !== auth.user.id) return res.status(404).json({ error: 'Appointment not found' });

  const refuse = rescheduleRefusal;
  const early = refuse(appointment);
  if (early) return res.status(early.status).json({ error: early.code, code: early.code, message: early.error });

  const now = new Date();
  if (startAt < new Date(now.getTime() + MIN_BOOKING_DELAY_MINUTES * 60_000) || startAt > addDaysUtc(now, MAX_BOOKING_AHEAD_DAYS)) {
    return res.status(400).json({ error: 'startAt out of allowed range' });
  }
  if (startAt.getTime() === new Date(appointment.startAt).getTime()) {
    return res.status(400).json({ error: 'SAME_SLOT', code: 'SAME_SLOT', message: 'Choisissez un autre créneau que l’actuel.' });
  }
  const structure = appointment.structure?.slug ? await loadStructureBySlug(appointment.structure.slug) : null;
  if (!structure) return res.status(404).json({ error: 'RDV indisponible' });
  // PKG-5 / E01: the existing appointment stays (it can be cancelled); moving it to a NEW slot needs an organization that can take new bookings
  if (!structure.bookable) return res.status(409).json({ error: 'ORGANIZATION_NOT_BOOKABLE', code: 'ORGANIZATION_NOT_BOOKABLE', message: 'Cette structure ne prend pas de nouveaux rendez-vous pour le moment. Vous pouvez annuler ce rendez-vous ou contacter la structure.' });
  const service = appointment.serviceId ? await db.query.ProRdvService.findFirst({
    where: (s, { eq, and }) => and(eq(s.id, appointment.serviceId), eq(s.structureId, structure.id), eq(s.isActive, true)),
    columns: { id: true, name: true, durationMinutes: true, bufferBeforeMinutes: true, bufferAfterMinutes: true, modes: true },
  }) : null;
  if (!service) return res.status(404).json({ error: 'Service not found' });
  // R46 (closes the R45 limit « reschedule does not re-check sensitivity »): moving takes a NEW slot of the service, so the booking rule applies again on
  // the CURRENT verified classification — a service reclassified sensitive while the art. 9 gate is closed, or still unreviewed where the review is
  // enforced, cannot be moved online (same neutral 409 as a booking; the existing appointment is kept and can be cancelled). With the gate open, a sensitive
  // service needs an active explicit consent for THIS appointment: the one given at booking, or a new one given now (recorded before the move, fail closed).
  const moveGate = bookingDecision(await readServiceSensitivity(structure.id, service.id));
  if (!moveGate.allowed) { const refused = sensitivityRefusal(moveGate.code); return res.status(refused.status).json(refused.body); }
  if (moveGate.requiresConsent) {
    const consent = await import('../_services/sensitive-booking-consent.js');
    if (!(await consent.hasActiveSensitiveConsent(auth.user.id, appointment.id))) {
      if (req.body?.sensitiveConsent !== true) {
        return res.status(400).json({ error: SENSITIVITY_CODES.CONSENT_REQUIRED, code: SENSITIVITY_CODES.CONSENT_REQUIRED,
          message: 'Pour déplacer ce rendez-vous en ligne, cochez la case d’accord. Sans cet accord, vous pouvez contacter directement la structure.' });
      }
      try { await consent.recordSensitiveConsent(auth.user.id, appointment.id, true, db, 'reschedule'); } catch {
        return res.status(503).json({ error: 'CONSENT_NOT_RECORDED', code: 'CONSENT_NOT_RECORDED', message: 'Votre accord n’a pas pu être enregistré. Le rendez-vous n’est pas déplacé : réessayez plus tard.' });
      }
    }
  }
  // PKG-3: the modality is KEPT unless the person explicitly asks for another one that is offered now (video needs their agreement). Changing it withdraws any
  // video approval (the structure validates video again) — it is never changed silently.
  const currentMode = appointment.mode || 'IN_PERSON';
  const mode = req.body?.mode === undefined ? currentMode : normalizeMode(req.body.mode);
  if (!mode) return res.status(400).json({ error: 'MODE_UNAVAILABLE', code: 'MODE_UNAVAILABLE', message: 'Modalité inconnue.' });
  if (mode !== currentMode) {
    if (!offeredModes(structure.bookingMode, service.modes, publicVideoStatus()).includes(mode)) {
      return res.status(409).json({ error: 'MODE_UNAVAILABLE', code: 'MODE_UNAVAILABLE', message: 'Cette modalité n’est pas proposée pour ce service.' });
    }
    if (mode === 'VIDEO' && req.body?.videoConsent !== true) {
      return res.status(400).json({ error: 'VIDEO_CONSENT_REQUIRED', code: 'VIDEO_CONSENT_REQUIRED', message: 'Pour passer en visio, confirmez votre accord (caméra et micro, sans enregistrement).' });
    }
  }

  const endAt = new Date(startAt.getTime() + service.durationMinutes * 60_000);
  const dayStart = startOfUtcDay(startAt);
  const dayEnd = endOfUtcDay(startAt);
  const SLOT_TAKEN = { error: 'Slot no longer available', code: 'SLOT_TAKEN', message: 'Ce créneau n’est plus libre. Choisissez-en un autre.' };
  // R42: Mode B — a moved appointment goes back to the structure for approval of the new time (state REQUESTED until it accepts)
  const config = await readBookingConfig(structure.id);
  const backToRequest = confirmationModeFor(config, service.id) === 'APPROVAL' && appointmentState(appointment) === 'CONFIRMED';
  /** @type {{ counts?: (row: any) => boolean, guard?: (tx: any) => Promise<boolean> }} */
  let teamMove = {};
  // A-26: the new slot must be one of the slots the move list offers for THIS appointment (slotsForMove: the assigned professional's with team choice —
  // agenda, absences, connected calendar — else the structure's single agenda; the appointment being moved does not block its own new slot)
  const source = await slotsForMove({ structure, service, mode, range: { from: dayStart, to: dayEnd }, appointment, config });
  if (source.kind === 'PROFESSIONAL_UNAVAILABLE') return res.status(409).json((await import('../_services/rdv-team.js')).PROFESSIONAL_UNAVAILABLE);
  if (!source.slots.some((slot) => slot.startAt === startAt.toISOString() && slot.endAt === endAt.toISOString())) return res.status(409).json(SLOT_TAKEN);
  if (source.kind === 'TEAM') {
    // R42 team choice: the appointment keeps its professional; re-checked on the connected calendar now, and under the locks
    const team = await import('../_services/rdv-team.js');
    const assigned = source.assigned;
    if (!(await team.calendarFree(assigned, service, startAt, endAt)).length) return res.status(409).json(SLOT_TAKEN);
    teamMove = {
      counts: (row) => !row.createdByProUserId || row.createdByProUserId === appointment.createdByProUserId,
      guard: async (tx) => Boolean(await team.pickFreeUnderLock(tx, { structureId: structure.id, service, startAt, endAt, candidates: assigned, leastBookedFirst: false, exceptId: appointment.id }))
        // R11 (V2): the shared resources reserved for this appointment must be free at the new time too (same rows, re-checked under the locks)
        && (await movedResourcesFree(tx, structure.id, appointment.id, startAt, endAt)),
    };
  }

  const { moved, outcome } = await moveSlot({
    appointment, structure, service, startAt, endAt, refuse,
    owns: (row) => row.citizenUserId === auth.user.id,
    set: { ...(mode !== currentMode ? { mode, visioApprovedAt: null, visioApprovedByProUserId: null, visioRoomId: null, visioEnabled: false, visioCitizenConsentAt: mode === 'VIDEO' ? new Date() : null } : {}),
      ...(backToRequest ? { status: 'requested' } : {}) },
    ...teamMove,
  });
  if (!moved) return res.status(outcome.status).json(outcome.body);
  const confirmed = createConfirmedAppointmentPayload(moved, { citizenUserId: auth.user.id, structureSlug: structure.slug });
  // PKG-3 / B05: the person gets the new time with an UPDATED calendar event (same UID, higher SEQUENCE); the structure is told (old and new time, nothing else)
  const before = formatParis(appointment.startAt); const after = formatParis(moved.startAt);
  const noticed = await noticeCitizen(moved, 'RESCHEDULED', backToRequest ? {
    subject: 'Votre demande de déplacement de rendez-vous - Accès Direct Aide', mailKind: 'appointment_request',   // R43-MAIL: a request again
    text: `Votre demande de déplacement du rendez-vous avec ${structure.nom} (${service.name}) est envoyée :\nancien créneau : ${before}\nnouveau créneau demandé : ${after} (Europe/Paris)\n\nLe nouveau créneau n’est pas encore confirmé : la structure doit l’accepter.\n\nSuivre ma demande : ${buildAppUrl('/compte/rendez-vous')}`,
  } : {
    subject: 'Votre rendez-vous est déplacé - Accès Direct Aide',
    text: `Votre rendez-vous avec ${structure.nom} (${service.name}) est déplacé :\nancien créneau : ${before}\nnouveau créneau : ${after} (Europe/Paris)\n${modalityText(moved)}\n\nGérer mes rendez-vous : ${buildAppUrl('/compte/rendez-vous')}`,
    calendar: { appointmentId: moved.id, startAt: moved.startAt, endAt: moved.endAt, structureName: structure.nom, serviceName: service.name, sequence: Number(moved.rescheduleCount || 0), location: icsLocation(moved) },
  });
  // R43: in Mode B the moved appointment is a request again — the structure is told that the new time waits for its answer (it was not)
  await noticeStructure(moved, 'RESCHEDULED', { title: backToRequest ? 'Rendez-vous déplacé : nouvelle heure à valider' : 'Rendez-vous déplacé par la personne', text: `Un rendez-vous a été déplacé par la personne : du ${before} au ${after} (${modeLabel(moved.mode)}${mode !== currentMode ? ', modalité changée par la personne' : ''}).${backToRequest ? ' La nouvelle heure attend votre réponse (accepter ou refuser) dans l’agenda.' : ''}` });
  return res.status(200).json({ ...confirmed.payload, notification: { email: mailOutcome(noticed) } });
}

/**
 * R43 (E6) / R45 (ENG-LR-1) — POST /api/rdv/appointments/:id/message/withdraw: the person erases the optional message of their own appointment at any
 * time, before or after it starts (api/_services/rdv-message-consent.js). Session, CSRF (api entry), write rate limit; someone else's appointment = the same 404 as an unknown id.
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function withdrawMessage(req, res) {
  const appointmentId = toTrimmedString(getPathSegments(req)[1]);
  const auth = await requireCitizenUser(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  const rateLimit = await enforcePublicRdvRateLimit(req, 'write', auth.user.id);
  if (!rateLimit.allowed) return res.status(rateLimit.status).json(rateLimit.error);
  if (!appointmentId) return res.status(404).json({ error: 'Appointment not found' });
  const { withdrawBookingMessage } = await import('../_services/rdv-message-consent.js');
  const out = await withdrawBookingMessage(auth.user.id, appointmentId);
  return res.status(out.status).json(out.body);
}

/**
 * R45 (ENG-LR-2, D2 P5s rubric 12) — POST /api/rdv/appointments/:id/sensitive-consent/withdraw: the person withdraws the explicit art. 9 consent of their
 * own booking, at any time (never gated). A decision false row is appended; an appointment still active is then cancelled by the ordinary cancellation
 * (« retrait = annulation »; the structure is told « annulé par la personne », never why). Someone else's appointment = the same 404 as an unknown id.
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
async function withdrawSensitiveConsent(req, res) {
  const appointmentId = toTrimmedString(getPathSegments(req)[1]);
  const auth = await requireCitizenUser(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  const rateLimit = await enforcePublicRdvRateLimit(req, 'write', auth.user.id);
  if (!rateLimit.allowed) return res.status(rateLimit.status).json(rateLimit.error);
  const [row] = appointmentId ? await db.select({ id: schema.ProAppointment.id, citizenUserId: schema.ProAppointment.citizenUserId, status: schema.ProAppointment.status })
    .from(schema.ProAppointment).where(eq(schema.ProAppointment.id, appointmentId)).limit(1) : [];
  if (!row || !row.citizenUserId || row.citizenUserId !== auth.user.id) return res.status(404).json({ error: 'Appointment not found' });
  const consent = await import('../_services/sensitive-booking-consent.js');
  if (!(await consent.hasActiveSensitiveConsent(auth.user.id, row.id))) return res.status(409).json({ error: 'NO_CONSENT', code: 'NO_CONSENT', message: 'Aucun accord actif pour ce rendez-vous.' });
  await consent.recordSensitiveConsent(auth.user.id, row.id, false, db, 'account');
  const status = String(row.status || '').toLowerCase();
  if ([...RESCHEDULABLE_STATUSES, 'locked'].includes(status)) {
    req.body = {};   // the session path of the ordinary cancellation (never a token)
    return cancelAppointment(req, res);
  }
  return res.status(200).json({ ok: true, id: row.id, consentWithdrawn: true, cancelled: false });
}

/**
 * @param {import('../_utils/http-types').ApiRequest} req
 * @param {import('../_utils/http-types').ApiResponse} res
 */
/**
 * R11 phase D — POST /api/rdv/appointments/:id/respond { response: 'ACCEPT' | 'DECLINE' }: the person answers a proposal of the structure on their own
 * request (another slot, another service / modality, a question). api/_services/rdv-request-actions.js citizenRespond.
 * @param {import('../_utils/http-types').ApiRequest} req @param {import('../_utils/http-types').ApiResponse} res
 */
async function respondToProposal(req, res) {
  const auth = await requireCitizenUser(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  const rateLimit = await enforcePublicRdvRateLimit(req, 'write', auth.user.id);
  if (!rateLimit.allowed) return res.status(rateLimit.status).json(rateLimit.error);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { citizenRespond } = await import('../_services/rdv-request-actions.js');
  const out = await citizenRespond(auth.user.id, toTrimmedString(getPathSegments(req)[1]), body.response);
  return res.status(out.status).json(out.body);
}

/**
 * R11 phase D — the person's waiting list: GET /api/rdv/waitlist; POST /api/rdv/waitlist { structureSlug, serviceId, optIn: true };
 * POST /api/rdv/waitlist/:id/cancel; POST /api/rdv/waitlist/:id/answer { answer: 'ACCEPT' | 'DECLINE', stay? }. Signed-in, verified adult only.
 * @param {import('../_utils/http-types').ApiRequest} req @param {import('../_utils/http-types').ApiResponse} res @param {string} method @param {string[]} rest
 */
async function waitlistRoute(req, res, method, rest) {
  const auth = await requireCitizenUser(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error, ...(auth.code ? { code: auth.code } : {}) });
  const rateLimit = await enforcePublicRdvRateLimit(req, method === 'GET' ? 'read' : 'write', auth.user.id);
  if (!rateLimit.allowed) return res.status(rateLimit.status).json(rateLimit.error);
  const { waitlistCitizen } = await import('../_services/rdv-waitlist.js');
  const wl = waitlistCitizen();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  res.setHeader('Cache-Control', 'no-store');
  if (method === 'GET' && rest.length === 0) { const out = await wl.list(auth.user.id); return res.status(out.status).json(out.body); }
  if (method === 'POST' && rest.length === 0) {
    const ageRefused = await bookingAgeRefusal(auth.user.id);
    if (ageRefused) return res.status(ageRefused.status).json(ageRefused.body);
    const out = await wl.join(auth.user.id, body); return res.status(out.status).json(out.body);
  }
  if (method === 'POST' && rest.length === 2 && rest[1] === 'cancel') { const out = await wl.cancel(auth.user.id, toTrimmedString(rest[0])); return res.status(out.status).json(out.body); }
  if (method === 'POST' && rest.length === 2 && rest[1] === 'answer') {
    if (body.answer !== 'ACCEPT' && body.answer !== 'DECLINE') return res.status(400).json({ error: 'INVALID_ANSWER', code: 'INVALID_ANSWER' });
    const out = await wl.answer(auth.user.id, toTrimmedString(rest[0]), body.answer, { stay: body.stay === true }); return res.status(out.status).json(out.body);
  }
  return res.status(404).json({ error: 'Not Found' });
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const method = String(req.method || 'GET').toUpperCase();
  const segments = getPathSegments(req);

  try {
    // R42 (DEC-R42-01): the account-free booking of R38 is RETIRED. Every rdv/guest/… route answers 410 ACCOUNT_REQUIRED, whatever
    // ADA_GUEST_BOOKING_ENABLED says and whatever the database level — before reading the body or the database (api/_services/rdv-guest.js)
    if (segments[0] === 'guest') {
      const { default: guestHandler } = await import('../_services/rdv-guest.js');
      return await guestHandler(req, res, method, segments.slice(1));
    }

    if (method === 'GET' && segments[0] === 'structures' && segments[2] === 'profile' && segments.length === 3) {
      return await getPublicProfile(req, res);
    }

    if (method === 'GET' && segments[0] === 'structures' && segments[2] === 'team' && segments.length === 3) {
      return await getTeamChoice(req, res);
    }

    if (method === 'GET' && segments[0] === 'structures' && segments[2] === 'services') {
      return await getServices(req, res);
    }

    if (method === 'GET' && segments[0] === 'structures' && segments[2] === 'slots') {
      return await getSlots(req, res);
    }

    if (method === 'GET' && segments[0] === 'appointments' && segments.length === 1) {
      return await listMyAppointments(req, res);
    }

    if (method === 'POST' && segments[0] === 'appointments' && segments.length === 1) {
      return await createAppointment(req, res);
    }

    if (
      method === 'POST'
      && segments[0] === 'appointments'
      && segments[2] === 'confirmation'
      && segments.length === 3
    ) {
      return await getAppointmentConfirmation(req, res);
    }

    if (method === 'GET' && segments[0] === 'appointments' && segments.length === 2) {
      return await getAppointment(req, res);
    }

    if (method === 'POST' && segments[0] === 'appointments' && segments[2] === 'cancel') {
      return await cancelAppointment(req, res);
    }

    if (method === 'POST' && segments[0] === 'appointments' && segments[2] === 'visio' && segments.length === 3) {
      return await citizenVisio(req, res);
    }

    if (method === 'POST' && segments[0] === 'appointments' && segments[2] === 'reschedule' && segments.length === 3) {
      return await rescheduleAppointment(req, res);
    }

    if (method === 'POST' && segments[0] === 'appointments' && segments[2] === 'message' && segments[3] === 'withdraw' && segments.length === 4) {
      return await withdrawMessage(req, res);
    }

    if (method === 'POST' && segments[0] === 'appointments' && segments[2] === 'sensitive-consent' && segments[3] === 'withdraw' && segments.length === 4) {
      return await withdrawSensitiveConsent(req, res);
    }

    // R11 phase D: the person's answer to a proposal, and the opt-in waiting list (both only exist for a structure on the V2 allocation)
    if (method === 'POST' && segments[0] === 'appointments' && segments[2] === 'respond' && segments.length === 3) {
      return await respondToProposal(req, res);
    }
    if (segments[0] === 'waitlist') {
      return await waitlistRoute(req, res, method, segments.slice(1));
    }

    return res.status(404).json({ error: 'Not Found' });
  } catch {
    return res.status(500).json({ error: 'Internal Server Error' });
  }
}
