// R13: no reference to data·inclusion hosts that no longer resolve (www.data.inclusion.gouv.fr: NXDOMAIN, data.inclusion.beta.gouv.fr: retired).
// Official host checked live on 2026-12-10: https://data.inclusion.gouv.fr/ (HTTP 200).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const DEAD = /(?:www\.data\.inclusion\.gouv\.fr|(?<!emplois\.)\binclusion\.beta\.gouv\.fr)/;

describe('R13 dead data·inclusion domains', () => {
  it('the interop export references the official current host', async () => {
    const src = fs.readFileSync('api/lib/interop-export.js', 'utf8');
    expect(src).toContain("'data-inclusion': 'https://data.inclusion.gouv.fr/'");
    expect(src).not.toMatch(DEAD);
  });
  it('the i18n exceptions file does not name the retired beta host', () => {
    const src = fs.readFileSync('scripts/i18n-hardcoded-exceptions.json', 'utf8');
    expect(src).not.toMatch(/data\.inclusion\.beta\.gouv\.fr/);
    expect(src).not.toMatch(DEAD);
  });
});
