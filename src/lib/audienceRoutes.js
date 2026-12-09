/**
 * A18 (owner decision 09/12/2026; docs/adr/ADR-024-first-party-audience-measurement.md) — what the first-party audience measurement may count, shared by
 * the browser (src/lib/audienceMeasurement.js) and the server (api/_handlers/public/hit.js, api/_services/audience.js). Pure: no browser, no database.
 *
 *   AUDIENCE_ROUTES     the allow-list of PUBLIC route templates, copied from the router (src/pages/index.jsx; a unit test checks each one is a route there).
 *                       A page outside it is counted as 'other'; an identifier or a slug is never kept (« /aides/:slug », never « /aides/rsa »).
 *   EXCLUDED_PREFIXES   sections where NOTHING is sent at all (accounts, professional, administration, institution, share links, passports, token links).
 *   routeTemplate()     address → template of the allow-list, or 'other' (query string, fragment, trailing slash dropped first).
 *   audienceLang()      UI language → one of the six site languages, or 'other'.
 *   suppressSmall()     k-anonymity of the read side: a count below K_MIN is never shown nor exported (null + suppressed).
 */
export const OTHER = 'other';
/** k ≥ 5: a cell below this count is suppressed on every read and export */
export const K_MIN = 5;
export const AUDIENCE_LANGS = Object.freeze(['fr', 'en', 'tr', 'ar', 'de', 'uk']);
export const PATH_MAX = 120;

/** sections where the browser sends nothing (a section owns its path and the paths below it, as in src/pages/index.jsx inSection) */
export const EXCLUDED_PREFIXES = Object.freeze([
  '/compte', '/pro', '/admin', '/institution', '/partage', '/share', '/passport', '/passeport-social',
  // token links and sign-in: an address that is itself a capability is never measured, even reduced
  '/r', '/auth', '/login', '/appointments',
]);

/** public route templates of the router (src/pages/index.jsx) — nothing else is ever stored */
export const AUDIENCE_ROUTES = Object.freeze([
  '/', '/a-propos', '/accessibilite', '/actualites', '/actualites/:slug',
  '/aides', '/aides/:slug', '/aides/theme/:categorySlug', '/aides/theme/:categorySlug/:territorySlug', '/aide/:slug',
  '/recherche', '/trouver-aide', '/categories/:slug', '/situations/:slug', '/glossaire', '/questions-frequentes', '/faq', '/guide', '/besoins',
  '/structures', '/structures/comparer', '/structures/:slug', '/annuaire', '/annuaire/:slug',
  '/demarches', '/demarches/:slug', '/dispositifs', '/dispositifs/:slug', '/ressources', '/ressources/:slug',
  '/orientation', '/droits', '/droits/:need', '/par-ou-commencer', '/situation', '/situation/:id', '/diagnostic', '/assistant', '/mon-assistant',
  '/outils', '/outils/:slug', '/bonnes-pratiques', '/bonnes-pratiques/:slug', '/registre-des-contradictions',
  '/academie', '/academie/:slug', '/evenements', '/evenements/:slug', '/temoignages', '/histoires', '/offres-emploi',
  '/rdv/:structureSlug', '/rdv/:structureSlug/services', '/rdv/:structureSlug/creneaux', '/rdv/:structureSlug/booking',
  '/contact', '/demande-aide', '/signaler-un-contenu', '/proposer-une-structure',
  '/impact', '/observatoire', '/notre-mission', '/notre-methode', '/sources', '/sourcesmethode', '/securite-et-rgpd', '/partenaires', '/status', '/territoire',
  '/politique-confidentialite', '/confidentialite', '/confidentialite/notice', '/cookies', '/mentions-legales', '/charte-de-moderation',
  '/cgu', '/cgu/citoyen', '/cgu/professionnel', '/conditions-generales', '/conditions-structures',
]);

const split = (/** @type {string} */ p) => p.split('/').filter(Boolean);
/** templates with more literal segments first (« /structures/comparer » before « /structures/:slug ») */
const MATCHERS = AUDIENCE_ROUTES.map((t) => ({ t, segs: split(t) }))
  .sort((a, b) => b.segs.filter((s) => !s.startsWith(':')).length - a.segs.filter((s) => !s.startsWith(':')).length);

/** the pathname of an address, without query string, fragment or trailing slash; null when not a path @param {unknown} input */
export function cleanPath(input) {
  if (typeof input !== 'string' || !input.startsWith('/') || input.length > 2048) return null;
  const p = input.split(/[?#]/)[0].replace(/\/+$/, '');
  return p === '' ? '/' : p;
}

/** is the address inside a section that is never measured @param {unknown} input */
export function isExcludedPath(input) {
  const p = cleanPath(input);
  if (p === null) return true;
  const low = p.toLowerCase();
  return EXCLUDED_PREFIXES.some((x) => low === x || low.startsWith(`${x}/`));
}

/** address → its route template of the allow-list, else 'other' (never an id, a slug, a query string or a fragment) @param {unknown} input @returns {string} */
export function routeTemplate(input) {
  const p = cleanPath(input);
  if (p === null || isExcludedPath(p)) return OTHER;
  const segs = split(p);
  const hit = MATCHERS.find((m) => m.segs.length === segs.length && m.segs.every((s, i) => s.startsWith(':') || s === segs[i]));
  return hit ? hit.t : OTHER;
}

/** is this string a value the server may store as a path (a template of the allow-list, or 'other') @param {unknown} v */
export function isAudienceTemplate(v) {
  return v === OTHER || (typeof v === 'string' && AUDIENCE_ROUTES.includes(v));
}

/** UI language → 'fr' … 'uk', else 'other' (« fr-FR » → « fr ») @param {unknown} v @returns {string} */
export function audienceLang(v) {
  const base = typeof v === 'string' ? v.trim().toLowerCase().split(/[-_]/)[0] : '';
  return AUDIENCE_LANGS.includes(base) ? base : OTHER;
}

/**
 * k-anonymity of every read and export: a count below K_MIN becomes null with suppressed: true. Totals are computed from the shown cells only, so a
 * suppressed cell cannot be recovered by subtraction from a total.
 * @template {{ hits: number }} R @param {R[]} rows @returns {Array<Omit<R, 'hits'> & { hits: number | null, suppressed: boolean }>}
 */
export function suppressSmall(rows) {
  return (rows || []).map((r) => {
    const n = Number(r.hits) || 0;
    return n >= K_MIN ? { ...r, hits: n, suppressed: false } : { ...r, hits: null, suppressed: true };
  });
}
