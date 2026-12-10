/**
 * R12.1 D1-§11B-06 (CC:OPP-07) and D1-§12-08 — versioned interop exports of the public directory (data·inclusion, HSDS 3.0, CPSV-AP) with
 * organisation / service / location preserved, licence and attribution, API version negotiation with backward compatibility, and country / territory
 * scoping that never presents French records (or French entitlement semantics) for another jurisdiction. Contract tests freeze the v1 fields.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { throw new Error('database touched'); } }) }));

import { API_VERSIONS, applyVersionHeaders, negotiateApiVersion } from '../../api/lib/api-versioning.js';
import { INTEROP_FORMATS, INTEROP_V1_CONTRACT, JURISDICTIONS, buildInteropExport, interopOpen, resolveJurisdiction } from '../../api/lib/interop-export.js';
import handler from '../../api/_handlers/public/interop.js';

const STRUCT = {
  id: 's1', nom: 'Centre social Hautepierre', siret: '12345678900011', type_structure: 'CENTRE_SOCIAL', description_courte: 'Accueil et accompagnement.',
  adresse: '1 rue Exemple', code_postal: '67200', ville: 'Strasbourg', departement: '67', latitude: 48.59, longitude: 7.70, site_web: 'https://cs.example.fr',
  email: 'directrice.personnelle@example.fr', telephone: '0612345678', services: ['Accès aux droits', 'Aide administrative'],
  source_url: 'https://annuaire.example.gouv.fr/s1', source_annuaire: 'annuaire-service-public', date_verification: new Date('2026-11-30T10:00:00Z'),
  updatedAt: new Date('2026-12-01T10:00:00Z'),
  services_externes: { export: '2026-11-01', licence: 'etalab-2.0', services: [{ nom: 'Permanence numérique', producerLabel: 'France Services', attribution: 'data·inclusion / France Services', link: 'https://x.example/s' }] },
};
const NOW = new Date('2026-12-07T10:00:00Z');

describe('API versioning (D1-§12-08)', () => {
  it('current version 1; default, header and query forms negotiate to 1', () => {
    expect(API_VERSIONS.current).toBe('1');
    expect(negotiateApiVersion({ headers: {}, query: {} })).toEqual({ ok: true, version: '1' });
    expect(negotiateApiVersion({ headers: { 'accept-version': 'v1' }, query: {} })).toEqual({ ok: true, version: '1' });
    expect(negotiateApiVersion({ headers: {}, query: { v: '1.0' } })).toEqual({ ok: true, version: '1' });
  });

  it('an unknown version is refused (406) with the supported list, never silently served another shape', () => {
    const out = negotiateApiVersion({ headers: { 'accept-version': '2' }, query: {} });
    expect(out).toMatchObject({ ok: false, status: 406, error: 'API_VERSION_NOT_SUPPORTED', supported: ['1'] });
  });

  it('responses name their version and vary on the request header; a deprecated version gets Deprecation and Sunset', () => {
    const headers = {}; const res = { setHeader: (k, v) => { headers[k] = v; } };
    applyVersionHeaders(res, '1');
    expect(headers).toEqual({ 'X-ADA-API-Version': '1', Vary: 'Accept-Version' });
    const h2 = {}; applyVersionHeaders({ setHeader: (k, v) => { h2[k] = v; } }, '0', { deprecated: { 0: '2027-06-30' } });
    expect(h2).toMatchObject({ Deprecation: 'true', Sunset: new Date('2027-06-30T00:00:00Z').toUTCString() });
  });
});

describe('international scoping (D1-§12-08)', () => {
  it('only France is covered, with the Bas-Rhin territory; another country gets no French record', () => {
    expect(Object.keys(JURISDICTIONS)).toEqual(['FR']);
    expect(resolveJurisdiction({})).toMatchObject({ ok: true, country: 'FR' });
    expect(resolveJurisdiction({ country: 'fr' })).toMatchObject({ ok: true, country: 'FR' });
    expect(resolveJurisdiction({ country: 'DE' })).toMatchObject({ ok: false, status: 404, error: 'JURISDICTION_NOT_COVERED' });
    expect(resolveJurisdiction({ country: 'FR', territory: 'FR-68' })).toMatchObject({ ok: false, error: 'JURISDICTION_NOT_COVERED' });
  });

  it('every export states its jurisdiction and that it states no entitlement (French law, the competent body decides)', () => {
    for (const format of INTEROP_FORMATS) {
      const out = buildInteropExport(format, [STRUCT], { now: NOW });
      expect(out.jurisdiction).toEqual({ country: 'FR', territories: ['FR-67'], legalSystem: 'FR' });
      expect(out.legalSemantics).toMatchObject({ entitlement: 'NOT_STATED' });
    }
  });
});

describe('versioned interop exports (D1-§11B-06)', () => {
  it('three formats, each with schema, format version, licence and attribution', () => {
    expect(INTEROP_FORMATS).toEqual(['data-inclusion', 'hsds', 'cpsv-ap']);
    for (const format of INTEROP_FORMATS) {
      const out = buildInteropExport(format, [STRUCT], { now: NOW });
      expect(out).toMatchObject({ schema: 'ada.interop.v1', apiVersion: '1', format, generatedAt: NOW.toISOString() });
      expect(out.formatVersion).toEqual(expect.any(String));
      expect(out.licence).toEqual({ id: 'etalab-2.0', url: 'https://www.data.gouv.fr/pages/legal/licences/etalab-2-0' });
      expect(out.attribution).toContain('AccesDirectAide');
    }
  });

  it('never exports a personal contact (e-mail, telephone) nor internal review fields', () => {
    for (const format of INTEROP_FORMATS) {
      const s = JSON.stringify(buildInteropExport(format, [{ ...STRUCT, verified_by: 'agent@ada.fr', publication_hold: 'x' }], { now: NOW }));
      expect(s).not.toContain('directrice.personnelle');
      expect(s).not.toContain('0612345678');
      expect(s).not.toContain('agent@ada.fr');
    }
  });

  it('data·inclusion: structures and services linked by structure_id, the source kept on each record, external services keep their producer', () => {
    const out = buildInteropExport('data-inclusion', [STRUCT], { now: NOW });
    expect(out.structures).toHaveLength(1);
    expect(out.structures[0]).toMatchObject({ id: 's1', siret: '12345678900011', nom: 'Centre social Hautepierre', commune: 'Strasbourg', code_postal: '67200',
      adresse: '1 rue Exemple', latitude: 48.59, longitude: 7.7, site_web: 'https://cs.example.fr', source: 'annuaire-service-public', lien_source: 'https://annuaire.example.gouv.fr/s1' });
    expect(out.services.map((s) => [s.structure_id, s.nom])).toEqual([['s1', 'Accès aux droits'], ['s1', 'Aide administrative'], ['s1', 'Permanence numérique']]);
    expect(out.services[2]).toMatchObject({ source: 'France Services', attribution: 'data·inclusion / France Services' });
  });

  it('HSDS: organization, service, location, service_at_location — every id reference resolves', () => {
    const out = buildInteropExport('hsds', [STRUCT], { now: NOW });
    const orgs = new Set(out.organizations.map((o) => o.id)); const svc = new Set(out.services.map((s) => s.id)); const loc = new Set(out.locations.map((l) => l.id));
    expect(out.organizations[0]).toMatchObject({ id: 's1', name: 'Centre social Hautepierre', website: 'https://cs.example.fr', identifiers: [{ identifier_scheme: 'FR-SIRET', identifier: '12345678900011' }] });
    expect(out.locations[0]).toMatchObject({ organization_id: 's1', location_type: 'physical', latitude: 48.59, longitude: 7.7,
      addresses: [{ address_1: '1 rue Exemple', city: 'Strasbourg', postal_code: '67200', country: 'FR', address_type: 'physical' }] });
    for (const s of out.services) expect(orgs.has(s.organization_id)).toBe(true);
    expect(out.service_at_locations.length).toBe(out.services.length);
    for (const x of out.service_at_locations) { expect(svc.has(x.service_id)).toBe(true); expect(loc.has(x.location_id)).toBe(true); }
  });

  it('CPSV-AP: JSON-LD graph of services with their competent organisation and spatial coverage', () => {
    const out = buildInteropExport('cpsv-ap', [STRUCT], { now: NOW });
    expect(out['@context']).toMatchObject({ cpsv: 'http://purl.org/vocab/cpsv#', dct: 'http://purl.org/dc/terms/' });
    const orgs = out['@graph'].filter((n) => n['@type'] === 'cv:PublicOrganisation' || n['@type'] === 'org:Organization');
    const services = out['@graph'].filter((n) => n['@type'] === 'cpsv:PublicService');
    expect(orgs).toHaveLength(1);
    expect(services).toHaveLength(3);
    for (const s of services) { expect(s['cv:hasCompetentAuthority']).toEqual({ '@id': orgs[0]['@id'] }); expect(s['dct:spatial']).toBe('FR-67'); }
  });

  it('a structure without a location gives an organisation and services but no location (nothing invented)', () => {
    const out = buildInteropExport('hsds', [{ ...STRUCT, adresse: null, code_postal: null, ville: null, latitude: null, longitude: null }], { now: NOW });
    expect(out.locations).toEqual([]); expect(out.service_at_locations).toEqual([]); expect(out.services).toHaveLength(3);
  });

  it('backward compatibility: the v1 field contract is frozen (fields may be added in v1, never removed or renamed)', () => {
    expect(INTEROP_V1_CONTRACT).toEqual({
      'data-inclusion': { structures: ['id', 'siret', 'nom', 'typologie', 'presentation_resume', 'adresse', 'code_postal', 'commune', 'latitude', 'longitude', 'site_web', 'date_maj', 'source', 'lien_source', 'territoire'],
        services: ['id', 'structure_id', 'nom', 'source', 'attribution', 'lien_source'] },
      hsds: { organizations: ['id', 'name', 'description', 'website', 'identifiers'], services: ['id', 'organization_id', 'name', 'status', 'attribution'],
        locations: ['id', 'organization_id', 'location_type', 'name', 'latitude', 'longitude', 'addresses'], service_at_locations: ['id', 'service_id', 'location_id'] },
      'cpsv-ap': { '@graph': ['@id', '@type'] },
    });
    for (const [format, parts] of Object.entries(INTEROP_V1_CONTRACT)) {
      const out = buildInteropExport(format, [STRUCT], { now: NOW });
      for (const [part, fields] of Object.entries(parts)) {
        expect(out[part].length, `${format}.${part}`).toBeGreaterThan(0);
        for (const row of out[part]) for (const f of fields) expect(Object.prototype.hasOwnProperty.call(row, f), `${format}.${part}.${f}`).toBe(true);
      }
    }
  });
});

describe('GET /api/public/interop', () => {
  const call = async (query = {}, headers = {}, env = { ADA_INTEROP_EXPORT: 'open' }, rows = [STRUCT]) => {
    const out = { status: 0, body: null, headers: {} };
    const res = { setHeader: (k, v) => { out.headers[k] = v; }, status: (s) => { out.status = s; return res; }, json: (b) => { out.body = b; return res; } };
    await handler({ method: 'GET', query, headers, socket: {} }, res, { env, load: async () => rows, rateLimit: async () => ({ allowed: true }), now: NOW });
    return out;
  };

  it('closed (404) unless ADA_INTEROP_EXPORT=open — nothing read', async () => {
    const load = vi.fn();
    const out = { status: 0 }; const res = { setHeader() {}, status: (s) => { out.status = s; return res; }, json: () => res };
    await handler({ method: 'GET', query: {}, headers: {} }, res, { env: {}, load });
    expect(out.status).toBe(404); expect(load).not.toHaveBeenCalled();
    expect(interopOpen({})).toBe(false); expect(interopOpen({ ADA_INTEROP_EXPORT: 'open' })).toBe(true);
  });

  it('serves the requested format with its version headers', async () => {
    const out = await call({ format: 'hsds' }, { 'accept-version': '1' });
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({ schema: 'ada.interop.v1', format: 'hsds' });
    expect(out.headers['X-ADA-API-Version']).toBe('1');
  });

  it('refuses an unknown format, an unknown parameter, an unsupported version and an uncovered country', async () => {
    expect((await call({ format: 'xml' })).status).toBe(400);
    expect((await call({ format: 'hsds', q: 'x' })).body).toMatchObject({ error: 'QUERY_PARAMETER_NOT_ACCEPTED' });
    expect((await call({ format: 'hsds' }, { 'accept-version': '9' })).status).toBe(406);
    const de = await call({ format: 'hsds', country: 'DE' });
    expect(de.status).toBe(404); expect(de.body).toMatchObject({ error: 'JURISDICTION_NOT_COVERED' });
  });

  it('only GET / HEAD', async () => {
    const out = { status: 0 }; const res = { setHeader() {}, status: (s) => { out.status = s; return res; }, json: () => res };
    await handler({ method: 'POST', query: {}, headers: {} }, res, { env: { ADA_INTEROP_EXPORT: 'open' }, load: async () => [] });
    expect(out.status).toBe(405);
  });
});
