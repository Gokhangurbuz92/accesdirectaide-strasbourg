// @ts-check
/**
 * R11-P (owner programme 01/12/2026, addendum 02 §1, directive 03 §6) — the catalogue of the items an ADA Pro workspace can show: navigation entries,
 * dashboard widgets, quick actions (shortcuts), tools and document templates. Shared by the server (api/_services/pro-workspace.js, which composes the
 * workspace) and the console (src/pages/pro/ProLayout.jsx, src/pages/pro/Workspace.jsx).
 *
 * This file is the TECHNICAL-PERMISSION layer of the workspace, kept apart from the occupational library (data/reference/pro-occupations.v1.json):
 *   - the library says which items are USEFUL for a function (defaults);
 *   - this catalogue says what an item NEEDS to be shown: a console module the server serves (api/_utils/pro-modules.js: surface + capability gates)
 *     and/or a permission the member already holds (administrator, unit manager, allocation coordinator) — read from the database on every request.
 * An item is shown only when BOTH say yes. A function never adds an item that its requirements refuse; the composition never grants anything, and the
 * server-side checks of every route stay authoritative (a hidden entry is a convenience, not a protection).
 */

/**
 * @typedef {'admin' | 'manager' | 'coordinator'} PermissionName
 * @typedef {{ modules?: string[], perm?: PermissionName }} Requirement modules: ANY of them must be served (strict: === true); perm: must be held
 * @typedef {{ id: string, kind: 'navigation' | 'widget' | 'shortcut' | 'tool' | 'template', to?: string, requires: Requirement }} WorkspaceItem
 */

/** @param {string[]} [modules] @param {PermissionName} [perm] @returns {Requirement} */
const R = (modules, perm) => ({ ...(modules ? { modules } : {}), ...(perm ? { perm } : {}) });

/** navigation entries (ids match the entries of ProLayout) */
export const NAVIGATION_ITEMS = Object.freeze(/** @type {Record<string, { to: string, requires: Requirement }>} */ ({
  dashboard: { to: '/pro/dashboard', requires: R() },
  guide: { to: '/pro/guide', requires: R() },
  workspace: { to: '/pro/espace-de-travail', requires: R(['workspace']) },
  cases: { to: '/pro/dossiers', requires: R(['cases']) },
  selections: { to: '/pro/selections', requires: R(['selections']) },
  referrals: { to: '/pro/orientations', requires: R(['referrals']) },
  social_referrals: { to: '/pro/orientations-sociales', requires: R(['socialReferrals']) },
  agenda: { to: '/pro/rdv/agenda', requires: R(['agenda']) },
  rdv_new: { to: '/pro/rdv/new', requires: R(['agenda']) },
  rdv_services: { to: '/pro/rdv/services', requires: R(['agenda']) },
  availability: { to: '/pro/rdv/disponibilites', requires: R(['agenda']) },
  absences: { to: '/pro/rdv/absences', requires: R(['agenda']) },
  messages: { to: '/pro/messages', requires: R(['messages']) },
  assist: { to: '/pro/accompagnement', requires: R(['assist']) },
  structure: { to: '/pro/structure', requires: R(undefined, 'admin') },
  team: { to: '/pro/team', requires: R(undefined, 'admin') },
  organisation: { to: '/pro/organisation', requires: R(['organisation'], 'manager') },
  employment: { to: '/pro/offres-emploi', requires: R(['employment'], 'admin') },
  reports: { to: '/pro/reports', requires: R(undefined, 'admin') },
  pilotage: { to: '/pro/pilotage', requires: R(['pilotage']) },   // R11-M: own counts for every member; the organisation dashboard for managers (server-checked)
  audit: { to: '/pro/audit', requires: R(undefined, 'admin') },
  regional: { to: '/pro/regional', requires: R(['regional']) },
  settings: { to: '/pro/parametres', requires: R() },
}));

/** the entries every member keeps in the main navigation, whatever their functions (home, help, settings) */
export const ALWAYS_PRIMARY = Object.freeze(['dashboard', 'guide', 'workspace', 'settings']);

/** dashboard widgets (« Mon bureau du jour », directive 03 §6) */
export const WIDGET_ITEMS = Object.freeze(/** @type {Record<string, { to?: string, requires: Requirement }>} */ ({
  today_appointments: { to: '/pro/rdv/agenda', requires: R(['agenda']) },
  new_requests: { to: '/pro/rdv/agenda', requires: R(['agenda']) },
  active_cases: { to: '/pro/dossiers', requires: R(['cases']) },
  pending_actions: { to: '/pro/dossiers', requires: R(['cases']) },
  deadlines: { to: '/pro/dossiers', requires: R(['cases']) },
  missing_documents: { to: '/pro/dossiers', requires: R(['cases']) },
  referral_updates: { to: '/pro/orientations-sociales', requires: R(['referrals', 'socialReferrals']) },
  messages: { to: '/pro/messages', requires: R(['messages']) },
  team_responsibilities: { to: '/pro/organisation', requires: R(['organisation'], 'manager') },
  allocation_exceptions: { to: '/pro/rdv/agenda', requires: R(['allocation'], 'coordinator') },
  capacity_fairness: { to: '/pro/rdv/agenda', requires: R(['allocation'], 'manager') },
  waitlist: { to: '/pro/rdv/agenda', requires: R(['allocation'], 'coordinator') },
  replacements: { to: '/pro/organisation?tab=absences', requires: R(['organisation'], 'manager') },
  setup_readiness: { to: '/pro/organisation?tab=readiness', requires: R(['organisation'], 'admin') },
  // R11-H (AUD-226): ONE resource centre and ONE directory per audience — a professional's are /pro/ressources and /pro/annuaire (the navigation's)
  resource_centre: { to: '/pro/ressources', requires: R(['resources']) },
  alerts: { requires: R() },
}));

/** quick actions (directive 03 §6: Nouvel entretien, Ajouter une action, Demander un justificatif…) — each one opens the screen that does it */
export const SHORTCUT_ITEMS = Object.freeze(/** @type {Record<string, { to: string, requires: Requirement }>} */ ({
  new_interview: { to: '/pro/dossiers', requires: R(['cases']) },
  new_case: { to: '/pro/dossiers', requires: R(['cases']) },
  add_action: { to: '/pro/dossiers', requires: R(['cases']) },
  request_document: { to: '/pro/dossiers', requires: R(['cases']) },
  write_report: { to: '/pro/dossiers', requires: R(['cases']) },
  prepare_meeting: { to: '/pro/dossiers', requires: R(['cases']) },
  add_deadline: { to: '/pro/dossiers', requires: R(['cases']) },
  refer_person: { to: '/pro/orientations-sociales', requires: R(['socialReferrals', 'referrals']) },
  schedule_appointment: { to: '/pro/rdv/new', requires: R(['agenda']) },
  assist_person: { to: '/pro/accompagnement', requires: R(['assist']) },
  manage_absences: { to: '/pro/rdv/absences', requires: R(['agenda']) },
  check_readiness: { to: '/pro/organisation?tab=readiness', requires: R(['organisation'], 'admin') },
}));

/** tools — none is a clinical tool (health functions are coordination only: addendum 02 §1, directive 03 §11) */
export const TOOL_ITEMS = Object.freeze(/** @type {Record<string, { to: string, requires: Requirement }>} */ ({
  orientation_selections: { to: '/pro/selections', requires: R(['selections']) },
  directory: { to: '/pro/annuaire', requires: R(['resources']) },   // R11-H (AUD-226): same entry as the navigation
  rights_tools: { to: '/aides', requires: R() },
  document_templates: { to: '/pro/dossiers', requires: R(['cases']) },
  secure_messaging: { to: '/pro/messages', requires: R(['messages']) },
  video: { to: '/pro/rdv/agenda', requires: R(['video']) },
  assisted_mode: { to: '/pro/accompagnement', requires: R(['assist']) },
  waitlist: { to: '/pro/rdv/agenda', requires: R(['allocation'], 'coordinator') },
  shared_resources: { to: '/pro/rdv/services', requires: R(['allocation']) },
  observatory: { to: '/pro/regional', requires: R(['regional']) },
  allocation_why: { to: '/pro/rdv/agenda', requires: R(['allocation'], 'coordinator') },
}));

/** document templates the member sees first (the documents themselves belong to the case engine: they need the case module) */
export const TEMPLATE_ITEMS = Object.freeze(/** @type {Record<string, { requires: Requirement }>} */ ({
  interview_note: { requires: R(['cases']) }, social_report: { requires: R(['cases']) }, personalised_project: { requires: R(['cases']) },
  document_request: { requires: R(['cases']) }, referral_letter: { requires: R(['cases']) }, meeting_summary: { requires: R(['cases']) },
  insertion_review: { requires: R(['cases']) }, budget_situation: { requires: R(['cases']) }, follow_up_plan: { requires: R(['cases']) },
  family_information: { requires: R(['cases']) },
}));

/** kind → catalogue */
export const CATALOGUES = Object.freeze({ navigation: NAVIGATION_ITEMS, widgets: WIDGET_ITEMS, shortcuts: SHORTCUT_ITEMS, tools: TOOL_ITEMS, templates: TEMPLATE_ITEMS });

/**
 * @typedef {{ admin: boolean, manager: boolean, coordinator: boolean }} Permissions
 */

/**
 * Is an item authorised for this member: every requirement holds (modules: ANY listed module served — strictly `true`; perm: held). Fail-closed: an
 * unknown module, a missing modules map or a missing permission refuses.
 * @param {Requirement} requires @param {Permissions} perms @param {Record<string, boolean> | null | undefined} modules
 */
export function authorised(requires, perms, modules) {
  if (requires.perm && perms?.[requires.perm] !== true) return false;
  if (requires.modules && requires.modules.length) {
    if (!modules || typeof modules !== 'object') return false;
    if (!requires.modules.some((m) => modules[m] === true)) return false;
  }
  return true;
}
