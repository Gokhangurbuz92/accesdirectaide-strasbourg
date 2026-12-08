/**
 * D-2026-12-02-01 (owner decision 02/12/2026): notice-confidentialite v19-2026-12-02, cgu-professionnel v14-2026-12-02, conditions-structures v11-2026-12-02
 * carry the French clauses the owner approved as DRAFTING decisions for Pilotage (P38) and Sélections d'orientation (P44). PROPOSED until the owner signs;
 * in force only once VITE_LEGAL_DOCS_APPROVED_VERSION names them. Pins: only these passages change, the earlier versions are untouched, the approved
 * French wording is present word for word, the five translations carry every new key, and the release preflight refuses an opening under an older text.
 * D0303 (03/12/2026): signed WITH RESERVATIONS on 03/12/2026; v19 / v14 / v11 are now pinned byte for byte (the signed PDF names them) and the audit
 * corrections are carried by notice v20 / cgu-professionnel v15 / conditions-structures v12 (tests/unit/d0303-legal-texts.test.js), which the preflight
 * now requires for Pilotage and Sélections.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as L from '../../src/config/legal-drafts.js';
import { d0212LegalChecks } from '../../scripts/release-preflight.mjs';

const sha = (/** @type {unknown} */ x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const keysOf = (/** @type {any} */ d) => Object.fromEntries(L.draftTextKeys(d));
const changed = (/** @type {any} */ a, /** @type {any} */ b) => { const x = keysOf(a); const y = keysOf(b); return Object.keys(y).filter((k) => x[k] !== y[k]).sort(); };
const N18 = L.LEGAL_DRAFT_DOCUMENTS_V18_NOTICE[0]; const N19 = L.LEGAL_DRAFT_DOCUMENTS_V19_NOTICE[0];
const P13 = L.LEGAL_DRAFT_DOCUMENTS_PRO_V13[0]; const P14 = L.LEGAL_DRAFT_DOCUMENTS_PRO_V14[0];
const S10 = L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V10[0]; const S11 = L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V11[0];
const CR01 = 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v18-2026-12-01,cgu-professionnel@v13-2026-12-01,conditions-structures@v10-2026-12-01';
const D0212 = 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v19-2026-12-02,cgu-professionnel@v14-2026-12-02,conditions-structures@v11-2026-12-02';
const D0303 = 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v20-2026-12-03,cgu-professionnel@v15-2026-12-03,conditions-structures@v12-2026-12-03';
const T5 = 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v21-2026-12-03,cgu-professionnel@v16-2026-12-03,conditions-structures@v13-2026-12-03';

describe('D-2026-12-02-01 legal texts', () => {
  it('three versions after CR-01, signed with reservations (03/12/2026); the rendered default stays CR-01 until the owner names them', () => {
    expect([N19.version, P14.version, S11.version]).toEqual(['v19-2026-12-02', 'v14-2026-12-02', 'v11-2026-12-02']);
    expect(L.LEGAL_DRAFT_VERSIONS.slice(-10, -7)).toEqual(['v19-2026-12-02', 'v14-2026-12-02', 'v11-2026-12-02']);   // D0303: v20 / v15 / v12 follow, then R12 T5 v21 / v16 / v13
    expect(L.LEGAL_DRAFTS_D0212_STATUS).toMatch(/^APPROVED WITH RESERVATIONS — dossier consolidé signé le 03\/12\/2026/);
    expect(L.LEGAL_DRAFTS_D0212_STATUS).toMatch(/v20 \/ cgu-professionnel v15 \/ conditions-structures v12/);
    expect(L.approvedVersionOf('notice-confidentialite', CR01)).toBe('v18-2026-12-01');
    expect([L.approvedVersionOf('notice-confidentialite', D0212), L.approvedVersionOf('cgu-professionnel', D0212), L.approvedVersionOf('conditions-structures', D0212)])
      .toEqual(['v19-2026-12-02', 'v14-2026-12-02', 'v11-2026-12-02']);
    for (const t of D0212.split(',')) expect(L.knownApprovalToken(t), t).toBe(true);
  });
  it('only the approved passages change; CR-01 versions are byte for byte unchanged', () => {
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_V18_NOTICE)).toBe('5325030ec6d60a0fdf5c53e0d60ece73b5e07434226f43adf67c81b704d70c08');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_PRO_V13)).toBe('31ef409ed11490571a7314d7a350855d0ed8e6530fc236a0766c752b2f3ece2b');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V10)).toBe('0fb04e6b5c3439ca0dfc3c7cd429296eecd3ec0ac76db0f3150f44c0d9ce6bb6');
    expect(changed(N18, N19)).toEqual(['purposes.p38_v19', 'purposes.p44_v19', 'retention.pilotage_v19', 'retention.selections_v19']);
    expect(changed(P13, P14)).toEqual(['use.pilotage_v14', 'use.selections_v14']);
    expect(changed(S10, S11)).toEqual(['roles.p5_v11']);
    // D0303: the versions the owner signed (with reservations) on 03/12/2026 stay byte for byte
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_V19_NOTICE)).toBe('34784d9540e6f326f568e08fd6c1db01b572ea3ec2742c4f100a47f3e4b22239');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_PRO_V14)).toBe('03ff49158deafa437c51568a8c7c8badedaee8485dade183f2b952902d4f52fa');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V11)).toBe('7e7ee57bf5542d74d25b2b36c46cd2bab5f5985e456bceff09e8407ab9c49e80');
  });
  it('the owner-approved French wording is there word for word (Pilotage, Sélections, warning)', () => {
    const added = [[N18, N19], [P13, P14], [S10, S11]].flatMap(([a, b]) => { const y = keysOf(b); return changed(a, b).map((k) => y[k]); });
    const all = added.join('\n');
    for (const phrase of [
      'AccesDirectAide agit en qualité de sous-traitant pour ce traitement, sans préjudice de ses responsabilités propres pour les autres traitements qu’il détermine.',
      'Ils ne constituent ni une décision relative aux droits des personnes ni un classement individuel automatisé des professionnels.',
      'Les journaux d’export sont conservés pendant douze mois. Les éventuels historiques effectivement anonymisés sont conservés pendant trois ans.',
      'Ces sélections ne déterminent pas l’éligibilité d’une personne à une prestation.',
      'Les notes de travail internes du professionnel ne sont pas communiquées par cette transmission.',
      'sélections indépendantes sont supprimées après douze mois sans utilisation substantielle ou confirmation de leur nécessité, ou quatre-vingt-dix jours après leur archivage.',
      'Dans une sélection non protégée, n’indiquez aucune information permettant d’identifier une personne : nom, coordonnées, numéro de dossier, situation médicale, handicap ou autre information confidentielle.',
    ]) expect(all, phrase).toContain(phrase);
    expect(all).not.toMatch(/\{\{|à décider|TODO/);
  });
  it('annex numbering: the v11 Pilotage / Sélections processor clause refers to annex 2E (2A/2B are art. 26 annexes, 2C the module-C art. 28 annex, 2D independent controllers), in all six languages', () => {
    expect(L.LEGAL_DRAFTS_STRUCTURES_V11_ROLE5).toContain('(annexe 2E)');
    expect(L.LEGAL_DRAFTS_STRUCTURES_V11_ROLE5).not.toMatch(/2B/);
    for (const l of ['en', 'de', 'tr', 'ar', 'uk']) {
      const v = JSON.parse(readFileSync(`src/i18n/locales/${l}/legaldraft.json`, 'utf8'))['structures.roles.p5_v11'];
      expect(v, l).toMatch(/2E\)/); expect(v, l).not.toMatch(/2[ABCD]\)/);
    }
  });
  it('the five translations carry every new key, with the same figures', () => {
    const keys = [...changed(N18, N19).map((k) => `privacyNotice.${k}`), ...changed(P13, P14).map((k) => `cguPro.${k}`), ...changed(S10, S11).map((k) => `structures.${k}`)];
    for (const l of ['en', 'de', 'tr', 'ar', 'uk']) {
      const j = JSON.parse(readFileSync(`src/i18n/locales/${l}/legaldraft.json`, 'utf8'));
      for (const k of keys) { expect(typeof j[k], `${l} ${k}`).toBe('string'); expect(j[k].length, `${l} ${k}`).toBeGreaterThan(80); }
      expect(j['privacyNotice.purposes.p38_v19'], l).toMatch(/^P38/); expect(j['privacyNotice.purposes.p44_v19'], l).toMatch(/^P44/);
    }
  });
  it('preflight: Pilotage or Sélections opened under the CR-01 texts or the 02/12 texts (signed with reservations) FAILs; under the signed 03/12 texts FAILs since R12 T5; under v21 / v16 / v13 PASSes; closed = no check', () => {
    const PROD = { VERCEL_ENV: 'production' };
    const getter = (/** @type {string} */ v) => ({ get: (/** @type {string} */ k) => (k === 'VITE_LEGAL_DOCS_APPROVED_VERSION' ? v : '') });
    expect(d0212LegalChecks(PROD, getter(CR01))).toEqual([]);
    for (const cap of ['pro.outcome_measurement', 'pro.orientation_selections', 'pro.outcome_measurement_export']) {   // R12 AIPD review: the export switch too
      const env = { ...PROD, ADA_CAPABILITIES_OPEN: cap };
      expect(d0212LegalChecks(env, getter(CR01))[0][1], cap).toBe('FAIL');
      expect(d0212LegalChecks(env, getter(D0212))[0][1], cap).toBe('FAIL');   // D0303: v19 / v14 / v11 are never published as such
      expect(d0212LegalChecks(env, getter(D0303))[0][1], cap).toBe('FAIL');   // R12 T5: a declaration accepts conditions v13 — v21 / v16 / v13 are the minimum
      expect(d0212LegalChecks(env, getter(T5))[0][1], cap).toBe('PASS');
    }
  });
});
