// @vitest-environment jsdom
/**
 * R13.2 — licence gaps of the Q09 licence review (§ 5B a–g):
 *  a/b  the third-party notices and the production licence report are regenerated from the current lockfile (no @vercel/analytics, @vercel/speed-insights);
 *  c    /licences-tiers.txt is linked from the legal notice (§ 3) and from /sources;
 *  d    no dead Licence Ouverte link (etalab.gouv.fr/licence-ouverte-open-licence/ now redirects to the data.gouv.fr home page) anywhere in the code or data;
 *  e    the map credits « © OpenStreetMap contributors » with the copyright page;
 *  f    /sources names FINESS, opendata.strasbourg.eu, OpenStreetMap and the SIWIS voice with their licences;
 *  g    sources/manifest.json (read by no code) no longer asserts licences nobody checked.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.resetModules(); });

async function renderPage(file, at) {
  const mod = await import(/* @vite-ignore */ `../../src/pages/${file}`);
  return render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [at] }, createElement(mod.default))));
}

const DEAD_LO = 'etalab.gouv.fr/licence-ouverte-open-licence';
const LO2 = 'https://www.data.gouv.fr/pages/legal/licences/etalab-2-0';

describe('R13.2 licences (Q09 § 5B)', () => {
  it('a/b: the notices and the report come from the current production tree — the removed Vercel packages are gone, nothing to review', () => {
    const notices = readFileSync('public/licences-tiers.txt', 'utf8');
    expect(notices).not.toMatch(/@vercel\/(analytics|speed-insights)@/);
    expect(notices).toMatch(/^Accès Direct Aide — composants tiers/);
    const report = JSON.parse(readFileSync('docs/reports/licences-production.json', 'utf8'));
    expect(report.items.map((/** @type {{ name: string }} */ i) => i.name)).not.toEqual(expect.arrayContaining(['@vercel/analytics']));
    expect(report.items.map((/** @type {{ name: string }} */ i) => i.name)).not.toContain('@vercel/speed-insights');
    expect(report.toReview).toEqual([]);
    expect(report.byLicence['MPL-2.0']).toBeUndefined();
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(Object.keys({ ...pkg.dependencies })).not.toContain('@vercel/analytics');
  });

  it('c: the legal notice (§ 3) links the third-party notices and the sources page', async () => {
    await renderPage('MentionsLegales.jsx', '/mentions-legales');
    const p = screen.getByTestId('legal-third-party-notices');
    const hrefs = [...p.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/licences-tiers.txt', '/sources']);
    expect(p).toHaveTextContent('Composants tiers et licences');
  });

  it('c/f: /sources names the reused data and contents with their licences and links the software notices', async () => {
    await renderPage('Sources.jsx', '/sources');
    const block = screen.getByTestId('sources-data-licences');
    for (const name of ['FINESS', 'opendata.strasbourg.eu', 'OpenStreetMap', 'ODbL', 'siwis', 'CC BY 4.0', 'Licence Ouverte 2.0']) expect(block).toHaveTextContent(name);
    const hrefs = [...block.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(expect.arrayContaining([
      'https://www.data.gouv.fr/datasets/finess-structures-1', LO2, 'https://www.accesdirectaide.fr/licences-tiers.txt',
    ]));
    // QA DTA-B83: every external link of /sources is an official site (or the service's own address); the AGPL engine source is the one exception
    const OFFICIAL = /(^|\.)(data\.gouv\.fr|gouv\.fr|accesdirectaide\.fr|service-public\.fr|caf\.fr|ameli\.fr|francetravail\.fr|beta\.gouv\.fr|defenseurdesdroits\.fr|cnil\.fr)$/;
    for (const h of hrefs.filter((x) => /^https?:/.test(x))) expect(new URL(h).hostname).toMatch(OFFICIAL);
    expect(screen.getByTestId('sources-third-party-notices')).toHaveAttribute('href', 'https://www.accesdirectaide.fr/licences-tiers.txt');
  });

  it('c/f: the new labels exist in the five translations', () => {
    const about = ['sourcespage.licences.title', 'sourcespage.licences.finess', 'sourcespage.licences.dataset', 'sourcespage.licences.strasbourg', 'sourcespage.licences.osm',
      'sourcespage.licences.siwis', 'sourcespage.licences.lo_text', 'sourcespage.licences.software', 'sourcespage.licences.software_hint'];
    const legal = ['mentions.content.thirdParty', 'mentions.content.thirdPartyLink', 'mentions.content.dataSourcesHint', 'mentions.content.dataSourcesLink'];
    for (const lang of ['en', 'tr', 'ar', 'de', 'uk']) {
      const a = JSON.parse(readFileSync(`src/i18n/locales/${lang}/about.json`, 'utf8'));
      const l = JSON.parse(readFileSync(`src/i18n/locales/${lang}/legal.json`, 'utf8'));
      for (const k of about) expect(a[k], `${lang} about:${k}`).toBeTruthy();
      for (const k of legal) expect(l[k], `${lang} legal:${k}`).toBeTruthy();
    }
  });

  it('d: no dead Licence Ouverte link in the code, the data or the tests (the 2.0 records point to the data.gouv.fr licence page)', () => {
    /** @type {string[]} */
    const hits = [];
    const walk = (/** @type {string} */ dir) => {
      for (const f of readdirSync(dir)) {
        if (['node_modules', '.git', 'dist', 'dist-real', 'docs'].includes(f)) continue;
        const p = path.join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(js|mjs|jsx|ts|tsx|json)$/.test(f) && p !== path.join('tests', 'unit', 'r132-licences.test.jsx') && readFileSync(p, 'utf8').includes(DEAD_LO)) hits.push(p);
      }
    };
    for (const d of ['api', 'src', 'scripts', 'data', 'tests', 'sources']) walk(d);
    expect(hits).toEqual([]);
    return Promise.all([import('../../api/lib/interop-export.js'), import('../../api/_services/territorial-stats.js')]).then(([interop, stats]) => {
      expect(interop.LICENCE.url).toBe(LO2);
      expect(stats.OPEN_DATA_LICENCE.url).toBe(LO2);
    });
  });

  it('d: a Licence Ouverte v1.0 dataset (QPV list) points to the v1.0 text, not to 2.0', () => {
    const qpv = JSON.parse(readFileSync('data/reference/qpv-2024.v1.json', 'utf8'));
    expect(qpv.source.licence).toMatch(/v1\.0/);
    expect(qpv.source.licenceUrl).toBe('https://www.data.gouv.fr/pages/legal/licences/etalab-1-0');
    const postal = JSON.parse(readFileSync('data/reference/postal-codes.v1.json', 'utf8'));
    expect(postal.source.licenceUrl).toBe(LO2);
  });

  it('e: the map credits « © OpenStreetMap contributors » with a link to the copyright page', async () => {
    const { TILE_ATTRIBUTION } = await import('../../src/components/StructureMap.jsx');
    expect(TILE_ATTRIBUTION).toBe('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>');
  });

  it('g: sources/manifest.json is read by no code and asserts no unverified licence', () => {
    const m = JSON.parse(readFileSync('sources/manifest.json', 'utf8'));
    const verified = new Set(['service-public-aides', 'service-public-demarches', 'strasbourg-opendata-structures', 'data-inclusion-referentiel']);
    for (const s of m.sources) {
      if (verified.has(s.id)) expect(s.license, s.id).toMatch(/Licence Ouverte .*(vérifié|lues? le|lu le)/);
      else expect(s.license, s.id).toBe('non vérifié');
    }
    expect(readFileSync('sources/README.md', 'utf8')).toMatch(/Legacy file, not read by any code/);
  });
});
