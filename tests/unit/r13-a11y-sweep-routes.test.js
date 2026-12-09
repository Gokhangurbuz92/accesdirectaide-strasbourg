// R13 — the RGAA sweep (e2e-a11y/sweep) reads its route list from the router: every <Route path> must be inventoried with a surface and a concrete URL,
// so that a new page cannot escape the sweep silently.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { inventory, fill, surfaceOf, SKIP } from '../../e2e-a11y/sweep/routes.mjs';

const src = fs.readFileSync(new URL('../../src/pages/index.jsx', import.meta.url), 'utf8');
const C = { structure: { slug: 'st', id: 'st-id' }, aide: { id: 'aide-id' } };

describe('RGAA sweep route inventory', () => {
  const routes = inventory(src);
  it('lists every route path of the router once', () => {
    const declared = new Set([...src.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]));
    const leaf = new Set(routes.map((r) => r.path.split('/').pop()));
    for (const p of declared) expect(routes.some((r) => r.path === p) || leaf.has(p.split('/').pop()), p).toBe(true);
    expect(new Set(routes.map((r) => r.path)).size).toBe(routes.length);
    expect(routes.length).toBeGreaterThan(250);
  });
  it('resolves nested administration and professional routes to absolute paths', () => {
    const paths = routes.map((r) => r.path);
    for (const p of ['/admin/dashboard', '/admin/aides/:id', '/pro/rdv/agenda', '/pro/dossiers/documents/:versionId/imprimer', '/compte/parcours', '/partage', '/institution']) expect(paths).toContain(p);
    expect(paths.filter((p) => /^\/(dashboard|login|rdv)$/.test(p) && p !== '/login')).toEqual([]);
  });
  it('gives each route a surface and a concrete URL without parameters (or a written reason to skip it)', () => {
    for (const r of routes) {
      const u = fill(r.path, C);
      if (u === null) { expect(SKIP[r.path], r.path).toBeTruthy(); continue; }
      expect(u, r.path).toMatch(/^\//); expect(u, r.path).not.toMatch(/[:*]/);
    }
    expect(surfaceOf('/admin/login')).toBe('Admin-anon'); expect(surfaceOf('/admin/runs')).toBe('Admin');
    expect(surfaceOf('/pro/login')).toBe('Pro-anon'); expect(surfaceOf('/pro/dossiers')).toBe('Pro');
    expect(surfaceOf('/compte/coffre')).toBe('Citizen'); expect(surfaceOf('/aides')).toBe('Public');
    expect(fill('/structures/:slug', C)).toBe('/structures/st'); expect(fill('/admin/aides/:id', C)).toBe('/admin/aides/aide-id');
  });
});
