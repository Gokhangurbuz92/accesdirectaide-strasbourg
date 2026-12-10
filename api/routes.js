// Central Routing Definition — Static imports for Vercel bundler tracing
// Each handler uses inline import() with string literals so @vercel/nft
// can statically analyze and include them in the serverless bundle.
// Used by both api/index.js (Vercel) and dev-server.js (Local)

/**
 * @typedef {Object} Route
 * @property {string} path
 * @property {'exact' | 'prefix'} match
 * @property {Function} handler - Lazy loader: () => import('./handler.js')
 */

import { gateRoute } from './_utils/capabilities.js';
import { assistGateRoute } from './_utils/assist-gate.js';
import { inputGuardRoute } from './_utils/input-guard.js';

/** @type {Route[]} */
const routeTable = [
    // --- Health ---
    { path: 'health/live', match: 'exact', handler: () => import('./_handlers/health.js') },
    { path: 'health/ready', match: 'exact', handler: () => import('./_handlers/health.js') },
    { path: 'health/diagnostic', match: 'exact', handler: () => import('./_handlers/health.js') },
    { path: 'health', match: 'exact', handler: () => import('./_handlers/health.js') },
    { path: 'health/deep', match: 'exact', handler: () => import('./_handlers/health-deep.js') },
    { path: 'healthz', match: 'exact', handler: () => import('./_handlers/health.js') },
    { path: 'status', match: 'exact', handler: () => import('./_handlers/public-status.js') },   // PKG-10 / P24 public status (no internals)
    { path: 'monitor/cron/actualites', match: 'exact', handler: () => import('./_handlers/monitor/cron-actualites.js') },
    { path: 'monitor/core', match: 'exact', handler: () => import('./_handlers/monitor/core.js') },
    { path: 'monitor/data-quality', match: 'exact', handler: () => import('./_handlers/monitor/data-quality.js') },
    { path: 'monitor/ingestion-freshness', match: 'exact', handler: () => import('./_handlers/monitor/ingestion-freshness.js') },
    { path: 'monitor/pro-rdv', match: 'exact', handler: () => import('./_handlers/monitor/pro-rdv.js') },
    { path: 'monitor/csp-report', match: 'exact', handler: () => import('./_handlers/monitor/csp-report.js') },
    { path: 'monitor/mail-events/mailjet', match: 'exact', handler: () => import('./_handlers/monitor/mail-events-mailjet.js') },
    { path: 'monitor/partner/referral-events', match: 'exact', handler: () => import('./_handlers/monitor/partner-referral-events.js') },   // FA-D7: closed partner adapter (capability partner.referral_adapter)
    { path: 'monitor/telegram/webhook', match: 'exact', handler: () => import('./_handlers/monitor/telegram-webhook.js') },   // TG: off (404) unless TELEGRAM_* + citizen.telegram + 0065; secret header
    { path: 'monitor/sms-inbound/twilio', match: 'exact', handler: () => import('./_handlers/monitor/sms-inbound-twilio.js') },   // R46 N02: off unless SMS_INBOUND_URL + TWILIO_AUTH_TOKEN   // R43-MAIL: off unless MAILER_EVENTS_ENABLED=1
    // --- Special / Root ---
    { path: 'download', match: 'exact', handler: () => import('./_handlers/download.js') },
    { path: 'robots.txt', match: 'exact', handler: () => import('./_handlers/robots.js') },
    { path: 'robots', match: 'exact', handler: () => import('./_handlers/robots.js') },
    { path: 'sitemap.xml', match: 'exact', handler: () => import('./_handlers/sitemap.js') },
    { path: 'public/page', match: 'exact', handler: () => import('./_handlers/public/page.js') },   // P22: the record pages' initial HTML (canonical, title, 404 / 410)
    { path: 'public/indicators', match: 'exact', handler: () => import('./_handlers/public/indicators.js') },
    { path: 'public/contradictions', match: 'exact', handler: () => import('./_handlers/public/contradictions.js') },   // R11-E2 (OPP-24): reviewed public contradiction register   // G8: public indicators of the Observatoire (closed unless ADA_PUBLIC_INDICATORS=open)
    { path: 'public/observatoire', match: 'exact', handler: () => import('./_handlers/public/observatoire.js') },   // G14-OBS: demand signals + supply map, JSON / CSV (closed unless ADA_OBSERVATOIRE=open)
    { path: 'public/interop', match: 'exact', handler: () => import('./_handlers/public/interop.js') },   // R12.1: versioned interop exports (data·inclusion, HSDS, CPSV-AP); closed unless ADA_INTEROP_EXPORT=open
    { path: 'public/signal', match: 'exact', handler: () => import('./_handlers/public/signal.js') },   // G14-OBS: opt-in situation counter (closed unless ADA_DEMAND_SIGNALS names « situation »)
    { path: 'public/hit', match: 'exact', handler: () => import('./_handlers/public/hit.js') },   // A18: first-party cookieless page count (capability public.audience_measurement, closed by default)
    { path: 'sitemap', match: 'exact', handler: () => import('./_handlers/sitemap.js') },
    { path: 'login-pro-guard', match: 'exact', handler: () => import('./_handlers/login-pro-guard.js') },
    { path: 'taxonomy', match: 'exact', handler: () => import('./_handlers/taxonomy.js') },
    { path: 'territory/postal', match: 'exact', handler: () => import('./_handlers/territory.js') },   // R46 / P07: postal code → communes, QPV (official references)
    { path: 'territory/qpv', match: 'exact', handler: () => import('./_handlers/territory.js') },
    { path: 'pdf', match: 'prefix', handler: () => import('./_handlers/pdf.js') },
    { path: 'contact', match: 'exact', handler: () => import('./_handlers/contact.js') },
    { path: 'support', match: 'exact', handler: () => import('./_handlers/support.js') },
    { path: 'social-referrals/receipt', match: 'exact', handler: () => import('./_handlers/public/referral-receipt.js') },   // R12.1 D1-§11B-18: public check of a referral receipt (closed: citizen.referral_receipts)
    { path: 'institution/', match: 'prefix', handler: () => import('./_handlers/institution.js') },

    // --- Auth (Admin) ---
    { path: 'auth/login', match: 'exact', handler: () => import('./_handlers/auth/login.js') },
    { path: 'auth/signup', match: 'exact', handler: () => import('./_handlers/auth/signup.js') },
    { path: 'auth/logout', match: 'exact', handler: () => import('./_handlers/auth/logout.js') },
    { path: 'auth/sessions', match: 'exact', handler: () => import('./_handlers/auth/sessions.js') },   // R12.2 D4-§19-02: my sessions (summary, end the other sessions)
    { path: 'auth/me', match: 'exact', handler: () => import('./_handlers/auth/me.js') },
    { path: 'auth/verify-email', match: 'exact', handler: () => import('./_handlers/auth/verify-email.js') },
    { path: 'auth/resend-verification', match: 'exact', handler: () => import('./_handlers/auth/resend-verification.js') },
    { path: 'auth/forgot-password', match: 'exact', handler: () => import('./_handlers/auth/forgot-password.js') },
    { path: 'auth/reset-password', match: 'exact', handler: () => import('./_handlers/auth/reset-password.js') },
    { path: 'auth/recovery-object', match: 'exact', handler: () => import('./_handlers/auth/recovery-object.js') },   // B11-A: « Ce n'est pas moi » (objection to an assisted recovery)
    { path: 'auth/delete-account', match: 'exact', handler: () => import('./_handlers/auth/delete-account.js') },
    { path: 'auth/franceconnect', match: 'prefix', handler: () => import('./_handlers/auth/franceconnect.js') },   // R46 / N08: FranceConnect OIDC adapter (not live)
    { path: 'auth/export-data', match: 'exact', handler: () => import('./_handlers/auth/export-data.js') },

    // --- Pro Module ---
    { path: 'pro/auth/login', match: 'exact', handler: () => import('./_handlers/pro/auth/login.js') },
    { path: 'pro/auth/mfa-verify', match: 'exact', handler: () => import('./_handlers/pro/auth/mfa-verify.js') },
    { path: 'pro/auth/register', match: 'exact', handler: () => import('./_handlers/pro/auth/register.js') },
    { path: 'pro/auth/forgot-password', match: 'exact', handler: () => import('./_handlers/pro/auth/forgot-password.js') },
    { path: 'pro/auth/reset-password', match: 'exact', handler: () => import('./_handlers/pro/auth/reset-password.js') },
    { path: 'pro/auth/register-invite', match: 'exact', handler: () => import('./_handlers/pro/auth/register-invite.js') },
    { path: 'pro/auth/refresh', match: 'exact', handler: () => import('./_handlers/pro/auth/refresh.js') },
    { path: 'pro/auth/logout', match: 'exact', handler: () => import('./_handlers/pro/auth/logout.js') },   // PKG-11 audit: server-side pro logout
    { path: 'pro/auth/proconnect', match: 'prefix', handler: () => import('./_handlers/pro/auth/proconnect.js') },   // R46 / N09: ProConnect for existing invited accounts (DISCONNECTED until configured)
    { path: 'pro/me', match: 'exact', handler: () => import('./_handlers/pro/me.js') },
    { path: 'pro/profile', match: 'exact', handler: () => import('./_handlers/pro/profile.js') },   // R47: a professional's public display name and title (self / structure administrator)
    { path: 'pro/mfa-setup', match: 'exact', handler: () => import('./_handlers/pro/mfa-setup.js') },
    { path: 'pro/mfa-enrolment', match: 'exact', handler: () => import('./_handlers/pro/mfa-enrolment.js') },   // R42-A08: redeem an MFA enrolment invitation
    { path: 'pro/mfa-invitation', match: 'exact', handler: () => import('./_handlers/pro/mfa-invitation.js') },   // R42-A08: an administrator issues one
    { path: 'pro/slots', match: 'exact', handler: () => import('./_handlers/pro/slots.js') },
    { path: 'pro/availability', match: 'exact', handler: () => import('./_handlers/pro/availability.js') },
    { path: 'pro/timeoff', match: 'exact', handler: () => import('./_handlers/pro/timeoff.js') },
    { path: 'pro/rdv/settings', match: 'exact', handler: () => import('./_handlers/pro/rdv-settings.js') },
    { path: 'pro/rdv/hours', match: 'exact', handler: () => import('./_handlers/pro/rdv-hours.js') },
    { path: 'pro/rdv/allocation', match: 'exact', handler: () => import('./_handlers/pro/rdv-allocation.js') },   // R11 phase D: request actions, why-panel, exception queue, waiting-list offers, resources, indicators
    { path: 'pro/rdv/external-booking', match: 'exact', handler: () => import('./_handlers/pro/external-booking.js') },   // G14 release 3: « appointments on our own system » (PENDING until reviewed)   // R42-CDGG: a professional's own working hours and exceptions
    { path: 'pro/outlook/availability', match: 'exact', handler: () => import('./_handlers/pro/outlook-availability.js') },
    { path: 'pro/team', match: 'exact', handler: () => import('./_handlers/pro/team.js') },
    { path: 'pro/workspace', match: 'exact', handler: () => import('./_handlers/pro/workspace.js') },   // R11-P: composed workspace + saved preferences (pro.workspace_v2)
    { path: 'pro/org', match: 'exact', handler: () => import('./_handlers/pro/org.js') },   // R11-P: units, memberships, functions, templates, readiness (pro.workspace_v2)
    { path: 'pro/reception', match: 'exact', handler: () => import('./_handlers/pro/reception.js') },   // R11-X M02: walk-in reception (pro.reception)
    { path: 'pro/collective', match: 'exact', handler: () => import('./_handlers/pro/collective.js') },   // R11-X M03: collective actions (pro.collective_actions)
    { path: 'pro/case-review', match: 'exact', handler: () => import('./_handlers/pro/case-review.js') },   // R11-X §7.5 / §7.6: synthesis meetings, supervision (pro.case_management)
    { path: 'pro/resources', match: 'exact', handler: () => import('./_handlers/pro/resources.js') },   // R11-X §7.8 / §7.9: resource centre, directory (pro.resource_centre)
    { path: 'pro/relations', match: 'exact', handler: () => import('./_handlers/pro/relations.js') },   // R11-X M01: the person's representation known to this structure (case record)
    { path: 'pro/team/stats', match: 'exact', handler: () => import('./_handlers/pro/team-stats.js') },
    { path: 'pro/regional-stats', match: 'exact', handler: () => import('./_handlers/pro/regional-stats.js') },
    { path: 'pro/invite', match: 'exact', handler: () => import('./_handlers/pro/invite.js') },
    { path: 'pro/resend-invite', match: 'exact', handler: () => import('./_handlers/pro/resend-invite.js') },
    { path: 'pro/dossier', match: 'exact', handler: () => import('./_handlers/pro/dossier.js') },
    { path: 'pro/hds-ticket', match: 'exact', handler: () => import('./_handlers/pro/hds-ticket.js') },   // G14-R4: single-use professional ticket for the HDS service
    { path: 'pro/notifications/unread-count', match: 'exact', handler: () => import('./_handlers/pro/notifications/unread-count.js') },
    { path: 'pro/notifications', match: 'exact', handler: () => import('./_handlers/pro/notifications.js') },
    { path: 'pro/audit', match: 'exact', handler: () => import('./_handlers/pro/audit.js') },   // A26: the ONE organisation audit trail (AuditLog); pro/audit/list read ProAuditLog, which no code writes
    { path: 'pro/assist-code', match: 'exact', handler: () => import('./_handlers/pro/assist-code.js') },   // G14-AID: one-time helper code of an active ADA Pro member with MFA
    { path: 'pro/reports', match: 'exact', handler: () => import('./_handlers/pro/reports.js') },
    { path: 'pro/pilotage', match: 'exact', handler: () => import('./_handlers/pro/pilotage.js') },   // R11-M: organisation pilotage, own caseload, ABS export (pro.outcome_measurement)
    { path: 'pro/legal-basis', match: 'exact', handler: () => import('./_handlers/pro/legal-basis.js') },   // R12: the structure's legal-basis declarations (Pilotage, Sélections)
    { path: 'pro/structure-terms', match: 'exact', handler: () => import('./_handlers/pro/structure-terms.js') },   // R12: the structure's acceptance of the conditions-structures version in force (role-3 clauses)
    { path: 'pro/intelligence', match: 'exact', handler: () => import('./_handlers/pro/intelligence.js') },   // R11-E2: ADA Intelligence for professionals (LAB only)
    { path: 'pro/dossier/redeem', match: 'exact', handler: () => import('./_handlers/pro/dossier/redeem.js') },
    { path: 'pro/dossier/upload-secure', match: 'exact', handler: () => import('./_handlers/pro/dossier/upload-secure.js') },
    { path: 'pro/dossier/export', match: 'exact', handler: () => import('./_handlers/pro/dossier/export.js') },
    { path: 'pro/dossier/views', match: 'exact', handler: () => import('./_handlers/pro/dossier/views.js') },
    { path: 'pro/consent', match: 'exact', handler: () => import('./_handlers/pro/consent.js') },
    { path: 'pro/dossier-synthesis', match: 'exact', handler: () => import('./_handlers/pro/dossier-synthesis.js') },
    { path: 'pro/attestation-data', match: 'exact', handler: () => import('./_handlers/pro/attestation-data.js') },
    { path: 'pro/interop-siao', match: 'exact', handler: () => import('./_handlers/pro/interop-siao.js') },
    { path: 'pro/system-maintenance', match: 'exact', handler: () => import('./_handlers/pro/system-maintenance.js') },
    { path: 'pro/agent-discovery', match: 'exact', handler: () => import('./_handlers/pro/agent-discovery.js') },
    { path: 'pro/agent-scheduler', match: 'exact', handler: () => import('./_handlers/pro/agent-scheduler.js') },
    { path: 'pro/health-check', match: 'exact', handler: () => import('./_handlers/pro/health-check.js') },
    { path: 'pro/outlook', match: 'exact', handler: () => import('./_handlers/pro/outlook.js') },
    { path: 'pro/appointments', match: 'exact', handler: () => import('./_handlers/pro/appointments.js') },
    { path: 'pro/services', match: 'exact', handler: () => import('./_handlers/pro/services.js') },
    // Full pro messaging (list + thread + send). Replaced by an exact list-only route by mistake; restored as a prefix route.
    { path: 'pro/messages', match: 'exact', handler: () => import('./_handlers/pro/messages.js') },
    { path: 'pro/messages/conversations', match: 'prefix', handler: () => import('./_handlers/pro/messages-conversations.js') },
    { path: 'pro/appointments/cancel', match: 'exact', handler: () => import('./_handlers/pro/appointments/cancel.js') },
    { path: 'pro/appointments/reschedule', match: 'exact', handler: () => import('./_handlers/pro/appointments/reschedule.js') },   // R47: the structure moves an appointment
    { path: 'pro/appointments/visio', match: 'exact', handler: () => import('./_handlers/pro/appointments/visio.js') },
    { path: 'pro/appointments/ics', match: 'exact', handler: () => import('./_handlers/pro/appointments/ics.js') },
    { path: 'pro/cases', match: 'exact', handler: () => import('./_handlers/pro/cases.js') },
    { path: 'pro/casework', match: 'exact', handler: () => import('./_handlers/pro/casework.js') },   // R11 phase B: intake, episodes, plan, tasks, caseload, desk (pro.case_management)
    { path: 'pro/case-documents', match: 'exact', handler: () => import('./_handlers/pro/case-documents.js') },   // R11 phase C: trames, individual documents, sharing, native acknowledgement (pro.case_management)
    { path: 'pro/referrals', match: 'exact', handler: () => import('./_handlers/pro/referrals.js') },
    { path: 'pro/social-referrals', match: 'exact', handler: () => import('./_handlers/pro/social-referrals.js') },   // G14-PS: social referral (non-HDS, closed: pro.referrals_social)
    { path: 'pro/selections', match: 'exact', handler: () => import('./_handlers/pro/orientation-baskets.js') },   // R18 (R31): orientation baskets
    { path: 'pro/structure', match: 'exact', handler: () => import('./_handlers/pro/structure.js') },
    { path: 'pro/employment', match: 'exact', handler: () => import('./_handlers/pro/employment.js') },   // X05 (expansion): an employer's job listings (STRUCTURE_ADMIN of a verified organization, closed: community.employment)
    // Citizen messaging (list / thread / send / from-appointment) — route lost in the 2026-03-14 cleanup.
    { path: 'messages', match: 'prefix', handler: () => import('./_handlers/messages.js') },
    { path: 'tts', match: 'exact', handler: () => import('./_handlers/tts.js') },

    // --- Public Content ---
    { path: 'public/dossier-revoke', match: 'exact', handler: () => import('./_handlers/public/dossier-revoke.js') },
    { path: 'public/dossier-grants', match: 'exact', handler: () => import('./_handlers/public/dossier-grants.js') },
    { path: 'public/passport', match: 'exact', handler: () => import('./_handlers/public/passport.js') },
    { path: 'public/sms-notify', match: 'exact', handler: () => import('./_handlers/public/sms-notify.js') },
    { path: 'public/falc/summarize', match: 'exact', handler: () => import('./_handlers/public/falc/summarize.js') },
    { path: 'public/assistant/orient', match: 'exact', handler: () => import('./_handlers/public/assistant/orient.js') },
    { path: 'public/suggest-structure', match: 'exact', handler: () => import('./_handlers/public/suggest-structure.js') },

    // --- Core Data ---
    { path: 'aides', match: 'prefix', handler: () => import('./_handlers/aides.js') },
    { path: 'aids', match: 'prefix', handler: () => import('./_handlers/aides.js') },
    { path: 'drees', match: 'prefix', handler: () => import('./_handlers/drees.js') },
    { path: 'search-pro', match: 'exact', handler: () => import('./_handlers/search-pro.js') },
    { path: 'search', match: 'exact', handler: () => import('./_handlers/search.js') },
    { path: 'structures', match: 'prefix', handler: () => import('./_handlers/structures.js') },
    { path: 'demarches', match: 'prefix', handler: () => import('./_handlers/demarches.js') },
    { path: 'actualites', match: 'prefix', handler: () => import('./_handlers/actualites.js') },
    { path: 'guides', match: 'prefix', handler: () => import('./_handlers/guides.js') },
    { path: 'translations', match: 'prefix', handler: () => import('./_handlers/translations.js') },   // R32: verified-content translations (read-only)
    { path: 'tools', match: 'prefix', handler: () => import('./_handlers/tools.js') },
    { path: 'dispositifs', match: 'prefix', handler: () => import('./_handlers/dispositifs/index.js') },
    { path: 'ressources', match: 'prefix', handler: () => import('./_handlers/ressources.js') },
    { path: 'events', match: 'prefix', handler: () => import('./_handlers/events.js') },   // X04 (expansion): published academy pages and events (closed: community.events)
    { path: 'testimonials', match: 'exact', handler: () => import('./_handlers/testimonials.js') },   // X02 (expansion): published testimonials (closed: community.testimonials)
    { path: 'stories', match: 'exact', handler: () => import('./_handlers/stories.js') },   // X01 (expansion): published community stories (closed: community.stories)
    { path: 'employment', match: 'exact', handler: () => import('./_handlers/employment.js') },   // X05 (expansion): published job listings of verified employers (closed: community.employment)
    { path: 'notices', match: 'exact', handler: () => import('./_handlers/notices.js') },   // G14 / DSA art. 16: account-free notices and notifier appeals (open only with a content capability; surface « notices »)
    { path: 'reports', match: 'prefix', handler: () => import('./_handlers/reports.js') },
    { path: 'feedback', match: 'exact', handler: () => import('./_handlers/feedback.js') },
    { path: 'glossaire', match: 'exact', handler: () => import('./_handlers/glossaire.js') },
    { path: 'rdv', match: 'prefix', handler: () => import('./_handlers/rdv.js') },

    // --- Assistant (AI) ---
    { path: 'assistant/chat', match: 'exact', handler: () => import('./_handlers/assistant/chat.js') },
    { path: 'assistant/recommendations', match: 'exact', handler: () => import('./_handlers/assistant/recommendations.js') },

    // --- Diagnostic (OpenFisca) ---
    { path: 'diagnostic', match: 'prefix', handler: () => import('./_handlers/diagnostic.js') },

    // --- Cron ---
    { path: 'cron/pipeline', match: 'exact', handler: () => import('./_handlers/cron/pipeline.js') },
    { path: 'cron/actualites', match: 'exact', handler: () => import('./_handlers/cron/actualites.js') },
    { path: 'cron/review-queue/scan', match: 'exact', handler: () => import('./_handlers/cron/review-queue-scan.js') },
    { path: 'cron/hive-scan', match: 'exact', handler: () => import('./_handlers/cron/hive-scan.js') },
    { path: 'cron/ingest-structures', match: 'exact', handler: () => import('./_handlers/cron/ingest-structures.js') },
    { path: 'cron/ingest-aids', match: 'exact', handler: () => import('./_handlers/cron/ingest-aids.js') },
    { path: 'cron/link-check', match: 'exact', handler: () => import('./_handlers/cron/link-check.js') },
    { path: 'cron/observatory-freeze', match: 'exact', handler: () => import('./_handlers/cron/observatory-freeze.js') },   // C8: frozen closed quarters (drizzle/0052)
    { path: 'cron/veille', match: 'exact', handler: () => import('./_handlers/cron/veille.js') },   // automatic verification chain (owner decision 2026-10-25)
    { path: 'cron/rdv-reminder', match: 'exact', handler: () => import('./_handlers/cron/rdv-reminder.js') },
    { path: 'cron/referral-timeouts', match: 'exact', handler: () => import('./_handlers/cron/referral-timeouts.js') },
    { path: 'cron/partner-outbox', match: 'exact', handler: () => import('./_handlers/cron/partner-outbox.js') },   // FA-D7: not scheduled; skipped while the capability is closed
    { path: 'cron/parcours-reminder', match: 'exact', handler: () => import('./_handlers/cron/parcours-reminder.js') },
    { path: 'cron/ingest-demarches', match: 'exact', handler: () => import('./_handlers/cron/ingest-demarches.js') },
    { path: 'cron/ingest-annuaire', match: 'exact', handler: () => import('./_handlers/cron/ingest-annuaire.js') },
    { path: 'cron/backup-db', match: 'exact', handler: () => import('./_handlers/cron/backup-db.js') },
    { path: 'cron/gdpr-purge', match: 'exact', handler: () => import('./_handlers/cron/gdpr-purge.js') },
    { path: 'cron/health-alert', match: 'exact', handler: () => import('./_handlers/cron/health-alert.js') },

    // --- Admin ---
    { path: 'admin/inbox', match: 'exact', handler: () => import('./_handlers/admin/inbox.js') },
    { path: 'admin/actions', match: 'exact', handler: () => import('./_handlers/admin/actions.js') },
    { path: 'admin/runs', match: 'exact', handler: () => import('./_handlers/admin/runs.js') },
    { path: 'admin/cron-runs', match: 'prefix', handler: () => import('./_handlers/admin/cron-runs.js') },
    { path: 'admin/partnerships', match: 'exact', handler: () => import('./_handlers/admin/partnerships.js') },
    { path: 'admin/link-checks', match: 'exact', handler: () => import('./_handlers/admin/link-checks.js') },
    { path: 'admin/validate-publication', match: 'exact', handler: () => import('./_handlers/admin/validate-publication.js') },
    { path: 'admin/content-verification', match: 'exact', handler: () => import('./_handlers/admin/content-verification.js') },
    { path: 'admin/news-editorial', match: 'exact', handler: () => import('./_handlers/admin/news-editorial.js') },   // Actualités v2: ADA articles (MFA writes)
    { path: 'admin/resources', match: 'exact', handler: () => import('./_handlers/admin/resources.js') },   // C12: /ressources documents (MFA writes, ledger, needs 0050)
    { path: 'admin/events', match: 'exact', handler: () => import('./_handlers/admin/events.js') },   // X04 (expansion): academy / events editorial (MFA writes, closed: community.events)
    { path: 'admin/testimonials', match: 'exact', handler: () => import('./_handlers/admin/testimonials.js') },   // X02 (expansion): moderation queue (MFA reads and writes, closed: community.testimonials)
    { path: 'admin/stories', match: 'exact', handler: () => import('./_handlers/admin/stories.js') },   // X01 (expansion): story moderation queue (MFA reads and writes, closed: community.stories)
    { path: 'admin/employment', match: 'exact', handler: () => import('./_handlers/admin/employment.js') },   // X05 (expansion): job listing moderation (MFA reads and writes, closed: community.employment)
    { path: 'admin/entraide', match: 'exact', handler: () => import('./_handlers/admin/entraide.js') },   // X03 (expansion): Entraide moderation (MFA reads and writes, closed: community.entraide — dedicated AIPD first)
    { path: 'admin/moderation', match: 'exact', handler: () => import('./_handlers/admin/moderation.js') },   // G14: named roles, notices, appeals, misuse measures, transparency (MFA)
    { path: 'admin/veille', match: 'exact', handler: () => import('./_handlers/admin/veille.js') },
    { path: 'admin/source-quality', match: 'exact', handler: () => import('./_handlers/admin/source-quality.js') },   // R11-E2: source-quality review items and the contradiction register   // the owner's digest of the automatic verification
    { path: 'admin/content', match: 'exact', handler: () => import('./_handlers/admin/content.js') },
    { path: 'admin/structure-proposals', match: 'exact', handler: () => import('./_handlers/admin/structure-proposals.js') },
    { path: 'admin/duplicates', match: 'exact', handler: () => import('./_handlers/admin/duplicates.js') },   // D13 duplicate register (owner LAB audit)
    { path: 'admin/dsr-review', match: 'exact', handler: () => import('./_handlers/admin/dsr-review.js') },
    { path: 'admin/dsr-erasure', match: 'exact', handler: () => import('./_handlers/admin/dsr-erasure.js') },
    { path: 'admin/org-closure', match: 'exact', handler: () => import('./_handlers/admin/org-closure.js') },
    { path: 'admin/processing-restrictions', match: 'exact', handler: () => import('./_handlers/admin/processing-restrictions.js') },
    { path: 'admin/mail-suppressions', match: 'exact', handler: () => import('./_handlers/admin/mail-suppressions.js') },   // R44-MAIL: MFA + elevation, reason, audited
    { path: 'admin/guardianships', match: 'exact', handler: () => import('./_handlers/admin/guardianships.js') },   // R46 / C05: the verifier records the strong check of a guardian link
    { path: 'admin/legal-protection', match: 'exact', handler: () => import('./_handlers/admin/legal-protection.js') },   // G14-R3G: the administrator verifies a declared court measure
    { path: 'admin/external-booking', match: 'exact', handler: () => import('./_handlers/admin/external-booking.js') },   // G14 release 3: review of the places' own booking pages (MFA for a decision)
    { path: 'admin/service-sensitivity', match: 'exact', handler: () => import('./_handlers/admin/service-sensitivity.js') },   // R45 ENG-LR-2: MFA + elevation, reason, audited
    { path: 'admin/organizations', match: 'exact', handler: () => import('./_handlers/admin/organizations.js') },
    { path: 'admin/ws2-queue', match: 'exact', handler: () => import('./_handlers/admin/ws2-queue.js') },
    { path: 'admin/login', match: 'exact', handler: () => import('./_handlers/admin/login.js') },
    { path: 'admin/elevation', match: 'exact', handler: () => import('./_handlers/admin/elevation.js') },
    { path: 'admin/sessions', match: 'exact', handler: () => import('./_handlers/admin/sessions.js') },   // PKG-11 / ADM-10 session revocation + audit
    { path: 'admin/content-versions', match: 'exact', handler: () => import('./_handlers/admin/content-versions.js') },
    { path: 'admin/audit-log', match: 'exact', handler: () => import('./_handlers/admin/audit-log.js') },
    { path: 'admin/platform', match: 'exact', handler: () => import('./_handlers/admin/platform.js') },
    { path: 'admin/provider-status', match: 'exact', handler: () => import('./_handlers/admin/provider-status.js') },   // R46 / N10: env presence only
    { path: 'admin/ops-overview', match: 'exact', handler: () => import('./_handlers/admin/ops-overview.js') },   // R11-F / D4 § 8: read-only overview (MFA)
    { path: 'admin/security-signals', match: 'exact', handler: () => import('./_handlers/admin/security-signals.js') },   // R46 / Q07
    { path: 'admin/privacy', match: 'exact', handler: () => import('./_handlers/admin/privacy.js') },
    { path: 'admin/support', match: 'exact', handler: () => import('./_handlers/admin/support.js') },
    { path: 'admin/request-deadlines', match: 'exact', handler: () => import('./_handlers/admin/request-deadlines.js') },   // R12 S2: deadlines, art. 12(3) extension, absence (MFA)
    { path: 'admin/data-quality', match: 'exact', handler: () => import('./_handlers/admin/data-quality.js') },
    { path: 'admin/institutions', match: 'exact', handler: () => import('./_handlers/admin/institutions.js') },
    { path: 'admin/funding', match: 'exact', handler: () => import('./_handlers/admin/funding.js') },   // P27 (R31): funding-application workspace
    { path: 'admin/pilot', match: 'exact', handler: () => import('./_handlers/admin/pilot.js') },   // Q14 (R31): pilot measures
    { path: 'admin/falc', match: 'exact', handler: () => import('./_handlers/admin/falc.js') },
    { path: 'admin/ai-oversight', match: 'exact', handler: () => import('./_handlers/admin/ai-oversight.js') },
    { path: 'citizen/profile', match: 'exact', handler: () => import('./_handlers/citizen/profile.js') },
    { path: 'citizen/age-declaration', match: 'exact', handler: () => import('./_handlers/citizen/age-declaration.js') },   // R42-A07: adult statement (no birth date)
    // launch-readiness item 66: rectification of the contact data (e-mail with a confirmation link to the new address, phone)
    { path: 'citizen/email-change', match: 'exact', handler: () => import('./_handlers/citizen/email-change.js') },
    { path: 'citizen/email-change-confirm', match: 'exact', handler: () => import('./_handlers/citizen/email-change-confirm.js') },
    { path: 'citizen/phone', match: 'exact', handler: () => import('./_handlers/citizen/phone.js') },
    { path: 'citizen/household', match: 'exact', handler: () => import('./_handlers/citizen/household.js') },
    { path: 'citizen/guardians', match: 'exact', handler: () => import('./_handlers/citizen/guardians.js') },   // C05 (R30): minor ↔ legal guardian link
    { path: 'citizen/preferences', match: 'exact', handler: () => import('./_handlers/citizen/preferences.js') },
    { path: 'citizen/push', match: 'exact', handler: () => import('./_handlers/citizen/push.js') },   // R11 / N04: notifications on this device (Web Push)
    { path: 'citizen/telegram', match: 'exact', handler: () => import('./_handlers/citizen/telegram.js') },   // TG: optional Telegram reminders (citizen.telegram, closed by default)
    { path: 'citizen/shares', match: 'exact', handler: () => import('./_handlers/citizen/shares.js') },
    { path: 'citizen/parcours', match: 'exact', handler: () => import('./_handlers/citizen/parcours.js') },
    { path: 'citizen/favorites', match: 'exact', handler: () => import('./_handlers/citizen/favorites.js') },
    { path: 'citizen/saved-results', match: 'exact', handler: () => import('./_handlers/citizen/saved-results.js') },   // R13 A12: diagnostic leads -> favourites (closed: citizen.saved_diagnostic)
    { path: 'citizen/history', match: 'exact', handler: () => import('./_handlers/citizen/history.js') },
    { path: 'citizen/coffre', match: 'exact', handler: () => import('./_handlers/citizen/coffre.js') },
    { path: 'citizen/hds-ticket', match: 'exact', handler: () => import('./_handlers/citizen/hds-ticket.js') },   // G14-R3: single-use ticket for the HDS service
    { path: 'citizen/notifications', match: 'exact', handler: () => import('./_handlers/citizen/notifications.js') },   // R46 / N03: in-app notifications (derived, no content)
    { path: 'citizen/events', match: 'exact', handler: () => import('./_handlers/citizen/events.js') },   // X04 (expansion): my event registrations (adult, closed: community.events)
    { path: 'citizen/testimonials', match: 'exact', handler: () => import('./_handlers/citizen/testimonials.js') },   // X02 (expansion): my testimonials, withdrawal, reports (closed: community.testimonials)
    { path: 'citizen/entraide', match: 'exact', handler: () => import('./_handlers/citizen/entraide.js') },   // X03 (expansion): Entraide member side (adult, closed: community.entraide — dedicated AIPD first)
    { path: 'citizen/stories', match: 'exact', handler: () => import('./_handlers/citizen/stories.js') },   // X01 (expansion): my pseudonym and stories, withdrawal, reports (closed: community.stories)
    { path: 'citizen/moderation', match: 'exact', handler: () => import('./_handlers/citizen/moderation.js') },   // G14 / DSA art. 17, 20: my moderation decisions and appeals
    { path: 'citizen/espace', match: 'exact', handler: () => import('./_handlers/citizen/espace.js') },
    { path: 'citizen/dossier', match: 'exact', handler: () => import('./_handlers/citizen/dossier.js') },
    { path: 'citizen/delegations', match: 'exact', handler: () => import('./_handlers/citizen/delegations.js') },
    { path: 'citizen/assist', match: 'exact', handler: () => import('./_handlers/citizen/assist.js') },   // G14-AID: « mode accompagnant » next to the person (start, end, history)
    { path: 'citizen/legal-protection', match: 'exact', handler: () => import('./_handlers/citizen/legal-protection.js') },   // G14-R3G: representative of a protected adult
    { path: 'citizen/relations', match: 'exact', handler: () => import('./_handlers/citizen/relations.js') },   // R11-X M01 / §18: « Mes proches et mes représentants »
    { path: 'citizen/reception-code', match: 'exact', handler: () => import('./_handlers/citizen/reception-code.js') },   // R11-X M02: one-time code to link a walk-in visit
    { path: 'citizen/referrals', match: 'exact', handler: () => import('./_handlers/citizen/referrals.js') },
    { path: 'citizen/accompaniments', match: 'exact', handler: () => import('./_handlers/citizen/accompaniments.js') },   // R11 phase B: « Mes accompagnements » (pro.case_management)
    { path: 'citizen/case-documents', match: 'exact', handler: () => import('./_handlers/citizen/case-documents.js') },   // R11 phase C: documents shared with me, acknowledgements (pro.case_management)
    { path: 'citizen/social-referrals', match: 'exact', handler: () => import('./_handlers/citizen/social-referrals.js') },   // G14-PS: « Mes orientations sociales » (closed: pro.referrals_social)
    { path: 'citizen/restriction', match: 'exact', handler: () => import('./_handlers/citizen/restriction.js') },
    { path: 'admin/review-queue', match: 'prefix', handler: () => import('./_handlers/admin/review-queue.js') },
    { path: 'admin/stats', match: 'exact', handler: () => import('./_handlers/admin/stats.js') },
    { path: 'admin/national-stats', match: 'exact', handler: () => import('./_handlers/admin/national-stats.js') },
    { path: 'admin/features', match: 'exact', handler: () => import('./_handlers/admin/features.js') },
    { path: 'admin/rag-health', match: 'exact', handler: () => import('./_handlers/admin/rag-health.js') },
    { path: 'admin/conversations', match: 'exact', handler: () => import('./_handlers/admin/conversations.js') },
    { path: 'admin/analytics', match: 'exact', handler: () => import('./_handlers/admin/analytics.js') },
    { path: 'admin/audience', match: 'exact', handler: () => import('./_handlers/admin/audience.js') },   // A18: audience counters by day / route / language, k ≥ 5 (MFA; public.audience_measurement)
    { path: 'admin/hive-repair', match: 'exact', handler: () => import('./_handlers/admin/hive-repair.js') },
    { path: 'admin/bulk-repair', match: 'exact', handler: () => import('./_handlers/admin/bulk-repair.js') },
    { path: 'admin/mfa-setup', match: 'exact', handler: () => import('./_handlers/admin/mfa-setup.js') },
    { path: 'admin/mfa-verify', match: 'exact', handler: () => import('./_handlers/admin/mfa-verify.js') },
    { path: 'admin/mfa-recovery-codes', match: 'exact', handler: () => import('./_handlers/admin/mfa-recovery-codes.js') },   // R11 / B11 part B: sealed-kit codes (MFA + fresh code)
    { path: 'admin/ai-metrics', match: 'exact', handler: () => import('./_handlers/admin/ai-metrics.js') },
    { path: 'admin/alerts', match: 'exact', handler: () => import('./_handlers/admin/alerts.js') },
    { path: 'admin/logs', match: 'exact', handler: () => import('./_handlers/admin/logs.js') },
    { path: 'admin/dashboard', match: 'exact', handler: () => import('./_handlers/admin/dashboard.js') },
    { path: 'admin/orchestrator', match: 'exact', handler: () => import('./_handlers/admin/orchestrator.js') },

    // --- Share ---
    // PUB-6: the byte-pinned create.js, behind a per-address rate limit
    { path: 'share/create', match: 'exact', handler: () => Promise.all([import('./_handlers/share/create.js'), import('./_utils/share-create-limit.js')]).then(([m, l]) => ({ default: l.withShareCreateLimit(m.default) })) },
    { path: 'share/get', match: 'exact', handler: () => import('./_handlers/share/get.js') },
    { path: 'share/thread', match: 'exact', handler: () => import('./_handlers/share/thread.js') },

    // --- Assistant ---
    { path: 'assistant/feedback', match: 'exact', handler: () => import('./_handlers/assistant/feedback.js') },

    // --- Phase 2: E2EE Messaging & Outlook ---
    { path: 'secure-messages', match: 'exact', handler: () => import('./_handlers/secure-messages.js') },
    { path: 'auth/callback/outlook', match: 'exact', handler: () => import('./_handlers/auth/outlook-callback.js') },

    // --- Documentation ---
    { path: 'docs/openapi.json', match: 'exact', handler: () => import('./_handlers/openapi.js') },
];

/**
 * R45 / ENG-LR-6: every route passes the capability gate (api/_utils/capabilities.js) before its handler runs — out-of-AIPD capabilities stay closed in
 * production, preview and the restricted beta, whatever the beta flag says later. The gate is a no-op for a route of no capability.
 * @type {Route[]}
 */
// G14-AID: then the assisted-session gate (api/_utils/assist-gate.js): a session in « mode accompagnant » reaches only the areas the person opened to the helper
// R13 security test (finding P2): then the input guard (api/_utils/input-guard.js) — a NUL character is refused 400 before the handler, never sent to PostgreSQL
export const routes = routeTable.map((r) => gateRoute(assistGateRoute(inputGuardRoute(r))));
