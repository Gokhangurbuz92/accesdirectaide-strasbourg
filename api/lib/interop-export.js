// @ts-check
/**
 * R12.1 (D1-§11B-06 CC:OPP-07, D1-§12-08) — versioned interop exports of the PUBLIC directory (the places publicVisibility already shows to anyone).
 * Pure: the handler (api/_handlers/public/interop.js) reads the visible Structure rows and passes them here.
 *
 *   data-inclusion  structures + services with the field names of the data·inclusion schema (the national open-data format of the « inclusion » offer)
 *   hsds            Open Referral HSDS 3.0: organizations, services, locations, service_at_locations — the organisation / service / location split kept
 *   cpsv-ap         CPSV-AP JSON-LD graph: public services with their competent organisation and spatial coverage
 * Gravity Project FHIR SDOH is a SEMANTIC reference only (named in legalSemantics), never an output format: no health or social situation is exported.
 *
 * Every export: schema « ada.interop.v1 », the API version, the format version, the licence (Licence Ouverte 2.0) and the attribution, the source of each
 * record (the official directory it comes from; an external service keeps its original producer and attribution), the jurisdiction (country + territory)
 * and the statement that it states no entitlement.
 * Minimisation: no e-mail, no telephone (a contact may be a person's), no internal review field (verified_by, publication_hold), no free text but the
 * structure's own public summary. A record outside the covered territory is left out (never presented under another jurisdiction).
 * Compatibility: INTEROP_V1_CONTRACT lists the v1 fields; within v1 fields may be added, never removed or renamed (tests/unit/r121-interop-export.test.js).
 */
import { API_VERSIONS } from './api-versioning.js';

export const INTEROP_SCHEMA = 'ada.interop.v1';
export const INTEROP_FORMATS = Object.freeze(['data-inclusion', 'hsds', 'cpsv-ap']);
const FORMAT_VERSION = Object.freeze({ 'data-inclusion': 'data·inclusion schema (API v1 field names)', hsds: '3.0', 'cpsv-ap': '3.2.0' });
const FORMAT_REFERENCE = Object.freeze({
  'data-inclusion': 'https://www.data.inclusion.gouv.fr/', hsds: 'https://docs.openreferral.org/', 'cpsv-ap': 'https://semiceu.github.io/CPSV-AP/',
});
export const LICENCE = Object.freeze({ id: 'etalab-2.0', url: 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/' });
export const ATTRIBUTION = 'AccesDirectAide — annuaire public (sources officielles citées pour chaque lieu)';

/** The jurisdictions this deployment covers. One today: France, Bas-Rhin. Another country is NOT covered (no French record, no French rule served for it). */
export const JURISDICTIONS = Object.freeze({ FR: Object.freeze({ country: 'FR', territories: Object.freeze(['FR-67']), legalSystem: 'FR' }) });
export const LEGAL_SEMANTICS = Object.freeze({
  entitlement: 'NOT_STATED',
  note: 'Annuaire de lieux et de services publics. Aucun droit n’est attribué : seul l’organisme compétent décide, selon le droit du pays indiqué (jurisdiction).',
  semanticReference: 'Gravity Project FHIR SDOH — référence sémantique seulement, aucune donnée de situation exportée',
});

/** the v1 contract: the fields every row of each part carries (null when unknown) */
export const INTEROP_V1_CONTRACT = Object.freeze({
  'data-inclusion': {
    structures: ['id', 'siret', 'nom', 'typologie', 'presentation_resume', 'adresse', 'code_postal', 'commune', 'latitude', 'longitude', 'site_web', 'date_maj', 'source', 'lien_source', 'territoire'],
    services: ['id', 'structure_id', 'nom', 'source', 'attribution', 'lien_source'],
  },
  hsds: {
    organizations: ['id', 'name', 'description', 'website', 'identifiers'], services: ['id', 'organization_id', 'name', 'status', 'attribution'],
    locations: ['id', 'organization_id', 'location_type', 'name', 'latitude', 'longitude', 'addresses'], service_at_locations: ['id', 'service_id', 'location_id'],
  },
  'cpsv-ap': { '@graph': ['@id', '@type'] },
});

/** @param {Record<string, string | undefined>} [env] */
export const interopOpen = (env = process.env) => env.ADA_INTEROP_EXPORT === 'open';

/**
 * @param {{ country?: unknown, territory?: unknown }} query
 * @returns {{ ok: true, country: string, territories: readonly string[], legalSystem: string } | { ok: false, status: 404, error: 'JURISDICTION_NOT_COVERED', covered: string[] }}
 */
export function resolveJurisdiction(query) {
  const country = String(query?.country ?? 'FR').trim().toUpperCase();
  const j = /** @type {Record<string, { country: string, territories: readonly string[], legalSystem: string }>} */ (JURISDICTIONS)[country];
  const territory = query?.territory === undefined ? null : String(query.territory).trim().toUpperCase();
  if (!j || (territory && !j.territories.includes(territory))) return { ok: false, status: 404, error: 'JURISDICTION_NOT_COVERED', covered: Object.values(JURISDICTIONS).flatMap((x) => x.territories) };
  return { ok: true, ...j };
}

const str = (/** @type {unknown} */ v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (/** @type {unknown} */ v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const iso = (/** @type {unknown} */ v) => { if (!v) return null; const d = new Date(/** @type {any} */ (v)); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
const httpUrl = (/** @type {unknown} */ v) => { const s = str(v); return s && /^https?:\/\//i.test(s) ? s : null; };

/** ISO 3166-2 territory of a record (FR-67), from its département, else its postal code @param {any} r */
function territoryOf(r) {
  const d = str(r.departement) || (str(r.code_postal) || '').slice(0, 2);
  return /^(\d{2}|2A|2B)$/i.test(d || '') ? `FR-${String(d).toUpperCase()}` : null;
}

/** the normalised public view of one row: organisation, location (or null), services (own labels + external services with their producer) @param {any} r */
function normalise(r) {
  const id = String(r.id);
  const source = str(r.source_annuaire) || 'accesdirectaide';
  const sourceUrl = httpUrl(r.source_url_exact) || httpUrl(r.source_url);
  const lat = num(r.latitude); const lon = num(r.longitude);
  const hasPlace = Boolean(str(r.adresse) || str(r.ville) || (lat !== null && lon !== null));
  /** @type {{ id: string, name: string, source: string, attribution: string | null, link: string | null }[]} */
  const services = [];
  (Array.isArray(r.services) ? r.services : []).forEach((/** @type {unknown} */ name, /** @type {number} */ i) => {
    if (str(name)) services.push({ id: `${id}:s${i}`, name: /** @type {string} */ (str(name)), source, attribution: null, link: sourceUrl });
  });
  const ext = r.services_externes && Array.isArray(r.services_externes.services) ? r.services_externes.services : [];
  ext.forEach((/** @type {any} */ s, /** @type {number} */ i) => {
    if (str(s?.nom)) services.push({ id: `${id}:x${i}`, name: /** @type {string} */ (str(s.nom)), source: str(s.producerLabel) || 'data·inclusion', attribution: str(s.attribution), link: httpUrl(s.link) });
  });
  return {
    id, siret: str(r.siret), name: String(r.nom), type: str(r.type_structure), summary: str(r.description_courte), website: httpUrl(r.site_web),
    address: str(r.adresse), postalCode: str(r.code_postal), city: str(r.ville), lat, lon, hasPlace, updatedAt: iso(r.date_verification) || iso(r.updatedAt),
    source, sourceUrl, territory: territoryOf(r), services,
  };
}

/**
 * @param {string} format one of INTEROP_FORMATS
 * @param {any[]} rows visible Structure rows
 * @param {{ now?: Date, jurisdiction?: { country: string, territories: readonly string[], legalSystem: string } }} [opts]
 * @returns {Record<string, any>}
 */
export function buildInteropExport(format, rows, opts = {}) {
  if (!INTEROP_FORMATS.includes(format)) throw new Error(`unknown interop format ${String(format).slice(0, 20)}`);
  const jur = opts.jurisdiction || JURISDICTIONS.FR;
  const items = (Array.isArray(rows) ? rows : []).map(normalise).filter((x) => x.territory && jur.territories.includes(x.territory));
  const envelope = {
    schema: INTEROP_SCHEMA, apiVersion: API_VERSIONS.current, format, formatVersion: /** @type {any} */ (FORMAT_VERSION)[format], formatReference: /** @type {any} */ (FORMAT_REFERENCE)[format],
    generatedAt: (opts.now || new Date()).toISOString(), licence: { ...LICENCE }, attribution: ATTRIBUTION,
    jurisdiction: { country: jur.country, territories: [...jur.territories], legalSystem: jur.legalSystem }, legalSemantics: { ...LEGAL_SEMANTICS },
  };
  if (format === 'data-inclusion') {
    return {
      ...envelope,
      structures: items.map((x) => ({ id: x.id, siret: x.siret, nom: x.name, typologie: x.type, presentation_resume: x.summary, adresse: x.address, code_postal: x.postalCode,
        commune: x.city, latitude: x.lat, longitude: x.lon, site_web: x.website, date_maj: x.updatedAt, source: x.source, lien_source: x.sourceUrl, territoire: x.territory })),
      services: items.flatMap((x) => x.services.map((s) => ({ id: s.id, structure_id: x.id, nom: s.name, source: s.source, attribution: s.attribution, lien_source: s.link }))),
    };
  }
  if (format === 'hsds') {
    const located = items.filter((x) => x.hasPlace);
    return {
      ...envelope,
      organizations: items.map((x) => ({ id: x.id, name: x.name, description: x.summary, website: x.website,
        identifiers: x.siret ? [{ identifier_scheme: 'FR-SIRET', identifier: x.siret }] : [] })),
      services: items.flatMap((x) => x.services.map((s) => ({ id: s.id, organization_id: x.id, name: s.name, status: 'active', attribution: s.attribution || s.source }))),
      locations: located.map((x) => ({ id: `${x.id}:loc`, organization_id: x.id, location_type: 'physical', name: x.name, latitude: x.lat, longitude: x.lon,
        addresses: x.address || x.city ? [{ address_1: x.address, city: x.city, postal_code: x.postalCode, country: 'FR', address_type: 'physical' }] : [] })),
      service_at_locations: located.flatMap((x) => x.services.map((s) => ({ id: `${s.id}@loc`, service_id: s.id, location_id: `${x.id}:loc` }))),
    };
  }
  // cpsv-ap
  return {
    ...envelope,
    '@context': { cpsv: 'http://purl.org/vocab/cpsv#', cv: 'http://data.europa.eu/m8g/', dct: 'http://purl.org/dc/terms/', org: 'http://www.w3.org/ns/org#', skos: 'http://www.w3.org/2004/02/skos/core#' },
    '@graph': items.flatMap((x) => [
      { '@id': `urn:ada:organisation:${x.id}`, '@type': 'org:Organization', 'skos:prefLabel': x.name, 'dct:identifier': x.siret, 'dct:spatial': x.territory, 'dct:source': x.sourceUrl },
      ...x.services.map((s) => ({ '@id': `urn:ada:service:${s.id}`, '@type': 'cpsv:PublicService', 'dct:title': s.name, 'cv:hasCompetentAuthority': { '@id': `urn:ada:organisation:${x.id}` },
        'dct:spatial': x.territory, 'dct:source': s.link, 'dct:publisher': s.source })),
    ]),
  };
}
