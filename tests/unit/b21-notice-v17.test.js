// B21 (proposed 30/11/2026): notice v17 = approved v16 with one change — the shared-file retention line without « durée proposée, à approuver ».
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as L from '../../src/config/legal-drafts.js';

const doc = (list) => list.find((d) => d.id === 'notice-confidentialite');

describe('B21 — notice v17', () => {
  const v16 = doc(L.LEGAL_DRAFT_DOCUMENTS_TG_NOTICE); const v17 = doc(L.LEGAL_DRAFT_DOCUMENTS_V17_NOTICE);
  it('differs from v16 only in the shared-file retention line (B21) and the P8 opening text (B4)', () => {
    const ids = (d) => d.sections.map((s) => s.id);
    expect(ids(v17)).toEqual(ids(v16));
    const changed = v16.sections.filter((s, i) => JSON.stringify(s) !== JSON.stringify(v17.sections[i])).map((s) => s.id);
    expect(changed).toEqual(['purposes', 'purposes-later', 'retention', 'recipients']);
    const sec = (d, id) => d.sections.find((s) => s.id === id);
    // purposes: v16 + P8 at the end
    expect(sec(v17, 'purposes').items.slice(0, -1)).toEqual(sec(v16, 'purposes').items);
    expect(sec(v17, 'purposes').items.at(-1)).toMatch(/^P8 — .*\(lorsque cette fonction est ouverte\).*art\. 6, 1, a ; art\. 9, 2, a/);
    // purposes-later: only the closed P8 line removed
    expect(sec(v17, 'purposes-later').items).toEqual(sec(v16, 'purposes-later').items.filter((t) => !t.startsWith('P8 —')));
    // retention: 36 without the marker, P8 line added, « not open » list without the referrals; everything else identical
    const r16 = sec(v16, 'retention').items; const r17 = sec(v17, 'retention').items;
    expect(r17[36]).toBe(r16[36].replace(' (durée proposée, à approuver)', ''));
    expect(r17.at(-1)).toBe(r16[39].replace('orientations de dossiers entre professionnels, ', ''));
    expect(r17[39]).toMatch(/^Orientations de dossiers entre professionnels \(lorsque cette fonction est ouverte\)/);
    expect([...r17.slice(0, 36), ...r17.slice(37, 39)]).toEqual([...r16.slice(0, 36), ...r16.slice(37, 39)]);
    // recipients: the partner paragraph only, now « sont ouvertes … section 3 »
    const p16 = sec(v16, 'recipients').paras; const p17 = sec(v17, 'recipients').paras;
    expect(p17.map((t, i) => (t === p16[i] ? null : i)).filter((x) => x !== null)).toEqual([7]);
    expect(p17[7]).toMatch(/lorsque les orientations entre professionnels sont ouvertes \(section 3, P8\)/);
  });
  it('is approved by the owner (01/12/2026) and comes after v16; in force only once VITE_LEGAL_DOCS_APPROVED_VERSION names it', () => {
    expect(L.LEGAL_DRAFTS_V17_NOTICE_STATUS).toMatch(/^APPROVED — approuvée le 01\/12\/2026/);
    const v = L.LEGAL_DRAFT_VERSIONS; expect(v.indexOf(L.LEGAL_DRAFTS_V17_NOTICE)).toBeGreaterThan(v.indexOf(L.LEGAL_DRAFTS_TG_NOTICE));
    expect(L.approvedAtLeast('notice-confidentialite', L.LEGAL_DRAFTS_V17_NOTICE, 'notice-confidentialite@v16-2026-11-25')).toBe(false);
  });
  it('translations: the new line in 5 languages without the marker', () => {
    for (const l of ['en', 'tr', 'de', 'ar', 'uk']) {
      const j = JSON.parse(fs.readFileSync(`src/i18n/locales/${l}/legaldraft.json`, 'utf8'));
      expect(j['privacyNotice.retention.dossiers_v17'], l).toBeTruthy();
      for (const k of ['privacyNotice.purposes.p8_v17', 'privacyNotice.retention.p8_v17', 'privacyNotice.retention.not_open_v17', 'privacyNotice.recipients.partner_v17']) expect(j[k], `${l} ${k}`).toBeTruthy();
      expect(j['privacyNotice.retention.dossiers_v17'].length, l).toBeLessThan(j['privacyNotice.retention.dossiers_v15'].length);
    }
  });
});
