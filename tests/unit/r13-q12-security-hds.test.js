// R13 Q12 D11: the security page names the documents' certified hoster factually (Scalingo HDS) and says ADA itself is not HDS-certified, in six languages
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

describe('R13 Q12 D11 Security page — Scalingo HDS line', () => {
  it('the French default names Scalingo, osc-fr1 and that ADA is not certified', () => {
    const src = fs.readFileSync('src/pages/Security.jsx', 'utf8');
    expect(src).toContain('legal:security.technical.documentsHds');
    expect(src).toMatch(/Scalingo SAS, hébergeur certifié de données de santé \(France, région osc-fr1\)\. AccesDirectAide lui-même n’est pas certifié HDS\./);
  });
  it.each(['en', 'tr', 'ar', 'de', 'uk'])('%s carries the same facts', (l) => {
    const v = JSON.parse(fs.readFileSync(`src/i18n/locales/${l}/legal.json`, 'utf8'))['security.technical.documentsHds'];
    expect(v).toMatch(/Scalingo SAS/);
    expect(v).toMatch(/osc-fr1/);
    expect(v).toMatch(/HDS/);
    expect(v).toMatch(/AccesDirectAide/);
  });
});
