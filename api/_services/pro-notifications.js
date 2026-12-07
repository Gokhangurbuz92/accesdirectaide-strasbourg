// @ts-nocheck
/**
 * PKG-4 / R20 — professional notifications: ONE event catalogue, server-side preferences, an honest delivery record.
 *   - in-app: every notice is stored for its recipient (ProNotification) — always on, it is the work queue's memory;
 *   - e-mail: only for catalogue events marked e-mailable, only when the member keeps e-mail on (notificationEmailEnabled) AND has not switched the event's category off
 *     (notificationPrefs[category] === false). The e-mail carries the event title and a link — never a name, a note, a message or a dossier content;
 *   - the outcome of each attempt is kept with the notice (metadata.delivery.email): PROVIDER_ACCEPTED (a real provider accepted the request — not proof of receipt) | TEST_RECORDED (in-memory test outbox,
 *     nothing left the machine) | NOT_DELIVERED (no provider / refused) | OFF_BY_PREFERENCE | NOT_EMAILABLE | FAILED — never mixed up.
 * Metadata is restricted to identifiers and non-personal values (allow-list).
 */
import { and, asc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { ProNotification, ProUser } from '../../src/db/schema.js';
import { mailLedgerStatus, sendMail as defaultSendMail } from '../_utils/mailer.js';
import { buildAppUrl } from '../_utils/user-auth.js';
import logger from '../_utils/logger.js';
import { dedupKeyOf } from '../lib/notification-centre.js';

export const CATEGORIES = Object.freeze({
  cases: 'Dossiers suivis', referrals: 'Orientations', appointments: 'Rendez-vous', team: 'Équipe', structure: 'Fiche de la structure', content: 'Veille des aides',
});
const ev = (category, label, email = true) => Object.freeze({ category, label, email });
export const CATALOGUE = Object.freeze({
  case_assigned: ev('cases', 'Un dossier vous est attribué'),
  case_handover: ev('cases', 'Des dossiers attendent une reprise'),   // AUD-006: a departure creates hand-over tasks, it transfers nothing
  case_mention: ev('cases', 'Vous êtes mentionné·e sur un dossier'),
  dossier_restricted: ev('cases', 'Accès à un dossier suspendu (limitation demandée par la personne)'),
  dossier_restriction_lifted: ev('cases', 'Accès à un dossier rétabli'),
  referral_received: ev('referrals', 'Nouvelle orientation reçue'),
  referral_refused: ev('referrals', 'Orientation refusée par la personne'),
  referral_accepted: ev('referrals', 'Orientation acceptée'),
  referral_declined: ev('referrals', 'Orientation déclinée'),
  referral_needs_info: ev('referrals', 'Précisions demandées'),
  referral_reply: ev('referrals', 'Précisions reçues'),
  referral_completed: ev('referrals', 'Orientation terminée'),
  referral_cancelled: ev('referrals', 'Orientation annulée'),
  referral_overdue: ev('referrals', 'Orientation sans réponse'),
  referral_expired: ev('referrals', 'Orientation expirée'),
  referral_follow_up: ev('referrals', 'Orientation à relancer', false),
  // G14-PS: the social referral (non-HDS) — in-app only, never a reason, a name or a contact in the notice (the page shows them to members)
  social_referral_update: ev('referrals', 'Orientation sociale : nouvelle étape', false),   // M2 / G4: in-app only (no new e-mail type)
  referent_update: ev('cases', 'Personne de contact du parcours', false),
  // R11 phase B — case work notices: in-app only, never a name, a goal or a note (the page shows them to members who may open the case)
  case_task_assigned: ev('cases', 'Une tâche vous est confiée', false),
  case_task_due: ev('cases', 'Une tâche arrive à échéance', false),
  case_review_requested: ev('cases', 'Un dossier demande une revue', false),
  case_change_requested: ev('cases', 'Une demande de changement de professionnel·le', false),
  case_proposal_accepted: ev('cases', 'Proposition d’accompagnement acceptée', false),
  case_proposal_declined: ev('cases', 'Proposition d’accompagnement non acceptée', false),
  case_citizen_withdrew: ev('cases', 'Fin d’accompagnement demandée par la personne', false),   // M2 / G5: the person's decision on a proposed contact person — in-app only
  rdv_new: ev('appointments', 'Rendez-vous demain'),
  rdv_booked_by_structure: ev('appointments', 'Rendez-vous créé'),
  rdv_booked_by_citizen: ev('appointments', 'Rendez-vous pris en ligne (compte)'),   // R42: Mode A
  rdv_request_received: ev('appointments', 'Demande de rendez-vous à valider'),   // R42: Mode B
  rdv_cancelled_by_citizen: ev('appointments', 'Rendez-vous annulé par la personne'),
  rdv_cancelled_by_structure: ev('appointments', 'Rendez-vous annulé par la structure'),
  rdv_rescheduled: ev('appointments', 'Rendez-vous déplacé'),
  // R11 phase D: the person's answer to a proposal (slot, reassignment, clarification) and waiting-list steps — in-app only, never a reason or a text
  rdv_request_update: ev('appointments', 'Demande de rendez-vous : nouvelle étape', false),
  rdv_waitlist_update: ev('appointments', 'Liste d’attente : nouvelle étape', false),
  message_received: ev('appointments', 'Nouveau message d’une personne'),   // A01: a person wrote in an appointment conversation — never the content
  rdv_message_withdrawn: ev('appointments', 'Message retiré par la personne', false),   // R45 (ENG-LR-1): in-app only, never the content
  team_role_change: ev('team', 'Votre rôle a changé'),
  structure_proposal_decided: ev('structure', 'Proposition de modification traitée'),
  NEW_AIDE: ev('content', 'Nouvelle aide dans la veille', false),
  // R12 P8-SEL (owner decision 02/12/2026): a discreet in-app reminder before a selection's 365-day expiry — never its label, a need or a record
  selection_expiring: ev('referrals', 'Une sélection arrive à expiration', false),
});
const METADATA_KEYS = new Set(['caseId', 'referralId', 'appointmentId', 'conversationId', 'proposalId', 'aideId', 'startAt', 'previousRole', 'newRole', 'count', 'changedBy', 'kind', 'basketId']);
export function safeMetadata(m) {
  if (!m || typeof m !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(m)) if (METADATA_KEYS.has(k) && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v instanceof Date)) out[k] = v instanceof Date ? v.toISOString() : typeof v === 'string' ? v.slice(0, 120) : v;
  return Object.keys(out).length ? out : null;
}
/**
 * A11: where a notice leads, from the identifiers stored with it (the same map as src/lib/pro-notification-view.js). In-site path only; an identifier that is
 * not a plain id falls back to the dashboard.
 * @param {string} type @param {Record<string, unknown> | null | undefined} metadata @returns {string}
 */
export function notificationPath(type, metadata) {
  const m = metadata && typeof metadata === 'object' ? metadata : {};
  const id = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(v) ? encodeURIComponent(v) : null);
  if (id(m.referralId)) return `/pro/orientations/${id(m.referralId)}`;
  if (id(m.caseId)) return `/pro/dossiers/${id(m.caseId)}`;
  if (id(m.conversationId)) return `/pro/messages/${id(m.conversationId)}`;   // a person's message opens its thread
  if (id(m.appointmentId)) return `/pro/appointments/${id(m.appointmentId)}`;
  if (id(m.proposalId) || type === 'structure_proposal_decided') return '/pro/structure';
  if (type === 'team_role_change') return '/pro/team';
  if (type === 'social_referral_update') return '/pro/orientations-sociales';   // G14-PS
  if (type === 'selection_expiring') return id(m.basketId) ? `/pro/selections/${id(m.basketId)}` : '/pro/selections';   // R12 P8-SEL
  if (type === 'case_handover' || type === 'case_change_requested') return '/pro/taches?list=manager';
  return '/pro/dashboard';
}
/** members read per query by notify(): every active member is reached, page after page (A11: a single query used to stop at 25, in no defined order) */
export const MEMBER_PAGE = 100;
export const emailWanted = (member, category) => Boolean(member?.notificationEmailEnabled) && (member?.notificationPrefs || {})[category] !== false;

/**
 * Notify members of ONE organization. `to`: an array of user ids (only ACTIVE members of `structureId` are reached), 'members' (every active member, read page
 * by page — no cap) or 'admins' (every active STRUCTURE_ADMIN); `also`: user ids reached in addition to 'admins'. `coalesceUnread: true`: a member who still has
 * an UNREAD notice of the same type for the same record (appointment, referral, case, selection) gets no second one (and no second e-mail) — used for conversation messages.
 * Returns { recipients, inApp, email: { PROVIDER_ACCEPTED, TEST_RECORDED, NOT_DELIVERED, OFF_BY_PREFERENCE, NOT_EMAILABLE, FAILED } } (recipients = active
 * members matched, before coalescing).
 */
export async function notify({ structureId, to = 'members', also, type, title, message, metadata, coalesceUnread = false } = {}, deps = {}) {
  const db = deps.db || defaultDb; const sendMail = deps.sendMail || defaultSendMail;
  const summary = { recipients: 0, inApp: 0, email: { PROVIDER_ACCEPTED: 0, TEST_RECORDED: 0, NOT_DELIVERED: 0, OFF_BY_PREFERENCE: 0, NOT_EMAILABLE: 0, FAILED: 0 } };
  const entry = CATALOGUE[type];
  if (!entry) { logger.warn({ type: String(type).slice(0, 40) }, '[pro-notifications] unknown event type refused'); return summary; }
  try {
    const where = [eq(ProUser.structureId, structureId), eq(ProUser.status, 'active'), sql`upper(${ProUser.role}) IN ('PRO', 'STRUCTURE_ADMIN')`];
    if (Array.isArray(to)) { if (!to.length) return summary; where.push(inArray(ProUser.id, to.map(String))); }
    else if (to === 'admins') {
      const extra = Array.isArray(also) ? also.filter(Boolean).map(String) : [];
      where.push(extra.length ? or(sql`upper(${ProUser.role}) = 'STRUCTURE_ADMIN'`, inArray(ProUser.id, extra)) : sql`upper(${ProUser.role}) = 'STRUCTURE_ADMIN'`);
    }
    const meta = safeMetadata(metadata);
    const link = buildAppUrl(notificationPath(type, meta));
    let after = null;
    for (;;) {
      const members = await db.select({ id: ProUser.id, email: ProUser.email, notificationEmailEnabled: ProUser.notificationEmailEnabled, notificationPrefs: ProUser.notificationPrefs })
        .from(ProUser).where(and(...where, ...(after === null ? [] : [gt(ProUser.id, after)]))).orderBy(asc(ProUser.id)).limit(MEMBER_PAGE);
      if (!members.length) break;
      after = members[members.length - 1].id;
      summary.recipients += members.length;
      let already = new Set();
      // R12.1 (D1-§6-09): coalesced on the record the notice is about — appointment, referral, case or selection (api/lib/notification-centre.js);
      // before, only an appointment id was read, so a case task reminder asked to coalesce was repeated
      const dedup = coalesceUnread ? dedupKeyOf(meta) : null;
      if (dedup) {
        const rows = await db.select({ userId: ProNotification.userId }).from(ProNotification).where(and(eq(ProNotification.structureId, structureId), eq(ProNotification.type, type),
          isNull(ProNotification.readAt), inArray(ProNotification.userId, members.map((m) => m.id)), sql`${ProNotification.metadata}->>${dedup[0]} = ${dedup[1]}`));
        already = new Set(rows.map((r) => r.userId));
      }
      for (const m of members) {
        if (already.has(m.id)) continue;
        let email = 'NOT_EMAILABLE';
        if (entry.email) {
          if (!emailWanted(m, entry.category) || !m.email) email = 'OFF_BY_PREFERENCE';
          else {
            try {
              const out = await sendMail({ to: m.email, subject: `${title || entry.label} — Accès Direct Aide`, category: `pro-${type}`,
                text: `${title || entry.label}.\n\nConsultez votre espace professionnel : ${link}\n\nVous pouvez choisir les notifications reçues par e-mail dans Paramètres > Notifications.` });
              email = mailLedgerStatus(out);
            } catch { email = 'FAILED'; }
          }
        }
        summary.email[email] += 1;
        try {
          await db.insert(ProNotification).values({ userId: m.id, structureId, type, title: String(title || entry.label).slice(0, 200), message: String(message || '').slice(0, 1000),
            metadata: { ...(meta || {}), delivery: { inApp: 'STORED', email } } });
          summary.inApp += 1;
        } catch (err) { logger.warn({ err: { name: err?.name, code: err?.cause?.code || err?.code }, type }, '[pro-notifications] in-app write failed'); }
      }
      if (members.length < MEMBER_PAGE) break;
    }
  } catch (err) { logger.warn({ err: { name: err?.name }, type }, '[pro-notifications] notify failed'); }
  return summary;
}

/** Preferences of ONE member (their own). */
export async function getPreferences(ctx, db = defaultDb) {
  const [u] = await db.select({ email: ProUser.notificationEmailEnabled, prefs: ProUser.notificationPrefs }).from(ProUser).where(and(eq(ProUser.id, ctx.userId), eq(ProUser.structureId, ctx.structureId), eq(ProUser.status, 'active'))).limit(1);
  if (!u) return { ok: false, status: 404, code: 'not_found', message: 'Compte introuvable.' };
  const prefs = u.prefs || {};
  return { ok: true, preferences: { email: Boolean(u.email), categories: Object.fromEntries(Object.keys(CATEGORIES).map((c) => [c, prefs[c] !== false])) },
    catalogue: Object.entries(CATALOGUE).map(([type, e]) => ({ type, category: e.category, label: e.label, email: e.email })), categories: CATEGORIES };
}

export async function setPreferences(ctx, input, db = defaultDb) {
  const p = input && typeof input === 'object' ? input : {};
  const patch = {};
  if (p.email !== undefined) { if (typeof p.email !== 'boolean') return { ok: false, status: 400, code: 'invalid', message: 'Préférence invalide.' }; patch.notificationEmailEnabled = p.email; }
  if (p.categories !== undefined) {
    if (!p.categories || typeof p.categories !== 'object' || Array.isArray(p.categories)) return { ok: false, status: 400, code: 'invalid', message: 'Préférence invalide.' };
    const cats = {};
    for (const [k, v] of Object.entries(p.categories)) { if (!CATEGORIES[k] || typeof v !== 'boolean') return { ok: false, status: 400, code: 'invalid', message: 'Catégorie inconnue.' }; if (!v) cats[k] = false; }
    patch.notificationPrefs = cats;
  }
  if (!Object.keys(patch).length) return { ok: false, status: 400, code: 'invalid', message: 'Rien à modifier.' };
  const rows = await db.update(ProUser).set(patch).where(and(eq(ProUser.id, ctx.userId), eq(ProUser.structureId, ctx.structureId), eq(ProUser.status, 'active'))).returning({ id: ProUser.id });
  if (!rows.length) return { ok: false, status: 404, code: 'not_found', message: 'Compte introuvable.' };
  return getPreferences(ctx, db);
}
