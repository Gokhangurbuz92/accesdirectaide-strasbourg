/**
 * D0303 (03/12/2026) — the corrections of the text-conformity audit (CONTROL/master/completion/LEGAL_READINESS_2026-12-01/
 * D0212_TEXT_CONFORMITY_AUDIT_2026-12-03.md « Corrections needed » 2, 4, 5, 6, 8, 10) that lift the owner's reservation on v19 / v14 / v11:
 * notice-confidentialite v20-2026-12-03, cgu-professionnel v15-2026-12-03, conditions-structures v12-2026-12-03 (PROPOSED until the owner signs).
 * Pins: only these passages change (the rendered texts are hashed), v19 / v14 / v11 stay byte for byte, the corrected wording is there and the faulty
 * wording gone, the five translations carry every new key, the preflight requires these versions, and the structure-acceptance version of
 * src/config/legalBasis.js is the conditions version (audit 3b).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as L from '../../src/config/legal-drafts.js';
import { STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION, ANNEX_2E_VERSION } from '../../src/config/legalBasis.js';
import * as W from '../../src/config/waitlistNotice.js';
import { WAITLIST_NOTICE_VERSION } from '../../api/_services/rdv-waitlist.js';
import { RETENTION_POLICY } from '../../api/_services/retention-policy.js';

const sha = (/** @type {unknown} */ x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const keysOf = (/** @type {any} */ d) => Object.fromEntries(L.draftTextKeys(d));
const changed = (/** @type {any} */ a, /** @type {any} */ b) => { const x = keysOf(a); const y = keysOf(b); return Object.keys(y).filter((k) => x[k] !== y[k]).sort(); };
const N19 = L.LEGAL_DRAFT_DOCUMENTS_V19_NOTICE[0]; const N20 = L.LEGAL_DRAFT_DOCUMENTS_V20_NOTICE[0];
const P14 = L.LEGAL_DRAFT_DOCUMENTS_PRO_V14[0]; const P15 = L.LEGAL_DRAFT_DOCUMENTS_PRO_V15[0];
const S11 = L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V11[0]; const S12 = L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V12[0];
const D0303 = 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v20-2026-12-03,cgu-professionnel@v15-2026-12-03,conditions-structures@v12-2026-12-03';
const LOCALES = ['en', 'de', 'tr', 'ar', 'uk'];
const loc = (/** @type {string} */ l) => JSON.parse(readFileSync(`src/i18n/locales/${l}/legaldraft.json`, 'utf8'));

describe('D0303 legal texts (audit corrections)', () => {
  it('three new PROPOSED versions after v19 / v14 / v11, the newest drafts; in force only once named', () => {
    expect([N20.version, P15.version, S12.version]).toEqual(['v20-2026-12-03', 'v15-2026-12-03', 'v12-2026-12-03']);
    expect(L.LEGAL_DRAFT_VERSIONS.slice(-7, -4)).toEqual(['v20-2026-12-03', 'v15-2026-12-03', 'v12-2026-12-03']);   // R12 T5: v21 / v16 / v13 follow (r12-t5-legal-texts.test.js)
    expect(L.LEGAL_DRAFTS_D0303_STATUS).toMatch(/^PROPOSED/);
    // R12 T5: the newest drafts are now v21 / v16 / v13 (r12-t5-legal-texts.test.js); v20 / v15 / v12 stay approvable and pinned below
    expect(L.LEGAL_DRAFT_DOCUMENTS.map((d) => `${d.id}@${d.version}`)).toEqual(['cgu-citoyen@v14-2026-11-24', 'cgu-professionnel@v16-2026-12-03', 'conditions-structures@v13-2026-12-03', 'notice-confidentialite@v22-2026-12-08']);
    expect([L.approvedVersionOf('notice-confidentialite', D0303), L.approvedVersionOf('cgu-professionnel', D0303), L.approvedVersionOf('conditions-structures', D0303)])
      .toEqual(['v20-2026-12-03', 'v15-2026-12-03', 'v12-2026-12-03']);
    for (const t of D0303.split(',')) expect(L.knownApprovalToken(t), t).toBe(true);
  });

  it('only the corrected passages change; the rendered French texts are pinned; v19 / v14 / v11 stay byte for byte', () => {
    expect(changed(N19, N20)).toEqual(['purposes.p23_v20', 'purposes.p36_operator_v20', 'purposes.p36_v20', 'purposes.p39_structures_v20', 'purposes.p41_v20', 'recipients.pro_v20',
      'retention.action_plan_v20', 'retention.allocation_v20', 'retention.event_waitlist_v20', 'retention.organisation_v20', 'retention.parcours_v20', 'retention.pilotage_v20',
      'retention.reception_v20', 'retention.selections_v20', 'retention.support_v20', 'retention.tickets_v20', 'retention.vault_v20', 'retention.waitlist_v20', 'rights.pro_rights_v20']);
    expect(changed(P14, P15)).toEqual(['data.org_access_v15', 'use.collective_v15', 'use.reception_v15', 'use.selections_v15']);
    expect(changed(S11, S12)).toEqual(['roles.p2_v12', 'roles.p3_v12', 'roles.p4_v12', 'roles.p5_v12']);
    expect(Object.keys(keysOf(N20)).length).toBe(Object.keys(keysOf(N19)).length + 3);   // R11: P39 complement + event waiting list + S-3 single operator (inserted); the rest replaced
    expect(Object.keys(keysOf(P15)).length).toBe(Object.keys(keysOf(P14)).length + 3);   // R11: reception, collective actions, organisation access (inserted)
    expect(Object.keys(keysOf(S12)).length).toBe(Object.keys(keysOf(S11)).length);   // R11 role-3 additions stay inside p3_v12 (« Il en va de même » refers to its art. 28(3) contract)
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_V20_NOTICE)).toBe('9b54d7304d0b5e2101f069740dfd567ab5fb00dfc4b5337640f69b4218e65327');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_PRO_V15)).toBe('2e0fdf01b32135d827f19839970960509d48e6f94469da97a85dc3de3c9369b5');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V12)).toBe('42d998a678a545704d409fbf89ad989cef7d639ffe92d799059a87cf039330a4');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_V19_NOTICE)).toBe('34784d9540e6f326f568e08fd6c1db01b572ea3ec2742c4f100a47f3e4b22239');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_PRO_V14)).toBe('03ff49158deafa437c51568a8c7c8badedaee8485dade183f2b952902d4f52fa');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V11)).toBe('7e7ee57bf5542d74d25b2b36c46cd2bab5f5985e456bceff09e8407ab9c49e80');
  });

  it('audit 2: annexes 2A / 2B (art. 26), 2C / 2E (art. 28); no annex for the agenda or the team; the conditions are the art. 28(3) contract of the open functions', () => {
    const r = keysOf(S12);
    expect(r['roles.p2_v12']).toContain('précisé par l\'annexe 2A pour les rendez-vous et par l\'annexe 2B pour les orientations');
    expect(r['roles.p3_v12']).not.toMatch(/annexe 2B|Une convention conforme à l'article 28 est conclue avant tout traitement/);
    expect(r['roles.p3_v12']).toContain('constituent le contrat prévu à l\'article 28, paragraphe 3, du RGPD');
    expect(r['roles.p3_v12']).toContain('l\'annexe 2C pour le suivi, les notes, les documents et les preuves, l\'annexe 2E pour le pilotage et les sélections d\'orientation');
    // the art. 28(3) a–h elements, each named
    for (const part of ['uniquement sur instruction documentée', 'y compris pour les transferts hors de l\'Union européenne', 'tenues à la confidentialité', 'article 32',
      'article 28, paragraphe 4', 'afin qu\'elle puisse s\'y opposer', 'demandes d\'exercice des droits', 'violations de données, à l\'analyse d\'impact et à la consultation préalable',
      'supprime ou restitue les données selon le choix de la structure', 'permet des audits raisonnables']) expect(r['roles.p4_v12'], part).toContain(part);
    expect(r['roles.p5_v12']).toContain('(annexe 2E)');
    expect(r['roles.p5_v12']).toContain('cette acceptation est enregistrée avec son auteur·e, sa date et les versions acceptées');
    for (const l of LOCALES) {
      const j = loc(l);
      expect(j['structures.roles.p2_v12'], l).toMatch(/2A/); expect(j['structures.roles.p2_v12'], l).toMatch(/2B/);
      expect(j['structures.roles.p3_v12'], l).toMatch(/2C/); expect(j['structures.roles.p3_v12'], l).toMatch(/2E/); expect(j['structures.roles.p3_v12'], l).not.toMatch(/2B/);
      expect(j['structures.roles.p3_v12'], l).toMatch(/28/); expect(j['structures.roles.p4_v12'], l).toMatch(/32/);
      expect(j['structures.roles.p5_v12'], l).toMatch(/2E\)/);
    }
  });

  it('audit 4, 5, 6, 8, 10: linked selections 2 years by default; the secure path « lorsqu’il est disponible »; the export rule instead of « vérifié »; « pas encore activée »; P23; team counts', () => {
    const n = keysOf(N20); const p = keysOf(P15);
    expect(n['retention.pilotage_v20']).not.toMatch(/dont le caractère anonyme a été vérifié/);
    expect(n['retention.pilotage_v20']).toContain('moins de 5 personnes distinctes est masquée');
    expect(n['retention.pilotage_v20']).toContain('par trimestre civil complet');
    expect(n['retention.pilotage_v20']).toContain('Ce seuil seul ne prouve pas l’anonymat.');
    expect(n['retention.pilotage_v20']).toContain('Les journaux d’export sont conservés pendant douze mois. Lors du premier export d’un trimestre, ses indicateurs anonymes publiés sont figés (sans aucun identifiant de personne) et conservés pendant trois ans.');
    expect(n['retention.pilotage_v20']).toContain('des journaux d’export et des indicateurs figés à leur échéance n’est pas encore activée.');   // PilotageAbsSnapshot (0071), step pilotageAbsSnapshotsDeleted dry-run
    expect(n['retention.vault_v20']).not.toMatch(/Scalingo|à confirmer/);   // HDS matrix 03/12: G-HDS-3/4 closed
    expect(n['retention.vault_v20']).toContain('hébergeur certifié HDS');
    expect(n['retention.pilotage_v20']).toMatch(/n’est pas encore activée\.$/);
    expect(n['retention.selections_v20']).toContain('par défaut, 2 ans après le dernier contact dans l’accompagnement');
    // R12 SEL2: the structure's documented shorter period (src/config/legalBasis.js LINKED_RETENTION_MIN_DAYS 30 / MAX_DAYS 730)
    expect(n['retention.selections_v20']).toContain('; ou la durée plus courte documentée par la structure (30 jours à 2 ans).');
    expect(n['retention.selections_v20']).not.toMatch(/politique documentée de la structure/);
    expect(n['retention.selections_v20']).toMatch(/La suppression automatique à ces échéances n’est pas encore activée\.$/);
    expect(p['use.selections_v15']).toMatch(/utilisez le parcours sécurisé prévu à cet effet lorsqu’il est disponible ; à défaut, n’enregistrez pas ces informations dans ADA\.$/);
    expect(p['use.selections_v15']).toContain('Dans une sélection non protégée, n’indiquez aucune information permettant d’identifier une personne : nom, coordonnées, numéro de dossier, situation médicale, handicap ou autre information confidentielle.');
    expect(n['purposes.p23_v20']).not.toMatch(/section 9/);
    expect(n['purposes.p23_v20']).toContain('responsables conjoints (article 26 du RGPD). L\'essentiel de leur accord');
    expect(n['recipients.pro_v20']).toContain('le nombre de rendez-vous qu\'il a créés au cours des 30 derniers jours');
    expect(n['recipients.pro_v20']).toContain('ne constituent pas un classement des professionnels');
    const all = [...changed(N19, N20).map((k) => n[k]), p['use.selections_v15'], ...changed(S11, S12).map((k) => keysOf(S12)[k])].join('\n');
    // {{contact}} is the one variable the legal pages fill from the verified publisher data (rights.pro_rights_v20 keeps it, as pro_v9 did); no other placeholder
    expect(all.replace(/\{\{contact\}\}/g, '')).not.toMatch(/\{\{|à décider|TODO|À COMPLÉTER/);
  });

  it('R11 passages (PASSAGES_A_INTEGRER_FR.md): X1-1 after P39, X3-1 in P41, X3-3 after the events line, X2-1 in the CGU pro, X2-2 in the art. 28(3) contract', () => {
    const n = keysOf(N20); const p = keysOf(P15); const r = keysOf(S12);
    const purposes = N20.sections.find((s) => s.id === 'purposes').items.map((x) => String(x.text || x));
    const i39 = purposes.findIndex((x) => x.startsWith('P39 — ')); expect(purposes[i39 + 1]).toBe(n['purposes.p39_structures_v20']);
    expect(n['purposes.p39_structures_v20']).toContain('Chaque consultation par une structure est enregistrée et vous est montrée.');
    expect(n['purposes.p39_structures_v20']).toContain('Base : votre consentement (art. 6, 1, a).');
    expect(n['purposes.p41_v20']).toMatch(/^P41 — Actions collectives/);
    expect(n['purposes.p41_v20']).not.toMatch(/suivent P35/);
    expect(n['purposes.p41_v20']).toContain('réservée pour vous pendant 24 heures au plus');
    expect(n['purposes.p41_v20']).toMatch(/Une inscription en attente suit les durées des inscriptions aux événements \(section 4\)\.$/);
    const retention = N20.sections.find((s) => s.id === 'retention').items.map((x) => String(x.text || x));
    expect(retention[retention.findIndex((x) => x.startsWith('Événements (lorsque cette fonction est ouverte)')) + 1]).toBe(n['retention.event_waitlist_v20']);
    expect(n['retention.event_waitlist_v20']).toContain('30 jours après la fin de l\'événement');
    // deletions not automated yet (purge steps decided, not approved; or no key): the caveat (audit 8, extended to the R11 lines)
    for (const k of ['retention.event_waitlist_v20', 'retention.waitlist_v20', 'retention.allocation_v20', 'retention.organisation_v20', 'retention.reception_v20']) expect(n[k], k).toMatch(/n'est pas encore activé(e|es)?\.$/);
    expect(p['use.reception_v15']).toMatch(/^Accueil et permanences \(lorsque cette fonction est ouverte\)/);
    expect(p['use.reception_v15']).toContain('sans saisir de nom ni de description');
    expect(r['roles.p3_v12']).toContain('Il en va de même pour le comptage de l\'accueil (lorsque cette fonction est ouverte)');
    expect(r['roles.p3_v12']).toContain('sans aucune identité, pendant 400 jours');
  });

  it('R11 second pass (PASSAGES § P, § S, § X3-2): P-1 after adaptive_v13, P36 corrected + S-3, support / plan caveats, X3-2, collective / allocation / organisation in p3', () => {
    const n = keysOf(N20); const p = keysOf(P15); const r = keysOf(S12);
    // P-1 — section « data », right after adaptive_v13 (the passage the CR-01 C2 access belongs to)
    const data = P15.sections.find((s) => s.id === 'data').paras;
    expect(data[data.indexOf(p['data.adaptive_v13']) + 1]).toBe(p['data.org_access_v15']);
    expect(p['data.org_access_v15']).toBe(L.LEGAL_DRAFTS_PRO_V15_ORG_ACCESS);
    expect(p['data.org_access_v15']).toContain('Vous pouvez en télécharger vous-même une copie, historique compris, depuis « Mon espace de travail »');   // R12 final: self-service export (GET /api/pro/workspace?export=1, Workspace.jsx button), consistent with notice v20 pro_rights_v20
    expect(p['data.org_access_v15']).toContain('dans le délai d\'un mois prévu par le RGPD. Le motif d\'une absence n\'est jamais enregistré dans l\'organisation.');
    // S-3 right after P36; P36 no longer promises an independent person for a complaint about the operator himself
    const purposes = N20.sections.find((s) => s.id === 'purposes').items.map((x) => String(x.text || x));
    const i36 = purposes.findIndex((x) => x.startsWith('P36 — ')); expect(purposes[i36]).toBe(n['purposes.p36_v20']); expect(purposes[i36 + 1]).toBe(n['purposes.p36_operator_v20']);
    expect(n['purposes.p36_v20']).not.toContain('une personne habilitée indépendante');
    expect(n['purposes.p36_v20']).toContain('Une plainte confidentielle visant un professionnel ou une structure est traitée par l\'exploitant, indépendant de la personne mise en cause; aucune transmission automatique à celle-ci.');
    expect(n['purposes.p36_v20'].replace(/Une plainte confidentielle[^;]*;/, '')).toBe(L.LEGAL_DRAFTS_V18_P36.replace(/Une plainte confidentielle[^;]*;/, ''));   // only that sentence
    expect(n['purposes.p36_operator_v20']).toMatch(/^Le service est exploité par une seule personne : /);
    expect(n['purposes.p36_operator_v20']).toContain('Si votre réclamation vise l\'exploitant lui-même, aucune personne indépendante n\'est disponible pour l\'examiner');
    expect(n['purposes.p36_operator_v20']).toMatch(/vous pouvez à tout moment saisir la CNIL\.$/);
    // § 4: support, tickets, action plan — the steps are decided, not approved
    for (const k of ['retention.support_v20', 'retention.tickets_v20', 'retention.action_plan_v20']) expect(n[k], k).toMatch(/ La suppression automatique à cette échéance n'est pas encore activée\.$/);
    expect(n['retention.action_plan_v20']).toBe("Plan d'action : 24 mois après la clôture d'une étape, avec possibilité d'effacement anticipé; les réglages facultatifs restent modifiables. La suppression automatique à cette échéance n'est pas encore activée.");
    // X3-2 after reception (section use)
    const use = P15.sections.find((s) => s.id === 'use').paras;
    expect(use[use.indexOf(p['use.reception_v15']) + 1]).toBe(p['use.collective_v15']);
    expect(p['use.collective_v15']).toMatch(/^Actions collectives \(lorsque cette fonction est ouverte\) : /);
    expect(p['use.collective_v15']).toContain('aucune liste de participants n\'est tenue dans la plateforme');
    // p3_v12: collective actions right after the reception counting, then v2 allocation and internal organisation; the dry-run caveat
    const p3 = r['roles.p3_v12'];
    const at = (t) => { const i = p3.indexOf(t); expect(i, t).toBeGreaterThan(0); return i; };
    const rec = at('ne les réutilise pas pour ses propres fins. Il en va de même pour l\'organisation des actions collectives de la structure (lorsque cette fonction est ouverte)');
    const col = at('sans aucune liste de participants ; ces éléments sont réduits au code du programme, au mode d\'inscription, au jour de fin et aux comptes de présence, sans identifiant de membre, 12 mois après la fin de la séance, puis supprimés trois ans après ; ADA ne les réutilise pas pour ses propres fins. La réduction et la suppression automatiques à ces échéances ne sont pas encore activées.');
    const all = at('Il en va de même, lorsque la structure active l\'attribution v2 des demandes de rendez-vous : ADA tient pour son compte le dossier d\'affectation');
    const org = at('Il en va de même pour l\'organisation interne de la structure (lorsque cette fonction est ouverte) : unités, appartenances et leurs dates de validité, remplacements');
    expect(rec < col && col < all && all < org && org < at('Les engagements d\'ADA prévus par cet article figurent au paragraphe suivant.')).toBe(true);
    for (const l of LOCALES) {
      const j = loc(l);
      expect(j['structures.roles.p3_v12'], l).toMatch(/12/); expect(j['structures.roles.p3_v12'], l).toMatch(/v2/);
      expect(j['privacyNotice.purposes.p36_operator_v20'], l).toMatch(/CNIL/);
      expect(j['privacyNotice.retention.action_plan_v20'], l).toMatch(/24/);
      expect(j['cguPro.data.org_access_v15'], l).toMatch(/\{\{contact\}\}/);
    }
  });

  it('D-1: every waiting-list version id that can be stored maps to the text shown; a new sign-up records the D-1 text of 03/12/2026', () => {
    expect(WAITLIST_NOTICE_VERSION).toBe(W.WAITLIST_NOTICE_V20);
    expect(W.WAITLIST_NOTICE_CURRENT).toBe('v20-waitlist-2026-12-03');
    expect(Object.keys(W.WAITLIST_NOTICE_TEXTS).sort()).toEqual(['r11-waitlist-2026-12-01', 'v20-waitlist-2026-12-03']);
    expect(W.WAITLIST_NOTICE_TEXTS['r11-waitlist-2026-12-01'].key).toBe('booking:alternatives.waitlist_rules');
    expect(W.WAITLIST_NOTICE_TEXTS['v20-waitlist-2026-12-03'].key).toBe('booking:alternatives.waitlist_notice_v20');
    expect(L.LEGAL_DRAFTS_V20_WAITLIST_JIT).toBe(W.WAITLIST_NOTICE_V20_TEXT);
    const t = W.WAITLIST_NOTICE_V20_TEXT;
    for (const part of ['Ce n’est pas un rendez-vous.', 'Nous enregistrons votre compte, le service, la date de votre inscription', 'au plus tard après 60 jours', '90 jours après sa clôture',
      'n’est pas encore activé', 'quitter la liste à tout moment', 'section 3 (P35)', '{{hours}}']) expect(t, part).toContain(part);
    for (const l of LOCALES) {
      const b = JSON.parse(readFileSync(`src/i18n/locales/${l}/booking.json`, 'utf8'));
      expect(b['alternatives.waitlist_notice_v20'], l).toContain('{{hours}}');
      expect(b['alternatives.waitlist_notice_v20'], l).toMatch(/60/); expect(b['alternatives.waitlist_notice_v20'], l).toMatch(/90/); expect(b['alternatives.waitlist_notice_v20'], l).toMatch(/P35/);
      expect(typeof b['alternatives.waitlist_rules'], l).toBe('string');   // the r11 text stays: sign-ups recorded under r11-waitlist-2026-12-01 saw it
    }
  });

  it('the five translations carry every new key, with the same figures', () => {
    const keys = [...changed(N19, N20).map((k) => `privacyNotice.${k}`), ...changed(P14, P15).map((k) => `cguPro.${k}`), ...changed(S11, S12).map((k) => `structures.${k}`)];
    for (const l of LOCALES) {
      const j = loc(l);
      for (const k of keys) { expect(typeof j[k], `${l} ${k}`).toBe('string'); expect(j[k].length, `${l} ${k}`).toBeGreaterThan(80); }
      expect(j['privacyNotice.purposes.p23_v20'], l).toMatch(/^P23/);
      expect(j['privacyNotice.retention.pilotage_v20'], l).toMatch(/5/);
      expect(j['privacyNotice.retention.selections_v20'], l).toMatch(/2/);
      expect(j['privacyNotice.retention.selections_v20'], l).toMatch(/30/);
      expect(j['privacyNotice.recipients.pro_v20'], l).toMatch(/30|الثلاثين/);   // ar writes « thirty » in words
      expect(j['cguPro.use.selections_v15'], l).toMatch(/ADA/);
      expect(j['privacyNotice.purposes.p41_v20'], l).toMatch(/^P41/); expect(j['privacyNotice.purposes.p41_v20'], l).toMatch(/24/); expect(j['privacyNotice.purposes.p41_v20'], l).not.toMatch(/P35/);
      expect(j['privacyNotice.retention.event_waitlist_v20'], l).toMatch(/30/);
      expect(j['privacyNotice.retention.waitlist_v20'], l).toMatch(/90/);
      expect(j['privacyNotice.retention.allocation_v20'], l).toMatch(/365/);
      expect(j['privacyNotice.retention.reception_v20'], l).toMatch(/400/);
      expect(j['structures.roles.p3_v12'], l).toMatch(/400/);
    }
  });

  it('R12 final: pro rights name the self-service export; Mon Parcours erasure caveat; p3_v12 claims only durations the code keeps', () => {
    const n = keysOf(N20); const o = keysOf(N19); const r = keysOf(S12);
    // § 8 — v19 para 6 (pro_v9) replaced in place by pro_rights_v20; the export button exists and the endpoint exports exactly these three groups
    const rights = N20.sections.find((s) => s.id === 'rights').paras;
    expect(rights[6]).toBe(n['rights.pro_rights_v20']); expect(n['rights.pro_v9']).toBeUndefined(); expect(o['rights.pro_v9']).toContain('ces fonctions de libre-service n\'existent pas');
    expect(n['rights.pro_rights_v20']).not.toContain('n\'existent pas');
    expect(n['rights.pro_rights_v20']).toContain('depuis « Mon espace de travail » dans ADA Pro (lorsque cette fonction est ouverte)');
    expect(n['rights.pro_rights_v20']).toContain('vos appartenances à des unités et leurs dates de validité, vos fonctions, vos préférences et vos vues enregistrées');
    expect(n['rights.pro_rights_v20']).toContain('écrivez à {{contact}}');
    expect(n['rights.pro_rights_v20']).toMatch(/Dans ADA Pro, vous pouvez vous-même modifier votre nom affiché, votre fonction et vos préférences de notification\.$/);
    const exp = readFileSync('api/_services/pro-workspace.js', 'utf8');
    for (const part of ["memberships: Object.freeze(['orgUnitId', 'unitName', 'roleInUnit', 'assignmentKind', 'isReplacement', 'validFrom', 'validTo',",
      "functions: Object.freeze(['functionCode',", "preferences: Object.freeze(['templateKey', 'templateVersion', 'layout', 'savedViews',"]) expect(exp, part).toContain(part);
    expect(readFileSync('src/pages/pro/Workspace.jsx', 'utf8')).toContain("fetch('/api/pro/workspace?export=1', { headers: buildProAuthHeaders(getProToken()) })");
    // § 4 — Mon Parcours: the v10 text + the caveat, because parcoursClosedStepsDeleted is not approved (and the 30-day notice needs it)
    const retention = N20.sections.find((s) => s.id === 'retention').items.map((x) => String(x.text || x));
    expect(retention[16]).toBe(n['retention.parcours_v20']);
    expect(n['retention.parcours_v20']).toBe(`${L.LEGAL_DRAFTS_V10_PARCOURS_RETENTION} L'effacement automatique à 24 mois, et l'avis qui le précède, ne sont pas encore activés.`);
    // R12.3 (08/12/2026): the step is now approved; v20 stays the historical signed text — notice v22 states the running erasure (r123-legal-v22.test.js)
    expect(Object.keys(RETENTION_POLICY.approvedSteps || {})).toContain('parcoursClosedStepsDeleted');
    // structures v12 role 3 — durations per element
    const p3 = r['roles.p3_v12'];
    expect(p3).toContain('ADA tient pour son compte le dossier d\'affectation, pendant les durées indiquées dans la notice de confidentialité (section 4), la capacité déclarée de ses membres, tant que la structure ne la modifie pas ou ne la retire pas, et la réservation de ses ressources partagées (ressource et nombre d\'unités, sans donnée sur la personne), qui reste attachée à son rendez-vous et est supprimée avec lui ou lorsque le service du rendez-vous change ;');
    expect(p3).toContain('les appartenances, remplacements, fonctions et vues enregistrées sont conservés pendant les durées indiquées dans la notice de confidentialité (section 4), les unités et le modèle d\'organisation choisi tant que la structure ne les modifie pas (une unité peut être désactivée, elle n\'est pas supprimée)');
    expect(p3).not.toContain('réduits à des comptes sans identifiant');
    for (const l of LOCALES) {
      const j = loc(l);
      expect(j['privacyNotice.rights.pro_rights_v20'], l).toContain('{{contact}}');
      expect(j['privacyNotice.retention.parcours_v20'], l).toMatch(/24/);
      expect(j['privacyNotice.retention.parcours_v20'].startsWith(j['privacyNotice.retention.parcours_v10']), l).toBe(true);
      expect(j['structures.roles.p3_v12'], l).toMatch(/v2/);
    }
  });

  it('audit 3b: the acceptance a structure gives with its legal-basis declaration names the current conditions (v13 since R12 T5) and annex 2E v2', () => {
    expect(STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION).toBe(`conditions-structures@${L.LEGAL_DRAFTS_STRUCTURES_V13}`);   // R12 T5: v13 binds the structure to new obligations (C5, C9)
    expect(ANNEX_2E_VERSION).toBe('annexe-2E-art28-v3-2026-12-03');
  });
});
