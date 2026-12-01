// @ts-check
/**
 * G3 (19/11/2026) — the professional console follows what the server serves. GET /api/pro/me carries `modules` (api/_utils/pro-modules.js: one boolean per
 * module, from the surface and capability gates). A module the server does not serve is shown « pas encore ouvert » — never as an outage — and its screens
 * are not loaded. When the answer has no `modules` (an older server), every module counts as open: the server still refuses what is closed.
 */

/** console screen prefix → module (the longest matching prefix wins; « /pro/dossier » is not « /pro/dossiers ») */
export const PRO_SCREEN_MODULES = Object.freeze({
  '/pro/dossiers': 'cases',
  '/pro/taches': 'cases',   // R11 phase B: « Tâches & suivi » (pro.case_management)
  '/pro/orientations': 'referrals',
  '/pro/selections': 'selections',
  '/pro/dossier': 'dossiers',
  '/pro/partages-chiffres': 'dossiers',   // G14-R4: the encrypted dossiers (HDS service) — the same capability citizen.shared_dossier
  '/pro/attestation': 'dossiers',
  '/pro/rdv': 'agenda',
  '/pro/appointments': 'agenda',
  '/pro/messages': 'messages',
  '/pro/visio': 'video',
  '/pro/team': 'team',
  '/pro/structure': 'structure',
  '/pro/reports': 'reports',
  '/pro/regional': 'regional',
  '/pro/audit': 'audit',
  '/pro/offres-emploi': 'employment',   // X05 (expansion)
  '/pro/accompagnement': 'assist',   // G14-AID: mode accompagnant (helper code)
  '/pro/orientations-sociales': 'socialReferrals',   // G14-PS: social referral (non-HDS)
  '/pro/organisation': 'organisation',   // R11-P: internal organisation (pro.workspace_v2)
  '/pro/espace-de-travail': 'workspace',   // R11-P: composed workspace (pro.workspace_v2)
  '/pro/pilotage': 'pilotage',   // R11-M: organisation pilotage (pro.outcome_measurement)
  // R11-X (docs/adr/R11-crosscutting-mechanisms.md)
  '/pro/accueil': 'reception',   // M02: walk-in reception (pro.reception)
  '/pro/actions-collectives': 'collective',   // M03: collective actions (pro.collective_actions + community.events)
  '/pro/reunions': 'caseReview',   // §7.5 / §7.6: synthesis meetings and supervision (pro.case_management)
  '/pro/ressources': 'resources',   // §7.8: resource centre (pro.resource_centre)
  '/pro/annuaire': 'resources',   // §7.9: directory of verified services (pro.resource_centre)
});
const PREFIXES = Object.keys(PRO_SCREEN_MODULES).sort((a, b) => b.length - a.length);

/** @param {string} pathname @returns {string | null} */
export function moduleOfScreen(pathname) {
  const p = String(pathname || '').toLowerCase().split(/[?#]/)[0].replace(/\/+$/, '');
  const key = PREFIXES.find((x) => p === x || p.startsWith(`${x}/`));
  return key ? PRO_SCREEN_MODULES[/** @type {keyof typeof PRO_SCREEN_MODULES} */ (key)] : null;
}

/** @param {Record<string, boolean> | null | undefined} modules from /api/pro/me @param {string | null} name */
export function moduleOpen(modules, name) {
  if (!name || !modules || typeof modules !== 'object') return true;
  return modules[name] !== false;
}

/** a refusal of a closed function (surface or capability gate), as opposed to an outage @param {any} err an ApiError (status, payload) or a response body */
export function isNotOpenRefusal(err) {
  const code = err?.payload?.code || err?.payload?.error || err?.code || err?.error;
  return err?.status === 503 && ['CAPABILITY_NOT_OPEN', 'PUBLIC_BETA_RESTRICTED'].includes(String(code || ''));
}
