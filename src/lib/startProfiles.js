// @ts-check
/**
 * R11-E (directive 03 §3.1; D3-§3.1-01) — « Par où commencer ? »: five plain-language starting points, each routing to screens that ALREADY exist
 * (rights, needs, situations, services, directory, diagnostic, Mon Parcours, assisted access) and to human, telephone and physical channels. Nothing
 * here decides or suggests an eligibility: the routes lead to official information and to people who can help; the body that receives a request decides.
 * Every path is a real route of src/pages/index.jsx (tests/unit/r11e-citizen-journey.test.jsx). Closed screens are filtered by the page (openLinks).
 * CC:OPP-14 life events: ids of data/reference/life-situations.v1.json (each already carries its official sources and dates) — no new content.
 */

/** @typedef {{ to: string, key: string, account?: boolean }} StartRoute */
/** @typedef {{ id: string, routes: StartRoute[], human?: boolean }} StartProfile */

/** @type {readonly StartProfile[]} */
export const START_PROFILES = Object.freeze([
  // 1. « Je connais le nom de l'aide ou de la démarche »
  { id: 'knows_aid', routes: [{ to: '/recherche', key: 'search' }, { to: '/aides', key: 'aides' }, { to: '/demarches', key: 'demarches' }] },
  // 2. « J'ai un problème, je ne connais pas l'aide »
  { id: 'problem', routes: [{ to: '/situation', key: 'situation' }, { to: '/besoins', key: 'besoins' }, { to: '/droits', key: 'droits' }] },
  // 3. « Je ne sais pas à qui m'adresser »
  { id: 'whom', routes: [{ to: '/structures', key: 'structures' }, { to: '/structures?type=france_services', key: 'france_services' }, { to: '/situation', key: 'situation' }], human: true },
  // 4. « J'ai plusieurs besoins en même temps »
  { id: 'several', routes: [{ to: '/situation', key: 'situation' }, { to: '/orientation', key: 'orientation' }, { to: '/compte/parcours', key: 'parcours', account: true }] },
  // 5. « J'ai besoin qu'on m'aide à faire mes démarches » (no Internet, no smartphone, reading, language, shared device)
  { id: 'assisted', routes: [{ to: '/structures?type=france_services', key: 'france_services' }, { to: '/compte/accompagnement', key: 'assist_mode', account: true }, { to: '/guide', key: 'guide' }], human: true },
]);

/**
 * CC:OPP-14 — the life events of the owner programme, each mapped to the existing « Ma situation » entry that holds its sourced checklist.
 * « changement de territoire » = the move situation (demenagement); « logement » = the housing transition of a young person and the HLM request.
 */
export const LIFE_EVENTS = Object.freeze([
  { id: 'arrival', situation: 'arrivee-strasbourg' },
  { id: 'birth', situation: 'naissance' },
  { id: 'separation', situation: 'separation' },
  { id: 'bereavement', situation: 'deces-proche' },
  { id: 'job_loss', situation: 'perte-emploi' },
  { id: 'leaving_ase', situation: 'sortie-ase' },
  { id: 'retirement', situation: 'retraite' },
  { id: 'disability', situation: 'handicap' },
  { id: 'housing', situation: 'recherche-hlm' },
  { id: 'territory_change', situation: 'demenagement' },
]);
