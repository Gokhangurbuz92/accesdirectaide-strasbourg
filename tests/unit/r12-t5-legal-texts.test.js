/**
 * R12 T5 (03/12/2026) — the reconciliation corrections (CONTROL/master/completion/DIRECTIVES_2026-12-01/R12_RETENTION_ART28_RECONCILIATION_2026-12-03.md
 * § d; R12_RECONCILIATION_2026-12-03.md RC-14..RC-19, RC-24..RC-26) as NEW versions: notice-confidentialite v21-2026-12-03, cgu-professionnel
 * v16-2026-12-03, conditions-structures v13-2026-12-03 (PROPOSED until the owner signs the amendment). Pins: the signed v20 / v15 / v12 stay byte for
 * byte; only the named passages change (exact key lists, SHA-256 of the assembled texts); each corrected sentence states what the code does (approved
 * purge steps, OAuth scopes, backup jobs, structure export, absence reason, closure); the five translations carry every new key; conditions v13 must be
 * accepted again by a structure that accepted v12; the preflight requires these versions for Sélections / Pilotage.
 * The changes document for the owner: R12_TEXTES_V21_V16_V13_CHANGEMENTS_FR.md (same folder as the reconciliation).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as L from '../../src/config/legal-drafts.js';
import { STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION, ANNEX_2E_VERSION } from '../../src/config/legalBasis.js';
import { OUTLOOK_SCOPES } from '../../api/_services/calendar-outlook.js';
import { REACCEPTANCE_FROM, covers, requiredStructureTermsVersion } from '../../api/_services/structure-terms.js';
import { acceptedConditionsApproved, acceptanceCurrent } from '../../api/_services/legal-basis.js';
import { d0212LegalChecks } from '../../scripts/release-preflight.mjs';

const { RETENTION_POLICY, policyDays } = await import('../../api/_services/retention-policy.js');
const { PURGE_STEPS } = await import('../../api/_handlers/cron/gdpr-purge.js');

const sha = (/** @type {unknown} */ x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const keysOf = (/** @type {any} */ d) => Object.fromEntries(L.draftTextKeys(d));
const changed = (/** @type {any} */ a, /** @type {any} */ b) => { const x = keysOf(a); const y = keysOf(b); return Object.keys(y).filter((k) => x[k] !== y[k]).sort(); };
const N20 = L.LEGAL_DRAFT_DOCUMENTS_V20_NOTICE[0]; const N21 = L.LEGAL_DRAFT_DOCUMENTS_V21_NOTICE[0];
const P15 = L.LEGAL_DRAFT_DOCUMENTS_PRO_V15[0]; const P16 = L.LEGAL_DRAFT_DOCUMENTS_PRO_V16[0];
const S12 = L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V12[0]; const S13 = L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V13[0];
const D0303 = 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v20-2026-12-03,cgu-professionnel@v15-2026-12-03,conditions-structures@v12-2026-12-03';
const T5 = 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v21-2026-12-03,cgu-professionnel@v16-2026-12-03,conditions-structures@v13-2026-12-03';
const LOCALES = ['en', 'de', 'tr', 'ar', 'uk'];
const loc = (/** @type {string} */ l) => JSON.parse(readFileSync(`src/i18n/locales/${l}/legaldraft.json`, 'utf8'));
const src = (/** @type {string} */ f) => readFileSync(f, 'utf8');
const STEP = Object.fromEntries(PURGE_STEPS.map((s) => [s.id, s]));
const CAVEAT = /(n['’]est|ne sont) pas encore (activée?s?|activés?|automatisée?s?|en service|entièrement activée)/;

/** the changed keys, pinned (a new or a lost change fails) */
const NOTICE_KEYS = ['processors.i2_v21', 'processors.i6_v21', 'processors.microsoft_v21', 'recipients.pro_v21', 'retention.i3_v21', 'retention.p1_v21', 'retention.pilotage_v21'];
const PRO_KEYS = ['data.org_access_v16'];
const STRUCTURES_KEYS = ['roles.p3_v13', 'roles.p4_v13'];

describe('R12 T5 legal texts (reconciliation corrections)', () => {
  it('three new PROPOSED versions after v20 / v15 / v12, the newest drafts; in force only once named', () => {
    expect([N21.version, P16.version, S13.version]).toEqual(['v21-2026-12-03', 'v16-2026-12-03', 'v13-2026-12-03']);
    // R12.3 (08/12/2026): notice v22 follows (tests/unit/r123-legal-v22.test.js)
    expect(L.LEGAL_DRAFT_VERSIONS.slice(-8)).toEqual(['v20-2026-12-03', 'v15-2026-12-03', 'v12-2026-12-03', 'v21-2026-12-03', 'v16-2026-12-03', 'v13-2026-12-03', 'v22-2026-12-08', 'v23-2026-12-10']);
    expect(L.LEGAL_DRAFTS_R12T5_STATUS).toMatch(/^PROPOSED/);
    expect(L.LEGAL_DRAFT_DOCUMENTS.map((d) => `${d.id}@${d.version}`)).toEqual(['cgu-citoyen@v14-2026-11-24', 'cgu-professionnel@v16-2026-12-03', 'conditions-structures@v13-2026-12-03', 'notice-confidentialite@v23-2026-12-10']);
    expect([L.approvedVersionOf('notice-confidentialite', T5), L.approvedVersionOf('cgu-professionnel', T5), L.approvedVersionOf('conditions-structures', T5)])
      .toEqual(['v21-2026-12-03', 'v16-2026-12-03', 'v13-2026-12-03']);
    // the signed set alone keeps the signed versions in force
    expect([L.approvedVersionOf('notice-confidentialite', D0303), L.approvedVersionOf('cgu-professionnel', D0303), L.approvedVersionOf('conditions-structures', D0303)])
      .toEqual(['v20-2026-12-03', 'v15-2026-12-03', 'v12-2026-12-03']);
    for (const t of T5.split(',')) expect(L.knownApprovalToken(t), t).toBe(true);
    expect(L.approvedAtLeast('conditions-structures', L.LEGAL_DRAFTS_STRUCTURES_V13, T5)).toBe(true);
    expect(L.approvedAtLeast('conditions-structures', L.LEGAL_DRAFTS_STRUCTURES_V13, D0303)).toBe(false);
  });

  it('only the corrected passages change; v21 / v16 / v13 pinned by SHA-256; v20 / v15 / v12 (signed) stay byte for byte', () => {
    expect(changed(N20, N21)).toEqual(NOTICE_KEYS);
    expect(changed(P15, P16)).toEqual(PRO_KEYS);
    expect(changed(S12, S13)).toEqual(STRUCTURES_KEYS);
    // replacements in place: same number of passages, same order
    expect(Object.keys(keysOf(N21)).length).toBe(Object.keys(keysOf(N20)).length);
    expect(Object.keys(keysOf(P16)).length).toBe(Object.keys(keysOf(P15)).length);
    expect(Object.keys(keysOf(S13)).length).toBe(Object.keys(keysOf(S12)).length);
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_V21_NOTICE)).toBe('20d8ad15b99e85a69a4f199b3558c9d24c174ce7c91acaba24e63fe384ee7813');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_PRO_V16)).toBe('e321ebebbbe7295712f51b40db6338c588e36bd5f63f00d94fd28791cf400f46');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V13)).toBe('57e581eb19829824cd4573878ca69a2a7ad19e3b521cbe89d73b650cef783092');
    // the signed texts (same pins as tests/unit/d0303-legal-texts.test.js)
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_V20_NOTICE)).toBe('9b54d7304d0b5e2101f069740dfd567ab5fb00dfc4b5337640f69b4218e65327');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_PRO_V15)).toBe('2e0fdf01b32135d827f19839970960509d48e6f94469da97a85dc3de3c9369b5');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V12)).toBe('42d998a678a545704d409fbf89ad989cef7d639ffe92d799059a87cf039330a4');
    // each new passage replaces its v20 / v15 / v12 passage at the same place
    const n20 = keysOf(N20); const n21 = keysOf(N21);
    const retention = N21.sections.find((s) => s.id === 'retention');
    expect(retention.paras[0]).toBe(n21['retention.p1_v21']); expect(retention.items[5]).toBe(n21['retention.i3_v21']); expect(retention.items[52]).toBe(n21['retention.pilotage_v21']);
    const processors = N21.sections.find((s) => s.id === 'processors').items;
    expect([processors[1], processors[4], processors[5]]).toEqual([n21['processors.i2_v21'], n21['processors.microsoft_v21'], n21['processors.i6_v21']]);
    expect(N21.sections.find((s) => s.id === 'recipients').paras[2]).toBe(n21['recipients.pro_v21']);
    for (const k of ['retention.p1', 'retention.i3', 'retention.pilotage_v20', 'processors.i2', 'processors.microsoft_v18', 'processors.i6_v7', 'recipients.pro_v20']) {
      expect(n21[k], k).toBeUndefined(); expect(typeof n20[k], k).toBe('string');
    }
    // the unchanged part of each passage is kept word for word (only the anchor sentence differs)
    expect(n21['retention.p1_v21'].startsWith('Aucune de ces durées n\'est imposée par un texte : elles sont fixées par le responsable du traitement. ')).toBe(true);
    expect(n21['retention.i3_v21'].startsWith(n20['retention.i3'].split(' ; leur suppression')[0])).toBe(true);
    expect(n21['processors.microsoft_v21'].replace(/\(autorisations déléguées[^)]*\)/, '')).toBe(n20['processors.microsoft_v18'].replace('(autorisation Calendars.ReadBasic)', ''));
    expect(n21['recipients.pro_v21'].replace(', avec les dates de vos absences (export des données de la structure ; le motif d\'une absence n\'y figure pas).', ' (export des données de la structure).'))
      .toBe(n20['recipients.pro_v20']);
    const all = [...NOTICE_KEYS.map((k) => n21[k]), keysOf(P16)['data.org_access_v16'], ...STRUCTURES_KEYS.map((k) => keysOf(S13)[k])].join('\n');
    expect(all.replace(/\{\{contact\}\}/g, '')).not.toMatch(/\{\{|à décider|TODO|À COMPLÉTER|\[\d+\]/);
  });

  it('N1: retention.p1_v21 names exactly the approved purge steps (RETENTION_POLICY.approvedSteps) and says the other durations are « pas encore activée »', () => {
    const p1 = keysOf(N21)['retention.p1_v21'];
    // the steps approved when v21 was written (03/12/2026); later approvals (R12.3, 08/12/2026) are pinned to notice v22 by tests/unit/r123-legal-v22.test.js
    const approved = Object.entries(RETENTION_POLICY.approvedSteps || {}).filter(([, a]) => a.approvedOn <= '2026-12-03').map(([id]) => id).sort();
    expect(Object.keys(L.LEGAL_DRAFTS_V21_RUNNING_DELETIONS).sort()).toEqual(approved);   // a withdrawal makes the text stale: fails here
    for (const [id, phrase] of Object.entries(L.LEGAL_DRAFTS_V21_RUNNING_DELETIONS)) {
      expect(STEP[id], id).toBeTruthy();
      expect(p1, id).toContain(phrase);
      const m = phrase.match(/\((\d+) jours/);
      if (STEP[id].durationKey) { expect(m, `${id} states its duration`).toBeTruthy(); expect(Number(m?.[1]), id).toBe(policyDays(RETENTION_POLICY, STEP[id].durationKey)); }
    }
    // the only step that deletes nothing (status change) is named apart, last
    expect(STEP.jobListingsExpiredMarked.kind).not.toBe('delete');
    expect(p1).toContain(`S'y ajoute ${L.LEGAL_DRAFTS_V21_RUNNING_DELETIONS.jobListingsExpiredMarked}.`);
    expect(Object.entries(L.LEGAL_DRAFTS_V21_RUNNING_DELETIONS).filter(([id]) => STEP[id].kind !== 'delete').map(([id]) => id)).toEqual(['jobListingsExpiredMarked']);
    expect(p1).toContain('La suppression automatique n\'est aujourd\'hui activée, une fois par jour, que pour ');
    expect(p1).toContain('Pour toutes les autres durées de cette section, la suppression automatique n\'est pas encore activée.');
    expect(p1).toMatch(CAVEAT);
    expect(p1).toMatch(/Vous pouvez demander l'effacement à tout moment\.$/);
    expect(p1).not.toContain('entièrement');
    // « une fois par jour »: the purge cron runs daily
    expect(JSON.parse(src('vercel.json')).crons.find((/** @type {any} */ c) => c.path === '/api/cron/gdpr-purge').schedule).toBe('0 3 * * *');
    // the UpdateLog rows hold no personal data (counts, source name, errors)
    expect(src('src/db/schema.ts')).toMatch(/export const UpdateLog = pgTable\('UpdateLog', \{\n\tid: serial\('id'\)[\s\S]*?is_dry_run: boolean\('is_dry_run'\)\.notNull\(\)\n\}\);/);
  });

  it('N2: retention.i3_v21 — the expired links are deleted daily (steps approved 27/11), no caveat any more', () => {
    const i3 = keysOf(N21)['retention.i3_v21'];
    expect(i3).toMatch(/ils sont supprimés automatiquement, une fois par jour, après leur expiration, et dans tous les cas avec le compte\.$/);
    expect(i3).not.toMatch(CAVEAT);
    for (const id of ['deletedTokensCount', 'deletedEmailChangeCount']) expect(RETENTION_POLICY.approvedSteps[id]?.approvedOn, id).toBe('2026-11-27');
  });

  it('N3 / N6 / A2 / A4 / b-1 / Pilotage: each corrected statement matches the code or the recorded configuration', () => {
    const n = keysOf(N21);
    // N3: every scope the code requests, and User.Read (delegated, app registration B6)
    for (const scope of [...OUTLOOK_SCOPES.split(' '), 'User.Read']) expect(n['processors.microsoft_v21'], scope).toContain(scope);
    expect(n['processors.microsoft_v21']).toContain('autorisations déléguées');
    // N6 / A2: producer at Scaleway Paris, R2 EU jurisdiction, monthly verifier in a separate project, disposable database wiped
    const i6 = n['processors.i6_v21'];
    expect(i6).toContain('La tâche de sauvegarde s\'exécute chez Scaleway, à Paris, et chiffre la copie avant tout envoi');
    expect(i6).toContain('dans son service R2, dans la juridiction de l\'Union européenne');
    expect(i6).toContain('Une fois par mois, une tâche de contrôle distincte, dans un autre projet Scaleway à Paris, déchiffre la copie la plus récente');
    expect(i6).toContain('puis l\'efface.');
    const readme = src('ops/cloud-backup/README.md');
    expect(readme).toContain('VERIFIER job (separate job + separate token, monthly)');
    expect(readme).toContain('`ada-restore-verify` (**separate project**: verifier job + private key)');
    expect(readme).toContain('empty disposable database in the separate Neon project `ada-restore-check`');
    expect(src('scripts/lib/backup-bucket.mjs')).toContain('BUCKET_ENDPOINT_NOT_EU_JURISDICTION');
    expect(src('scripts/cloud-restore-verify.mjs')).toContain('evidence.wiped = (await wipeTarget(target)) === 0;');
    // A4: Neon via the Vercel Marketplace
    expect(n['processors.i2_v21']).toBe('Neon (contrat Databricks, Inc.), souscrit et facturé par l\'intermédiaire de la place de marché Vercel : base de données hébergée à Francfort.');
    // b-1: the structure export carries the members' absences, dates only (a closure of the whole structure keeps its reason)
    expect(n['recipients.pro_v21']).toContain('avec les dates de vos absences (export des données de la structure ; le motif d\'une absence n\'y figure pas)');
    const exp = src('api/_services/structure-proposals.js');
    expect(exp).toContain('CASE WHEN t."proUserId" IS NULL THEN t.reason END AS reason');
    expect(exp).toContain('absences, selections');
    // Pilotage: frozen indicators erased at the closure (RC-09), the 3-year deletion still a dry run
    expect(n['retention.pilotage_v21']).toContain('conservés pendant trois ans ; ils sont effacés à la clôture de l’espace de la structure, au terme de sa convention.');
    expect(n['retention.pilotage_v21']).toMatch(/n’est pas encore activée\.$/);
    expect(src('api/_services/org-closure.js')).toContain('DELETE FROM "PilotageAbsSnapshot" WHERE "structureId" = ${sid}');
    expect(Object.keys(RETENTION_POLICY.approvedSteps)).not.toContain('pilotageAbsSnapshotsDeleted');
  });

  it('N5 (CGU pro v16): the organisation never records a reason; the agenda reason is optional free text, seen by the member and schedule managers only, not exported', () => {
    const o = keysOf(P16)['data.org_access_v16'];
    expect(o.startsWith(keysOf(P15)['data.org_access_v15'].replace(' Le motif d\'une absence n\'est jamais enregistré dans l\'organisation.', ''))).toBe(true);
    expect(o).toContain('Le motif d\'une absence n\'est jamais enregistré dans l\'organisation interne (unités, appartenances, fonctions).');
    expect(o).toContain('il n\'est visible que de vous, de l\'administrateur de votre structure et des membres qu\'il a désignés pour gérer le planning');
    expect(o).toMatch(/N'y indiquez aucune information de santé\.$/);
    const t = src('api/_handlers/pro/timeoff.js');
    expect(t).toContain('reason: (!item.proUserId || mine || manager) ? (item.reason || null) : null,');
    expect(t).toContain('const manager = await canManageSchedule(proCtx);');
    expect(src('api/_utils/schedule-permissions.js')).toContain('if (proCtx.role === AUTH_ROLE.STRUCTURE_ADMIN || proCtx.role === AUTH_ROLE.SUPERADMIN) return true;');
    expect(src('api/_services/pro-org.js')).toContain('member absences (no reason text)');
  });

  it('C1 / C5 / C9 (conditions v13): reception caveat; 30-day prior information with objection; return or deletion at the end, with its exceptions', () => {
    const r = keysOf(S13);
    expect(r['roles.p3_v13']).toContain('sans aucune identité, pendant 400 jours (les jours plus anciens sont retirés à chaque nouvel enregistrement de la structure ; leur suppression automatique quotidienne n\'est pas encore activée), les lui restitue');
    expect(src('api/_services/reception.js')).toMatch(/export const RETENTION_DAYS = 400;/);
    expect(Object.keys(RETENTION_POLICY.approvedSteps)).not.toContain('receptionCountersPruned');
    const p4 = r['roles.p4_v13'];
    expect(p4).toContain('par courrier électronique et dans ADA Pro, au moins 30 jours avant tout ajout ou remplacement d\'un sous-traitant ultérieur, afin que la structure puisse s\'y opposer ; si elle s\'y oppose, elle peut cesser d\'utiliser la ou les fonctions concernées;');
    expect(p4).not.toContain('informe préalablement la structure de tout ajout ou remplacement');
    for (const part of ['selon le choix de la structure, lui restitue les données puis les supprime, ou les supprime sans restitution',
      'à compter de la demande de clôture, ses administrateur·rice·s peuvent télécharger l\'export des données de la structure pendant 30 jours, délai auquel la structure peut renoncer',
      'y compris les indicateurs figés du pilotage', 'à l\'exception des journaux, conservés pendant la durée indiquée dans la notice de confidentialité (section 4)',
      'des données dont la loi impose la conservation ou qui sont placées sous conservation pour un motif légal', 'remet à la structure, sur demande, une attestation de suppression;']) expect(p4, part).toContain(part);
    // every other art. 28(3) element of v12 is kept
    for (const part of ['uniquement sur instruction documentée', 'tenues à la confidentialité', 'article 32', 'article 28, paragraphe 4', 'demandes d\'exercice des droits',
      'à l\'analyse d\'impact et à la consultation préalable', 'permet des audits raisonnables']) expect(p4, part).toContain(part);
  });

  it('conditions v13 binds the structure to new obligations: a structure that accepted v12 must accept v13; a declaration accepts v13 (annex 2E stays v2)', () => {
    expect(REACCEPTANCE_FROM).toBe(L.LEGAL_DRAFTS_STRUCTURES_V12);
    expect(requiredStructureTermsVersion({ VITE_LEGAL_DOCS_APPROVED_VERSION: T5 })).toBe('v13-2026-12-03');
    expect(requiredStructureTermsVersion({ VITE_LEGAL_DOCS_APPROVED_VERSION: D0303 })).toBe('v12-2026-12-03');
    expect(covers('v12-2026-12-03', 'v13-2026-12-03')).toBe(false);
    expect(covers('v13-2026-12-03', 'v13-2026-12-03')).toBe(true);
    expect(STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION).toBe(`conditions-structures@${L.LEGAL_DRAFTS_STRUCTURES_V13}`);
    expect(ANNEX_2E_VERSION).toBe('annexe-2E-art28-v3-2026-12-03');
    expect(acceptedConditionsApproved({ VITE_LEGAL_DOCS_APPROVED_VERSION: D0303 })).toBe(false);
    expect(acceptedConditionsApproved({ VITE_LEGAL_DOCS_APPROVED_VERSION: T5 })).toBe(true);
    expect(acceptanceCurrent({ conditionsVersion: 'conditions-structures@v12-2026-12-03', annexVersion: ANNEX_2E_VERSION })).toBe(false);
    expect(acceptanceCurrent({ conditionsVersion: 'conditions-structures@v13-2026-12-03', annexVersion: ANNEX_2E_VERSION })).toBe(true);
  });

  it('preflight: Sélections / Pilotage opened under the signed 03/12 texts FAIL; under v21 / v16 / v13 PASS', () => {
    const PROD = { VERCEL_ENV: 'production' };
    const getter = (/** @type {string} */ v) => ({ get: (/** @type {string} */ k) => (k === 'VITE_LEGAL_DOCS_APPROVED_VERSION' ? v : '') });
    for (const cap of ['pro.outcome_measurement', 'pro.orientation_selections', 'pro.outcome_measurement_export']) {
      const env = { ...PROD, ADA_CAPABILITIES_OPEN: cap };
      expect(d0212LegalChecks(env, getter(D0303))[0][1], cap).toBe('FAIL');
      expect(d0212LegalChecks(env, getter(T5))[0][1], cap).toBe('PASS');
    }
  });

  it('the five translations carry every new key, with the same figures and names', () => {
    const keys = [...NOTICE_KEYS.map((k) => `privacyNotice.${k}`), ...PRO_KEYS.map((k) => `cguPro.${k}`), ...STRUCTURES_KEYS.map((k) => `structures.${k}`)];
    for (const l of LOCALES) {
      const j = loc(l);
      for (const k of keys) { expect(typeof j[k], `${l} ${k}`).toBe('string'); expect(j[k].length, `${l} ${k}`).toBeGreaterThan(60); }
      const p1 = j['privacyNotice.retention.p1_v21'];
      for (const f of ['7', '30', '90', 'Outlook']) expect(p1, `${l} p1 ${f}`).toContain(f);
      for (const scope of ['Calendars.ReadBasic', 'User.Read', 'openid', 'profile', 'email', 'offline_access']) expect(j['privacyNotice.processors.microsoft_v21'], `${l} ${scope}`).toContain(scope);
      expect(j['privacyNotice.processors.i6_v21'], l).toMatch(/R2/); expect(j['privacyNotice.processors.i6_v21'], l).toMatch(/Scaleway/); expect(j['privacyNotice.processors.i6_v21'], l).toMatch(/Neon/);
      expect(j['privacyNotice.processors.i2_v21'], l).toMatch(/Vercel Marketplace/);
      expect(j['privacyNotice.retention.pilotage_v21'].startsWith(j['privacyNotice.retention.pilotage_v20'].split(/(three|drei|üç|ثلاث|три)/)[0]), l).toBe(true);
      expect(j['structures.roles.p3_v13'], l).toMatch(/400/);
      expect(j['structures.roles.p4_v13'], l).toMatch(/30/); expect(j['structures.roles.p4_v13'], l).toMatch(/ADA Pro/); expect(j['structures.roles.p4_v13'], l).toMatch(/32/);
      expect(j['structures.roles.p4_v13'], l).toMatch(/\(4\)|4\. fıkra|الفقرة 4|Absatz 4/);
      // the signed translations are untouched
      for (const k of ['privacyNotice.retention.p1', 'privacyNotice.retention.i3', 'cguPro.data.org_access_v15', 'structures.roles.p4_v12']) expect(typeof j[k], `${l} ${k}`).toBe('string');
      expect(j['structures.roles.p4_v13'], l).not.toBe(j['structures.roles.p4_v12']);
    }
  });
});
