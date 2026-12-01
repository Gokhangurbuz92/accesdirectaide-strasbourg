/**
 * R11-X — directive 03 §7.8 / §7.9 (api/_services/pro-resources.js): the resource centre lists only items with an official / approved provenance, a
 * version and a verification date (or says the date is unknown, never « vérifié »); a draft trame is listed as not usable; generated content is never
 * shown as verified; the directory reads nothing about staff; a database failure is a truthful 503; the page keeps nothing in browser storage.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { allResources, cleanQuery, guidanceItems, isGenerated, isVerifiedItem, legislationItems, listDirectory, listResources, templateItems } from '../../api/_services/pro-resources.js';

describe('R11-X §7.8 resource centre', () => {
  const items = allResources();

  it('lists the three kinds from the repository reference files', () => {
    const kinds = new Set(items.map((i) => i.kind));
    expect([...kinds].sort()).toEqual(['GUIDANCE', 'LEGISLATION', 'TEMPLATE']);
    expect(items.filter((i) => i.kind === 'LEGISLATION').length).toBeGreaterThan(10);
    expect(items.filter((i) => i.kind === 'TEMPLATE').length).toBe(17);
  });

  it('every item has a provenance; every verified item has a date and an official URL or an approved ADA editorial review', () => {
    for (const it of items) {
      expect(it.provenance?.kind, it.id).toBeTruthy();
      expect(it.provenance?.publisher, it.id).toBeTruthy();
      if (it.verified) {
        expect(it.verifiedAt, it.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(Boolean((it.url && /^https:\/\/(www\.)?(legifrance\.gouv\.fr|service-public\.(gouv\.)?fr)\//.test(it.url)) || (it.provenance.kind === 'ADA_EDITORIAL' && it.reviewState === 'APPROVED')), it.id).toBe(true);
      }
      if (it.kind !== 'TEMPLATE') expect(it.url === null || /^https:\/\//.test(it.url)).toBe(true);
    }
  });

  it('the draft sector instrument is listed as NOT usable and never verified; approved trames link to the trames page', () => {
    const draft = items.find((i) => i.id === 'trame:projet_grille_autonomie');
    expect(draft).toMatchObject({ usable: false, verified: false, verifiedAt: null, link: null, reviewState: 'DRAFT_AWAITING_EXPERT' });
    const approved = items.filter((i) => i.kind === 'TEMPLATE' && i.usable);
    expect(approved.length).toBe(16);
    for (const t of approved) expect(t).toMatchObject({ verified: true, link: '/pro/dossiers/trames', reviewState: 'APPROVED' });
  });

  it('an item without a verification date is never verified (date stays null: « inconnue »)', () => {
    const [noDate] = legislationItems({ referenceDate: null, source: {}, references: [{ basis: 'CASF L1', code: 'CASF', articles: [{ num: 'L1', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000000000001', dateDebut: '2020-01-01' }] }] });
    expect(noDate.verifiedAt).toBeNull(); expect(isVerifiedItem(noDate)).toBe(false);
    const [unresolved] = legislationItems({ referenceDate: '2026-11-18', references: [{ basis: 'X 1', articles: [], unresolved: ['X 1'] }] });
    expect(unresolved).toMatchObject({ url: null, verifiedAt: null, resolved: false });
    const [gone] = guidanceItems({ aidFiches: [{ id: 'F1', title: 'Gone', url: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1', present: false, readAt: '2026-11-18' }] });
    expect(gone).toMatchObject({ verifiedAt: null, recheck: true }); expect(isVerifiedItem(gone)).toBe(false);
    const [offHost] = guidanceItems({ aidFiches: [{ id: 'F2', url: 'https://example.org/F2', present: true, readAt: '2026-11-18' }] });
    expect(offHost).toBeUndefined();   // not an official host: not listed at all
  });

  it('generated content is never presented as verified (dropped from the list)', () => {
    const gen = { id: 'x', kind: 'GUIDANCE', url: 'https://www.service-public.gouv.fr/x', verifiedAt: '2026-11-18', provenance: { kind: 'AI_GENERATED', publisher: 'model' } };
    expect(isGenerated(gen)).toBe(true); expect(isVerifiedItem(gen)).toBe(false);
    const read = (rel) => (rel.endsWith('legal-articles.index.v1.json') ? { references: [] } : rel.endsWith('rights-public-view.v1.json') ? { aidFiches: [] } : rel.endsWith('index.v1.json')
      ? { trames: [{ key: 'genx', version: '1', file: 'genx.json', reviewState: 'APPROVED' }] } : { reviewState: 'APPROVED', reviewedAt: '2026-12-01', source: { kind: 'LLM_DRAFT' }, label: { fr: 'G' } });
    expect(allResources({ read })).toEqual([]);
    // a trame whose own file is not APPROVED is not usable even if the index says so
    const [t] = templateItems({ trames: [{ key: 'k', version: '1', file: 'k.json', reviewState: 'APPROVED' }] }, () => ({ reviewState: 'DRAFT', source: { kind: 'ADA_EDITORIAL' } }));
    expect(t.usable).toBe(false);
  });

  it('filters by kind and text server-side, paginates; unreadable reference files are a truthful 503', () => {
    const legis = listResources({ kind: 'LEGISLATION' });
    expect(legis.items.every((i) => i.kind === 'LEGISLATION')).toBe(true);
    const rsa = listResources({ q: 'L262' });
    expect(rsa.total).toBeGreaterThan(0);
    expect(listResources({ q: '<script>' }).total).toBe(0);
    expect(listResources({ page: 1 }).items.length).toBeLessThanOrEqual(25);
    const broken = listResources({}, { read: () => { throw new Error('ENOENT'); } });
    expect(broken).toMatchObject({ ok: false, status: 503, code: 'SERVICE_UNAVAILABLE' });
  });

  it('cleanQuery removes markup characters and control characters', () => {
    expect(cleanQuery('<b>a\u0000b</b>')).toBe('bab/b');
    expect(cleanQuery('x'.repeat(200)).length).toBe(80);
  });
});

describe('R11-X §7.9 directory', () => {
  it('a database failure answers 503, never an empty « no result » list', async () => {
    const db = { execute: vi.fn().mockRejectedValue(new Error('connection refused')) };
    const out = await listDirectory({}, { db });
    expect(out).toMatchObject({ ok: false, status: 503, code: 'SERVICE_UNAVAILABLE' });
  });

  it('the query never selects a staff table column (no ProUser name, e-mail, agenda or schedule)', async () => {
    let text = '';
    const db = { execute: vi.fn(async (q) => { text = JSON.stringify(q); return { rows: [] }; }) };
    const out = await listDirectory({ q: 'accueil', domain: 'logement', commune: '67000' }, { db });
    expect(out.ok).toBe(true); expect(out.services).toEqual([]);
    expect(text).not.toMatch(/ProAvailability|ProTimeOff|ProAppointment|first_name|last_name|"name"/);
    expect(text).toContain('verification_status');   // the strict public visibility rule
    expect(out.collaboration.map((c) => c.to)).toEqual(['/pro/orientations', '/pro/orientations-sociales', '/pro/selections']);
  });
});

describe('R11-X §7.8 / §7.9 screens', () => {
  it('keep nothing in browser storage and use the shared degraded state', () => {
    for (const f of ['src/pages/pro/Resources.jsx', 'src/pages/pro/Directory.jsx']) {
      const src = fs.readFileSync(path.join(process.cwd(), f), 'utf8');
      expect(src, f).not.toMatch(/localStorage|sessionStorage|indexedDB/);
      expect(src, f).toContain('DegradedNotice');
      expect(src, f).toContain('rel="noopener noreferrer"');
    }
  });
});
