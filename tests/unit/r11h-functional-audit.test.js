import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

// R11-H functional / cross-surface audit — regression guards for the wording and state findings fixed in wtHFUN (AUD-019, AUD-2xx)
const read = (p) => fs.readFileSync(p, 'utf8');
const LANGS = ['en', 'de', 'tr', 'uk', 'ar'];

describe('AUD-019 — no « l’équipe ADA » on the professional and institution side (a single operator runs ADA)', () => {
  it('French defaults of the Pro / institution pages name AccesDirectAide, never a team', () => {
    for (const f of ['src/pages/pro/Structure.jsx', 'src/pages/pro/JobListings.jsx', 'src/pages/pro/CollectiveActions.jsx', 'src/pages/pro/Guide.jsx',
      'src/pages/pro/RdvLayout.jsx', 'src/pages/institution/Recuperation.jsx']) {
      expect(read(f), f).not.toMatch(/équipe (d’|d')?ADA/);
    }
  });
  it('the five translations of the same namespaces carry no « ADA team » either', () => {
    const team = /ADA team|ADA-Team|ADA ekib|команд\S* (ADA|AccesDirectAide)|Команда AccesDirectAide|فريق ADA/;
    for (const l of LANGS) for (const ns of ['pro', 'collective', 'employment', 'institution', 'proguide']) {
      const p = `src/i18n/locales/${l}/${ns}.json`;
      expect(read(p), p).not.toMatch(team);
    }
  });
});
