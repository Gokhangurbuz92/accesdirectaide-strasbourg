/**
 * Restricted public beta (owner directive 29/10/2026): with ADA_PUBLIC_BETA_RESTRICTED=1 the API serves ONLY the public, read-only information routes.
 * Accounts (citizen, professional, institution, administration), appointments, case files, uploads, sharing, messaging, contact forms, the assistant and
 * every cron are refused server-side, so no personal data can be collected while the legal, hosting and operational acceptance is pending.
 * This is an allowlist: a route that is not listed here is refused.
 */
import { isCspReportRequest } from './csp-reporting.js';
import { PUBLIC_INDICATORS_PATH, publicIndicatorsOpen } from '../lib/public-indicators.js';
import { OBSERVATOIRE_PATH, SIGNAL_PATH, observatoireOpen, signalRecorded } from '../lib/demand-signals.js';

const EXACT = new Set([
  'health', 'health/live', 'health/ready', 'healthz', 'status',
  'robots.txt', 'robots', 'sitemap.xml', 'sitemap',
  // A-4: « search-pro » left the allowlist with its only page (/trouver-aide, an unlinked duplicate of /besoins + /recherche + /structures, now a redirect)
  'public/page', 'taxonomy', 'search', 'glossaire',
  // R46 / P07: official reference lookups (La Poste postal codes, ANCT QPV list) — GET only, no record, nothing written or logged
  'territory/postal', 'territory/qpv',
  // read by the shell on every page: answers « not signed in » and creates nothing
  'auth/me',
  // G3 (19/11/2026, founder directive « safe public openings »): the API description — during the beta the handler serves ONLY the public subset
  // (api/lib/openapi-public.js: operations this gate opens to an anonymous visitor; never admin/cron/monitor/pro/institution, never a secured operation)
  'docs/openapi.json',
  // G13 (admin observability): the deep check — the handler (api/_handlers/health-deep.js) answers 401 to anyone who is neither a named administrator nor
  // the cron secret BEFORE probing the database, cache, storage or scheduled jobs; GET / HEAD only (405 otherwise). Without it, the admin Observabilité
  // page read 503 PUBLIC_BETA_RESTRICTED in Production.
  'health/deep',
]);
// R32: « translations » serves the checked translations of the same public records (read-only, same D-5 rule)
// R36: « pdf/aides », « pdf/demarches » = the PDF of a published aide or démarche (api/_handlers/pdf.js: GET only, D-5 visible records only, writes nothing,
// rate-limited) — the same public information as its page; every other « pdf » or document path stays closed (documents surface)
const PREFIX = ['aides', 'aids', 'structures', 'demarches', 'actualites', 'guides', 'tools', 'dispositifs', 'ressources', 'translations', 'pdf/aides', 'pdf/demarches'];
const READ_METHODS = new Set(['GET', 'HEAD']);
// the citizen search takes its query in a POST body; it reads and writes nothing (no account, no history)
const READ_ONLY_POST = new Set(['search']);

const BETA_MESSAGE_READ_ONLY = 'Bêta publique : cette fonction n’est pas encore ouverte. Pendant la bêta, Accès Direct Aide permet seulement de consulter les aides, '
  + 'les démarches et les structures vérifiées ; aucun compte, rendez-vous ni document ne peut être créé.';
// V2 (security review D3): once personal accounts are open, the refusal of a still-closed function must not say « no account can be created »
const BETA_MESSAGE_ACCOUNTS = 'Bêta publique : cette fonction n’est pas encore ouverte. Pendant la bêta, Accès Direct Aide permet de consulter les aides, '
  + 'les démarches et les structures vérifiées et de créer un compte personnel ; les rendez-vous, les messages et les documents ne sont pas encore ouverts.';
// audit 09/12/2026 (§ 4.9): with « appointments » open too (Production since R12), the refusal must not say that appointments are closed (/api/status says
// « Les demandes de rendez-vous en ligne sont ouvertes »). French only: the API message is not shown as such — the screens translate by error code.
const BETA_MESSAGE_ACCOUNTS_APPOINTMENTS = 'Bêta publique : cette fonction n’est pas encore ouverte. Pendant la bêta, Accès Direct Aide permet de consulter les aides, '
  + 'les démarches et les structures vérifiées, de créer un compte personnel et de demander un rendez-vous en ligne ; les messages et les documents ne sont pas encore ouverts.';

/** R43-MAIL: the provider's delivery-event webhook, when switched on @param {string} method @param {string} path @param {Record<string, string | undefined>} [envVars] */
export function isMailEventsRequest(method, path, envVars = process.env) {
  return String(method || '').toUpperCase() === 'POST' && path === 'monitor/mail-events/mailjet'
    && ['1', 'true'].includes(String(envVars.MAILER_EVENTS_ENABLED || '').trim().toLowerCase());
}

/** R46 (N02): the provider's inbound-SMS webhook (STOP replies), only once it is configured @param {string} method @param {string} path @param {Record<string, string | undefined>} [envVars] */
export function isSmsInboundRequest(method, path, envVars = process.env) {
  return String(method || '').toUpperCase() === 'POST' && path === 'monitor/sms-inbound/twilio'
    && String(envVars.SMS_INBOUND_URL || '').startsWith('https://') && Boolean(envVars.TWILIO_AUTH_TOKEN);
}

/** TG: the Telegram bot webhook, only once the bot is configured (the handler still checks the capability, the table and the secret header) @param {string} method @param {string} path @param {Record<string, string | undefined>} [envVars] */
export function isTelegramWebhookRequest(method, path, envVars = process.env) {
  return String(method || '').toUpperCase() === 'POST' && path === 'monitor/telegram/webhook'
    && ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME', 'TELEGRAM_WEBHOOK_SECRET'].every((k) => String(envVars[k] || '').trim() !== '');
}

/** FA-D7: a partner's signed answer, only once partner adapters are configured (the capability gate and the signature still apply) @param {string} method @param {string} path @param {Record<string, string | undefined>} [envVars] */
export function isPartnerCallbackRequest(method, path, envVars = process.env) {
  return String(method || '').toUpperCase() === 'POST' && path === 'monitor/partner/referral-events' && String(envVars.ADA_PARTNER_ADAPTERS || '').trim() !== '';
}

/**
 * G8: the public indicators of the Observatoire (aggregates of the public catalogue, no personal data) — GET / HEAD on that exact path, only when
 * ADA_PUBLIC_INDICATORS=open (exact value; closed by default, the handler applies the same switch outside the beta).
 * @param {string} method @param {string} path @param {Record<string, string | undefined>} [envVars]
 */
export function isPublicIndicatorsRequest(method, path, envVars = process.env) {
  return READ_METHODS.has(String(method || '').toUpperCase()) && path === PUBLIC_INDICATORS_PATH && publicIndicatorsOpen(envVars);
}

/**
 * G14-OBS: the public observatoire (anonymous demand signals + supply map of the public directory, aggregates only) — GET / HEAD on that exact path, only
 * when ADA_OBSERVATOIRE=open; and the opt-in situation counter — POST on that exact path, only when ADA_DEMAND_SIGNALS names « situation » (the handlers
 * apply the same switches outside the beta). @param {string} method @param {string} path @param {Record<string, string | undefined>} [envVars]
 */
export function isObservatoireRequest(method, path, envVars = process.env) {
  const m = String(method || '').toUpperCase();
  if (path === OBSERVATOIRE_PATH) return READ_METHODS.has(m) && observatoireOpen(envVars);
  if (path === SIGNAL_PATH) return m === 'POST' && signalRecorded('situation', envVars);
  return false;
}

/** @param {Record<string, string | undefined>} [envVars] */
export function isPublicBetaRestricted(envVars = process.env) {
  return ['1', 'true'].includes(String(envVars.ADA_PUBLIC_BETA_RESTRICTED || '').trim().toLowerCase());
}

/**
 * R35 (owner decision 02/11/2026, « connect and activate what is built, one capability at a time »): ADA_BETA_OPEN_SURFACES opens named surfaces while
 * the beta stays on for everything else, e.g. ADA_BETA_OPEN_SURFACES=appointments,communications. Fail-closed: unset = nothing opened, an unknown name
 * opens nothing, there is no wildcard (lifting the whole beta stays a separate, deliberate change of ADA_PUBLIC_BETA_RESTRICTED). An opened surface only
 * passes this gate: authentication, MFA, roles, organisation isolation, CSRF, consent and every per-feature approval (VIDEO_PRODUCTION_APPROVED,
 * GDPR_PURGE_ENABLED…) still apply to its routes. A route belongs to ONE surface (longest prefix wins); a route of no surface stays closed.
 */
export const SURFACES = {
  accounts: ['auth', 'citizen', 'login-pro-guard'],
  pro: ['pro'],
  institution: ['institution'],
  appointments: ['rdv', 'pro/slots', 'pro/availability', 'pro/timeoff', 'pro/rdv', 'pro/appointments', 'pro/outlook', 'auth/callback/outlook'],
  video: ['pro/appointments/visio'],
  // Release A / G-2 (07/11/2026): « pro/notifications » (the professional's OWN in-app notices and e-mail preferences, capability pro.account, inside the
  // AIPD) left this list: it follows « pro ». Kept here it needed « communications » — and so an EU object storage (release-preflight storage.configured) —
  // for a professional to see a notice, and failed silently (the console badge stayed at 0). Messaging itself (« pro/messages ») stays here.
  communications: ['messages', 'secure-messages', 'contact', 'support', 'feedback', 'reports', 'public/suggest-structure', 'public/sms-notify', 'assistant/feedback', 'pro/messages'],
  documents: ['citizen/coffre', 'citizen/hds-ticket', 'citizen/dossier', 'pro/dossier', 'share', 'public/dossier-revoke', 'public/dossier-grants', 'public/passport', 'download', 'pdf'],
  diagnostic: ['diagnostic', 'drees', 'assistant', 'public/falc', 'public/assistant', 'tts'],
  // G14-AI (owner 23/11/2026): the citizen assistant's question route alone (capability ai.citizen_assistant). A longer prefix than « assistant »: opening
  // « diagnostic » does not open it, and opening « assistant » opens nothing else (recommendations, FALC, orientation, feedback stay where they are).
  assistant: ['assistant/chat'],
  admin: ['admin'],
  // R40 / G2: « jobs » classifies the cron and monitor routes but can NOT be opened as a whole (NOT_OPENABLE below): it used to open every cron and monitor
  // route at once — the legacy importers and hive-scan (a cloud AI provider that is not approved) included. Jobs open one at a time (ADA_BETA_OPEN_JOBS).
  jobs: ['cron', 'monitor'],
  // X04 (expansion, 19/11/2026): academy pages and events — the public reading, the citizen registrations and the editorial administration. Opened by NO
  // deployment: it needs this name in ADA_BETA_OPEN_SURFACES AND « community.events » in ADA_CAPABILITIES_OPEN (outside the AIPD until its line is signed).
  // The citizen and administration routes are longer prefixes than « citizen » / « admin »: opening accounts or admin does not open them.
  events: ['events', 'citizen/events', 'admin/events'],
  // X02 (expansion, 19/11/2026): testimonials — the public reading, the person's submissions / withdrawals / reports and the moderation. Opened by NO
  // deployment: it needs this name in ADA_BETA_OPEN_SURFACES AND « community.testimonials » in ADA_CAPABILITIES_OPEN (outside the AIPD until its line is
  // signed). Longer prefixes than « citizen » / « admin »: opening accounts or admin does not open them.
  testimonials: ['testimonials', 'citizen/testimonials', 'admin/testimonials'],
  // X01 (expansion, 19/11/2026): community stories — the public reading, the person's pseudonym / stories / withdrawals / reports and the moderation. Opened
  // by NO deployment: it needs this name in ADA_BETA_OPEN_SURFACES AND « community.stories » in ADA_CAPABILITIES_OPEN (outside the AIPD until its line is
  // signed). Longer prefixes than « citizen » / « admin »: opening accounts or admin does not open them.
  stories: ['stories', 'citizen/stories', 'admin/stories'],
  // X05 (expansion, 19/11/2026): the inclusive job board — the public reading, an employer's listings (pro side) and the moderation. Opened by NO
  // deployment: it needs this name in ADA_BETA_OPEN_SURFACES AND « community.employment » in ADA_CAPABILITIES_OPEN (outside the AIPD until its line is
  // signed). Longer prefixes than « pro » / « admin »: opening pro or admin does not open them (and the employer side needs « pro » open to sign in).
  employment: ['employment', 'pro/employment', 'admin/employment'],
  // X03 (expansion, 19/11/2026): Entraide — the member side and the moderation. Opened by NO deployment: it needs this name in ADA_BETA_OPEN_SURFACES AND
  // « community.entraide » in ADA_CAPABILITIES_OPEN — and, before either, a DEDICATED AIPD signed by the controller (sensitive inference). Longer prefixes
  // than « citizen » / « admin »: opening accounts or admin does not open them. No public (anonymous) route exists.
  entraide: ['citizen/entraide', 'admin/entraide'],
  // G14 (22/11/2026): the account-free notice form of DSA art. 16 (and the notifier's appeal), and « my moderation decisions » (statements of reasons, art.
  // 17; appeals, art. 20) of a signed-in person. Opened by NO deployment: it needs this name in ADA_BETA_OPEN_SURFACES, and both handlers answer 503 unless a
  // content capability (testimonials, stories, employment, entraide) is open. Longer prefixes win: « citizen/moderation » belongs here, not to « accounts ».
  notices: ['notices', 'citizen/moderation'],
  // G14-PS (23/11/2026): the social referral (non-HDS) — the professional side and « Mes orientations sociales ». Opened by NO deployment: it needs this
  // name in ADA_BETA_OPEN_SURFACES AND « pro.referrals_social » in ADA_CAPABILITIES_OPEN (outside the AIPD until its line is signed). Longer prefixes than
  // « pro » / « citizen »: opening pro or accounts does not open them (signing in still needs « pro » / « accounts »).
  social_referrals: ['pro/social-referrals', 'citizen/social-referrals', 'social-referrals/receipt'],
  // A18 (09/12/2026): the first-party audience measurement — the page count (POST public/hit) and its administrator read side. Opened by NO deployment: it
  // needs this name in ADA_BETA_OPEN_SURFACES AND « public.audience_measurement » in ADA_CAPABILITIES_OPEN (outside the AIPD until its extension is
  // signed). A longer prefix than « admin »: opening admin does not open admin/audience. The browser sends nothing in the beta anyway (VITE flag).
  audience: ['public/hit', 'admin/audience'],
};
/** surfaces that ADA_BETA_OPEN_SURFACES never opens (R40 / G2) */
export const NOT_OPENABLE = Object.freeze(['jobs']);
const SURFACE_PREFIXES = Object.entries(SURFACES).flatMap(([name, list]) => list.map((prefix) => ({ name, prefix }))).sort((a, b) => b.prefix.length - a.prefix.length);

/** the surface a route belongs to, or null @param {string} path */
export function surfaceOf(path) {
  const p = String(path || '');
  return SURFACE_PREFIXES.find((x) => p === x.prefix || p.startsWith(`${x.prefix}/`))?.name || null;
}

/** the surfaces opened during the beta @param {Record<string, string | undefined>} [envVars] @returns {Set<string>} */
export function openSurfaces(envVars = process.env) {
  return new Set(String(envVars.ADA_BETA_OPEN_SURFACES || '').split(',').map((x) => x.trim().toLowerCase())
    .filter((x) => Object.prototype.hasOwnProperty.call(SURFACES, x) && !NOT_OPENABLE.includes(x)));
}

/**
 * R43 (opening-sequence review E1) — opening `pro` for an invited pilot must not open public self-registration of structures. `pro/auth/register` creates a
 * Structure AND its STRUCTURE_ADMIN for anyone; during the beta it stays closed even when `pro` is open, unless ADA_PRO_SELF_REGISTRATION=open (exact value,
 * default closed). The invited path (`pro/auth/register-invite`: an administrator's hashed, expiring invitation) is unaffected. The handler applies the same
 * switch in Production outside the beta (api/_handlers/pro/auth/register.js), so lifting the beta later does not reopen it silently.
 * @param {Record<string, string | undefined>} [envVars]
 */
export function proSelfRegistrationOpen(envVars = process.env) {
  return String(envVars.ADA_PRO_SELF_REGISTRATION || '').trim().toLowerCase() === 'open';
}
export const PRO_SELF_REGISTRATION_PATH = 'pro/auth/register';

/**
 * R43 (opening-sequence review E2) — the `accounts` surface opens in a NARROW scope by default: what an adult needs to book with the pilot and to exercise
 * their rights (sign-up, sign-in, e-mail verification, password reset, sign-out, account deletion, data export, profile, adult statement, contact-data
 * rectification, e-mail preferences, restriction, the Mon Espace summary). The rest of the citizen space (household C03, guardians C05, Web Push, shares,
 * Mon Parcours, favourites, history, delegations, referrals) opens only with ADA_BETA_ACCOUNTS_SCOPE=full (exact value). Unknown value = narrow.
 * G4: one module of it can be added to the narrow scope by name (ADA_BETA_ACCOUNTS_EXTRA, below).
 */
export const ACCOUNTS_BOOKING_SCOPE = Object.freeze([
  'auth', 'login-pro-guard',
  'citizen/profile', 'citizen/age-declaration', 'citizen/email-change', 'citizen/email-change-confirm', 'citizen/phone', 'citizen/preferences',
  'citizen/restriction', 'citizen/espace',
  // R46 (N03): the in-app notification centre of Mon Espace — kind, time and link only; each source is skipped when its capability is closed
  'citizen/notifications',
]);
/** @param {Record<string, string | undefined>} [envVars] @returns {'booking' | 'full'} */
export function accountsScope(envVars = process.env) {
  return String(envVars.ADA_BETA_ACCOUNTS_SCOPE || '').trim().toLowerCase() === 'full' ? 'full' : 'booking';
}
/** is this `accounts` route inside the narrow (booking) scope @param {string} path */
export function inAccountsBookingScope(path) {
  const p = String(path || '');
  return ACCOUNTS_BOOKING_SCOPE.some((x) => p === x || p.startsWith(`${x}/`));
}

/**
 * G4 (founder directive 19/11/2026, « Mon Parcours as soon as it is safe ») — named additions to the NARROW accounts scope, one module at a time, without
 * opening the rest of the full scope (every module not named — e.g. shares, favourites, history, referrals — stays closed at surface level).
 * ADA_BETA_ACCOUNTS_EXTRA is a comma list of the exact names below; an unknown name adds nothing, there is no wildcard, and it has no effect when the
 * accounts surface is closed or already in the full scope. An addition opens its routes at this gate AND lets its out-of-AIPD capability pass the
 * « full scope » condition of api/_utils/capabilities.js — the capability must STILL be named in ADA_CAPABILITIES_OPEN (AIPD extension), so the
 * addition alone opens nothing. The browser mirrors it with VITE_PUBLIC_BETA_ACCOUNTS_EXTRA (src/lib/publicBeta.js).
 *   parcours  Mon Parcours (C07): GET / POST / DELETE citizen/parcours — capability citizen.parcours. Its in-app deadline notices come through
 *             citizen/notifications (already narrow); the plan import from a shared dossier stays refused while citizen.shared_dossier (HDS) is closed;
 *             its e-mail reminders are the category C job « parcours-reminder » (ADA_BETA_OPEN_JOBS + ADA_JOBS_APPROVED, separately).
 *   assist    G14-AID « mode accompagnant » next to the person: GET / POST citizen/assist — capability citizen.assisted_mode.
 * @type {Readonly<Record<string, Readonly<{ routes: readonly string[], capabilities: readonly string[] }>>>}
 */
export const ACCOUNTS_EXTRAS = Object.freeze({
  parcours: Object.freeze({ routes: Object.freeze(['citizen/parcours']), capabilities: Object.freeze(['citizen.parcours']) }),
  // G14-CHAN: Web Push on the person's device (citizen.push, INSIDE the AIPD, P10) without the rest of the full scope: GET / POST / DELETE citizen/push.
  // It still needs the deployment's VAPID keys (otherwise « not offered »), the person's push/reminder consent, and the reminder jobs (category C) to send.
  push: Object.freeze({ routes: Object.freeze(['citizen/push']), capabilities: Object.freeze(['citizen.push']) }),
  // G14-AID: the « mode accompagnant » next to the person (citizen/assist) in the narrow scope — the helper then reaches only what the narrow scope serves
  // (booking, profile); the remote action requests also need citizen.delegations (full scope)
  assist: Object.freeze({ routes: Object.freeze(['citizen/assist']), capabilities: Object.freeze(['citizen.assisted_mode']) }),
  // G14-R3 (founder 24/11/2026, release-3 package): the three remaining account modules the release opens, BY NAME, instead of ADA_BETA_ACCOUNTS_SCOPE=full —
  // the full scope would also open favourites (C10), history (C11) and the optional profile fields (age band, département: Release B minimisation), and
  // pass the surface condition of citizen.orientation_records (HDS) and citizen.franceconnect. Each module still needs its capability in ADA_CAPABILITIES_OPEN.
  //   household    C03 « Mon foyer » (relation, age band, optional short label): GET / POST / DELETE citizen/household — capability citizen.household
  //   guardians    C05 minor ↔ legal guardian link: GET / POST citizen/guardians — capability citizen.guardians (the administrator's verifier route
  //                admin/guardianships follows the admin surface); minors' own accounts stay closed (citizen.minor_accounts is not openable) and, while
  //                they are, a NEW link cannot be declared (api/_handlers/citizen/guardians.js MINOR_ACCOUNTS_CLOSED)
  //   delegations  C23 trusted persons (read-only, scoped, time-limited, revocable, every view logged): GET / POST citizen/delegations — capability
  //                citizen.delegations; with citizen.assisted_mode open it also carries the trusted person's action requests (P21, signed A4)
  household: Object.freeze({ routes: Object.freeze(['citizen/household']), capabilities: Object.freeze(['citizen.household']) }),
  guardians: Object.freeze({ routes: Object.freeze(['citizen/guardians']), capabilities: Object.freeze(['citizen.guardians']) }),
  delegations: Object.freeze({ routes: Object.freeze(['citizen/delegations']), capabilities: Object.freeze(['citizen.delegations']) }),
  // G14-R3G (24/11/2026): the representative of a protected adult (« Protection juridique »): GET / POST citizen/legal-protection — capability
  // citizen.legal_protection (the administrator's verification route admin/legal-protection follows the admin surface). Opens nothing before an
  // administrator verified a court decision; needs notice v14 / cgu v13 in force (preflight) and migration 0064 applied.
  legal_protection: Object.freeze({ routes: Object.freeze(['citizen/legal-protection']), capabilities: Object.freeze(['citizen.legal_protection']) }),
  // TG (owner 24/11/2026): the optional Telegram reminders (GET / POST / DELETE citizen/telegram) — capability citizen.telegram, outside the AIPD until its
  // line is signed (ADA_CAPABILITIES_OPEN), and the bot's TELEGRAM_* variables; without them the card says « pas encore proposé »
  telegram: Object.freeze({ routes: Object.freeze(['citizen/telegram']), capabilities: Object.freeze(['citizen.telegram']) }),
  // B4 (owner 30/11/2026: open referrals): « Mes orientations », the person's answer to a referral proposal (GET / POST citizen/referrals) — capability
  // citizen.orientation_records (HDS: ported module, attested host), which still needs its name in ADA_CAPABILITIES_OPEN and notice v17 approved
  orientations: Object.freeze({ routes: Object.freeze(['citizen/referrals']), capabilities: Object.freeze(['citizen.orientation_records']) }),
  // R11-E (owner programme 01/12/2026, directive 03 §3.2, §3.5, §3.8): « Mon plan d'action » — the coded follow-up of each Mon Parcours step and the opt-in
  // re-check prompt. No route of its own (the action « followup » of citizen/parcours, the privacy choice of citizen/preferences): the addition only lets
  // citizen.action_plan pass the « full scope » condition; it still needs its name in ADA_CAPABILITIES_OPEN (AIPD line to sign) and « parcours ».
  action_plan: Object.freeze({ routes: Object.freeze([]), capabilities: Object.freeze(['citizen.action_plan']) }),
  // R12 (owner signature 03/12/2026, D-2026-12-03-03: citizen.relations opened): « Mes proches et mes représentants » (M01) BY NAME, instead of the full
  // scope (which would also open citizen/reception-code, favourites, history and the optional profile fields): GET / POST citizen/relations — capability
  // citizen.relations, which still needs its name in ADA_CAPABILITIES_OPEN. citizen/reception-code stays outside the narrow scope (needs pro.case_management).
  relations: Object.freeze({ routes: Object.freeze(['citizen/relations']), capabilities: Object.freeze(['citizen.relations']) }),
  // R13 (owner 09/12/2026, D-2026-12-09-01): favourites (C10, published records only) and the opt-in history (C11, off until the person switches it on) BY
  // NAME, instead of the full scope (which would also open shares, the reception code and the optional profile fields). Each still needs its name in
  // ADA_CAPABILITIES_OPEN (AIPD extension signed by the owner).
  favorites: Object.freeze({ routes: Object.freeze(['citizen/favorites']), capabilities: Object.freeze(['citizen.favorites']) }),
  history: Object.freeze({ routes: Object.freeze(['citizen/history']), capabilities: Object.freeze(['citizen.history']) }),
});
/** the additions to the narrow accounts scope named in this environment (empty in the full scope) @param {Record<string, string | undefined>} [envVars] @returns {Set<string>} */
export function accountsExtras(envVars = process.env) {
  if (accountsScope(envVars) === 'full') return new Set();
  return new Set(String(envVars.ADA_BETA_ACCOUNTS_EXTRA || '').split(',').map((x) => x.trim().toLowerCase())
    .filter((x) => Object.prototype.hasOwnProperty.call(ACCOUNTS_EXTRAS, x)));
}
/** the capabilities whose « full scope » condition an addition satisfies @param {Record<string, string | undefined>} [envVars] @returns {Set<string>} */
export function accountsExtraCapabilities(envVars = process.env) {
  return new Set([...accountsExtras(envVars)].flatMap((x) => ACCOUNTS_EXTRAS[x].capabilities));
}
/** is this `accounts` route one of the named additions @param {string} path @param {Record<string, string | undefined>} [envVars] */
export function inAccountsExtras(path, envVars = process.env) {
  const p = String(path || '');
  return [...accountsExtras(envVars)].some((x) => ACCOUNTS_EXTRAS[x].routes.some((r) => p === r || p.startsWith(`${r}/`)));
}

/** may this route of an OPENED surface be served (the R43 sub-switches) @param {string} surface @param {string} path @param {Record<string, string | undefined>} envVars */
function subSwitchAllows(surface, path, envVars) {
  if (surface === 'pro' && path === PRO_SELF_REGISTRATION_PATH) return proSelfRegistrationOpen(envVars);
  if (surface === 'accounts' && accountsScope(envVars) !== 'full') return inAccountsBookingScope(path) || inAccountsExtras(path, envVars);
  return true;
}

/**
 * R38 — scheduled jobs one at a time. ADA_BETA_OPEN_JOBS opens only the named jobs (e.g. ADA_BETA_OPEN_JOBS=actualites,health-alert); since R40 (G2) this
 * is the ONLY way to open a job during the beta (the « jobs » surface is not openable, and the monitor routes stay closed). Fail-closed, like the surfaces: unset = none, an unknown name opens
 * nothing, no wildcard. Each job's own CRON_SECRET check and switches (GDPR_PURGE_ENABLED, INGESTION_DRY_RUN…) still apply.
 *   category A  public-data or read-only maintenance — opened by ADA_BETA_OPEN_JOBS alone
 *   category B  needs a provider or more engineering   — opened by ADA_BETA_OPEN_JOBS alone (the job reports what it could not deliver)
 *   category C  personal data: reminders, deadlines, deletion — ALSO needs the owner's recorded approval of that job in ADA_JOBS_APPROVED (legal basis,
 *               retention, working mail provider): opening it is an operational switch, approving it is a separate, deliberate one
 *   category D  legacy, superseded by the automatic veille — can never be opened one at a time (and has no schedule in vercel.json since R38)
 */
/** @type {Readonly<Record<string, 'A' | 'B' | 'C' | 'D'>>} */
export const SCHEDULED_JOBS = Object.freeze({
  // R40 / G1: the automatic verification (D-5 v2, api/_services/verification/chain.js) — the only path that re-verifies, corrects and withdraws published
  // records. Public official sources only, no personal data: category A. Known (so it CAN be opened alone later), closed by default; scheduled nightly since V1c (00:37–05:37 UTC), refused while closed.
  veille: 'A',
  actualites: 'A', 'health-alert': 'B', 'ingest-structures': 'B', 'ingest-aids': 'B',   // ingest-aids: the only Aides-territoires path (needs its token)
  // C2 (RB-01): weekly check of the official links of visible records — public official sources only, report only, no personal data; ALSO needs LINK_CHECK_ENABLED=1
  'link-check': 'A',
  // C8: freezes the published cells of closed observatory quarters (drizzle/0052) — aggregates only, no personal data, nothing sent
  'observatory-freeze': 'A',
  'parcours-reminder': 'C', 'referral-timeouts': 'C', 'rdv-reminder': 'C', 'gdpr-purge': 'C',
  // FA-D7: signed referral events to connected partner organizations (personal-data adjacent: referral ids and states) — scheduled hourly since R3 (closed until named AND approved)
  'partner-outbox': 'C',
  'ingest-demarches': 'D', 'ingest-annuaire': 'D', 'review-queue/scan': 'D',
});
/** @param {unknown} v */
const listOf = (v) => new Set(String(v || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));

/** the jobs this environment opens during the beta @param {Record<string, string | undefined>} [envVars] @returns {Set<string>} */
export function openJobs(envVars = process.env) {
  const named = listOf(envVars.ADA_BETA_OPEN_JOBS); const approved = listOf(envVars.ADA_JOBS_APPROVED);
  return new Set([...named].filter((j) => Object.prototype.hasOwnProperty.call(SCHEDULED_JOBS, j)
    && (SCHEDULED_JOBS[j] === 'A' || SCHEDULED_JOBS[j] === 'B' || (SCHEDULED_JOBS[j] === 'C' && approved.has(j)))));
}

/** the state of every scheduled job in this environment (no secret is read, only whether the switches name the job) @param {Record<string, string | undefined>} [envVars] */
export function jobStates(envVars = process.env) {
  const restricted = isPublicBetaRestricted(envVars); const open = openJobs(envVars);   // R40 / G2: no « all jobs » switch inside the beta any more
  const named = listOf(envVars.ADA_BETA_OPEN_JOBS); const approved = listOf(envVars.ADA_JOBS_APPROVED);
  return Object.entries(SCHEDULED_JOBS).map(([job, category]) => ({ job, category,
    state: !restricted ? 'OPEN_ALL_JOBS' : open.has(job) ? 'OPEN' : category === 'D' ? 'LEGACY_CLOSED' : category === 'C' && named.has(job) && !approved.has(job) ? 'AWAITING_APPROVAL' : 'CLOSED',
    approved: category !== 'C' || approved.has(job) }));
}

/** is this cron path one of the jobs opened one at a time @param {string} path normalized API path (« cron/actualites ») */
export function isOpenJobPath(path, envVars = process.env) {
  const p = String(path || '');
  return p.startsWith('cron/') && openJobs(envVars).has(p.slice('cron/'.length));
}

/** R47 (F1): a citizen appointment action (account-bound): any write under rdv/, or reading the person's own appointments @param {string} method @param {string} path */
export function citizenAppointmentNeedsAccounts(method, path) {
  const p = String(path || '');
  if (!(p === 'rdv' || p.startsWith('rdv/'))) return false;
  if (!['GET', 'HEAD'].includes(String(method || '').toUpperCase())) return true;
  return p === 'rdv/appointments' || p.startsWith('rdv/appointments/');
}

/**
 * @param {string} method
 * @param {string} path normalized API path without the « /api/ » prefix and without leading or trailing slashes
 * @param {Record<string, string | undefined>} [envVars]
 */
export function isAllowedInPublicBeta(method, path, envVars = process.env) {
  const p = String(path || '');
  if (String(method || '').toUpperCase() === 'POST' && READ_ONLY_POST.has(p)) return true;
  // R42 (F8): browser CSP violation reports — POST to that exact path only, when staged reporting is on (LAB by default; Production only with
  // ADA_CSP_REPORTS=log). The handler stores nothing and logs a minimised summary; no other monitor route and no job is opened by this.
  if (isCspReportRequest(method, p, envVars)) return true;
  // R43-MAIL: the Mailjet delivery events — POST to that exact path only, and only when MAILER_EVENTS_ENABLED=1 (basic auth is checked by the handler)
  if (isMailEventsRequest(method, p, envVars)) return true;
  if (isSmsInboundRequest(method, p, envVars)) return true;
  if (isTelegramWebhookRequest(method, p, envVars)) return true;
  if (isPartnerCallbackRequest(method, p, envVars)) return true;
  if (isPublicIndicatorsRequest(method, p, envVars)) return true;
  if (isObservatoireRequest(method, p, envVars)) return true;
  const surface = surfaceOf(p);
  // R47 (activation finding F1): the citizen side of « appointments » acts through a citizen account, so it follows « accounts » too — closing
  // « accounts » (rollback) must also stop an already-open citizen session from booking, rescheduling or cancelling; public slot reading stays
  if (surface === 'appointments' && citizenAppointmentNeedsAccounts(method, p) && !openSurfaces(envVars).has('accounts')) return false;
  if (surface && openSurfaces(envVars).has(surface) && subSwitchAllows(surface, p, envVars)) return true;
  if (isOpenJobPath(p, envVars) && ['GET', 'POST'].includes(String(method || '').toUpperCase())) return true;   // R38: one job at a time
  if (!READ_METHODS.has(String(method || '').toUpperCase())) return false;
  if (EXACT.has(p)) return true;
  return PREFIX.some((x) => p === x || p.startsWith(`${x}/`));
}

/** The refusal message of a closed function, for this deployment's open surfaces (the environment is fixed for a deployment). @param {Record<string, string | undefined>} [envVars] */
export function publicBetaMessage(envVars = process.env) {
  const open = openSurfaces(envVars);
  if (!open.has('accounts')) return BETA_MESSAGE_READ_ONLY;
  return open.has('appointments') ? BETA_MESSAGE_ACCOUNTS_APPOINTMENTS : BETA_MESSAGE_ACCOUNTS;
}
export const PUBLIC_BETA_MESSAGE = publicBetaMessage();
