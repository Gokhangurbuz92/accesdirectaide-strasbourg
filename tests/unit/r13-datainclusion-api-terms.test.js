// R13 (D05): the data·inclusion API terms in code — Soliguide excluded, professional-only services never public, API refused where deployed until the
// « détailler on click » term is built. No network: fetch is a stub; the token is a placeholder.
import { describe, it, expect } from 'vitest';
import { apiStructures, apiServices, API_TERMS, apiTermsMet } from '../../api/_services/verification/datainclusion.js';

const page = (items) => new Response(JSON.stringify({ items, total: items.length, page: 1, size: items.length, pages: 1 }), { status: 200 });
const place = (id, source) => ({ id, source, nom: 'Lieu', siret: '77564183000440', code_postal: '67000', code_insee: '67482' });
const service = (id, source, mobilisable_par) => ({ id, source, structure_id: `${source}--s`, nom: 'Service', thematiques: [], mobilisable_par });

describe('R13 data·inclusion API terms', () => {
  it('records the three terms; the detail-on-click term is not built, so the terms are not all met', () => {
    expect(Object.keys(API_TERMS)).toEqual(['SOLIGUIDE_EXCLUDED', 'PRO_ONLY_NOT_PUBLIC', 'DETAIL_ROUTE_ON_CLICK']);
    expect(API_TERMS.DETAIL_ROUTE_ON_CLICK).toBe('not_implemented');
    expect(apiTermsMet()).toBe(false);
  });

  it('refuses the API in Production and Preview even with a token (nothing requested)', async () => {
    for (const VERCEL_ENV of ['production', 'preview']) {
      let called = 0;
      const r = await apiStructures({ env: { DATA_INCLUSION_API_TOKEN: 'placeholder', VERCEL_ENV }, fetchImpl: async () => { called += 1; return page([]); } });
      expect(r).toMatchObject({ ok: false, code: 'API_TERMS_NOT_MET' });
      expect(called).toBe(0);
    }
  });

  it('LAB dry-run: Soliguide places and services are dropped, professional-only services are dropped', async () => {
    const env = { DATA_INCLUSION_API_TOKEN: 'placeholder' };
    const s = await apiStructures({ env, fetchImpl: async () => page([place('dora--a', 'dora'), place('soliguide--b', 'soliguide')]) });
    expect(s.items.map((x) => x.id)).toEqual(['dora--a']);
    const v = await apiServices({ env, fetchImpl: async () => page([service('dora--1', 'dora', ['usagers', 'professionnels']), service('dora--2', 'dora', ['professionnels']), service('soliguide--3', 'soliguide', ['usagers']), service('dora--4', 'dora', undefined)]) });
    expect(v.ok).toBe(true);
    expect(v.items.length).toBe(2);
    expect(v.items.map((x) => x.structureId)).toEqual(['dora--s', 'dora--s']);
  });
});
