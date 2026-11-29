// A9 (29/11/2026): the special family authorisation (R3, 24/11: verified again after 365 days) is an approved duration — the administrator's text no
// longer says « proposed, to be approved », in any language. The notice's own shared-file line (v15/v16) is NOT changed here: those texts are frozen
// as approved (tg-notice-v16 hash test); its marker goes in the next notice version, with the owner's approval.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const MARKER = /à approuver|to be approved|onaya tabi|zu genehmigen|بانتظار الموافقة|затвердж/i;
const read = (l, f) => JSON.parse(fs.readFileSync(`src/i18n/locales/${l}/${f}.json`, 'utf8'));

describe('A9 — approved durations carry no draft marker in the administrator texts', () => {
  it('the special family authorisation (6 languages)', () => {
    expect(fs.readFileSync('src/pages/admin/k5/LegalProtection.jsx', 'utf8')).not.toMatch(/durée proposée, à approuver/);
    for (const l of ['en', 'tr', 'de', 'ar', 'uk']) expect(read(l, 'legalprotection')['admin.special'], l).not.toMatch(MARKER);
  });
});
