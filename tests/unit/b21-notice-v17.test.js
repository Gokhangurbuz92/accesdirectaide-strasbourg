// B21 (proposed 30/11/2026): notice v17 = approved v16 with one change — the shared-file retention line without « durée proposée, à approuver ».
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as L from '../../src/config/legal-drafts.js';

const doc = (list) => list.find((d) => d.id === 'notice-confidentialite');
const flat = (d) => d.sections.map((s) => JSON.stringify({ id: s.id, title: s.title, paras: s.paras, items: s.items }));

describe('B21 — notice v17', () => {
  const v16 = doc(L.LEGAL_DRAFT_DOCUMENTS_TG_NOTICE); const v17 = doc(L.LEGAL_DRAFT_DOCUMENTS_V17_NOTICE);
  it('the only difference from v16 is the shared-file retention line', () => {
    const a = flat(v16); const b = flat(v17);
    expect(b).toHaveLength(a.length);
    const diff = a.map((x, i) => (x === b[i] ? null : v16.sections[i].id)).filter(Boolean);
    expect(diff).toEqual(['retention']);
    const r16 = v16.sections.find((s) => s.id === 'retention'); const r17 = v17.sections.find((s) => s.id === 'retention');
    const changed = r16.items.map((t, i) => (t === r17.items[i] ? null : i)).filter((x) => x !== null);
    expect(changed).toEqual([36]);
    expect(r16.items[36]).toContain('(durée proposée, à approuver)');
    expect(r17.items[36]).toBe(r16.items[36].replace(' (durée proposée, à approuver)', ''));
    expect(r17.items[36]).toMatch(/effacés 30 jours après la date de fin que vous avez fixée ;/);
  });
  it('is proposed (not approved) and comes after v16', () => {
    expect(L.LEGAL_DRAFTS_V17_NOTICE_STATUS).toMatch(/^PROPOSED/);
    const v = L.LEGAL_DRAFT_VERSIONS; expect(v.indexOf(L.LEGAL_DRAFTS_V17_NOTICE)).toBeGreaterThan(v.indexOf(L.LEGAL_DRAFTS_TG_NOTICE));
    expect(L.approvedAtLeast('notice-confidentialite', L.LEGAL_DRAFTS_V17_NOTICE, 'notice-confidentialite@v16-2026-11-25')).toBe(false);
  });
  it('translations: the new line in 5 languages without the marker', () => {
    for (const l of ['en', 'tr', 'de', 'ar', 'uk']) {
      const j = JSON.parse(fs.readFileSync(`src/i18n/locales/${l}/legaldraft.json`, 'utf8'));
      expect(j['privacyNotice.retention.dossiers_v17'], l).toBeTruthy();
      expect(j['privacyNotice.retention.dossiers_v17'].length, l).toBeLessThan(j['privacyNotice.retention.dossiers_v15'].length);
    }
  });
});
