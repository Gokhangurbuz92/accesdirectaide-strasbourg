/**
 * R12 (owner decision 02/12/2026, D-2026-12-02-01 §1 and §2 Decision 1 / Decision 2 C) — the controller's declaration of its legal basis, per structure
 * and per capability, recorded before Pilotage (pro.outcome_measurement) or Sélections (pro.orientation_selections) process real personal data.
 *
 * The STRUCTURE is the controller: its administrator (the controller's representative) records the basis that applies to ITS activity. AccesDirectAide
 * (processor, art. 28) never chooses, approves or validates it: no blanket basis, no ADA-side approval. Shared by the server (api/_services/legal-basis.js,
 * migration 0071 CHECKs) and the console (src/components/pro/LegalBasisDeclaration.jsx).
 */

/** the capabilities that need a declaration before real use */
export const DECLARABLE_CAPABILITIES = Object.freeze(['pro.outcome_measurement', 'pro.orientation_selections']);

/** GDPR art. 6(1) points the decision allows (never consent for ordinary professional work; never the professional's ADA account contract) */
export const LEGAL_BASES = Object.freeze({
  e: 'Article 6, paragraphe 1, point e) du RGPD — mission d’intérêt public ou relevant de l’exercice de l’autorité publique, légalement établie',
  c: 'Article 6, paragraphe 1, point c) du RGPD — obligation légale précise qui impose le traitement',
  f: 'Article 6, paragraphe 1, point f) du RGPD — intérêt légitime d’un organisme privé, avec une analyse de mise en balance documentée',
  b: 'Article 6, paragraphe 1, point b) du RGPD — contrat avec la personne concernée, lorsque le traitement est réellement nécessaire à ce contrat',
});

/**
 * GDPR art. 9(2) conditions a structure may rely on for special-category data in a PROTECTED selection. 9(2)(h) carries its own conditions (art. 9(3):
 * professional secrecy under Union or national law); 9(2)(a) only where explicit consent is genuinely valid and appropriate. Encryption, pseudonymisation
 * or a warning are never substitutes.
 */
export const ART9_CONDITIONS = Object.freeze({
  a: 'Article 9, paragraphe 2, point a) — consentement explicite, seulement lorsqu’il est réellement libre et approprié',
  b: 'Article 9, paragraphe 2, point b) — obligations et droits en matière de droit du travail, de sécurité sociale et de protection sociale',
  c: 'Article 9, paragraphe 2, point c) — sauvegarde des intérêts vitaux, la personne étant dans l’incapacité de consentir',
  g: 'Article 9, paragraphe 2, point g) — motif d’intérêt public important, sur la base du droit de l’Union ou du droit français',
  h: 'Article 9, paragraphe 2, point h) — prise en charge sanitaire ou sociale, par un professionnel soumis au secret professionnel (article 9, paragraphe 3)',
});

/** the version of the declaration text the administrator confirms (recorded with each declaration) */
export const LEGAL_BASIS_TEXT_VERSION = 'declaration-base-juridique-v1-2026-12-02';
export const LEGAL_BASIS_TEXT = 'En qualité de représentant·e habilité·e de la structure, responsable du traitement, je déclare la base juridique applicable à notre '
  + 'activité pour cette fonction (et, pour des données relevant de l’article 9 du RGPD, la condition applicable). Cette déclaration engage la structure ; '
  + 'AccesDirectAide, sous-traitant, ne la choisit ni ne la valide. Elle est conservée avec son auteur, sa date et la version de ce texte.';

/**
 * D0303 (03/12/2026, audit « Corrections needed » 3b) — with the declaration, the administrator accepts FOR THE STRUCTURE the current structure conditions and
 * annex 2E (art. 28 agreement for Pilotage and Sélections; INSTITUTIONAL_COOPERATION_AND_DATA_AGREEMENTS_FR/ANNEXE_2E_ART28_PILOTAGE_SELECTIONS_FR_v2.md).
 * Both versions are stored with the declaration ("StructureLegalBasis"), with the accepting administrator and the date; the gate refuses a declaration whose
 * accepted versions are not these (a new version of either means a new acceptance). The conditions version is that of src/config/legal-drafts.js
 * LEGAL_DRAFTS_STRUCTURES_V12 (pinned by tests/unit/d0303-structure-acceptance.test.js; not imported here to keep the legal drafts out of this module).
 * R12 T5 (03/12/2026): conditions-structures v13 (C5 sub-processor changes, C9 end of the connection) binds the structure to new obligations, so a
 * declaration accepts v13 (LEGAL_DRAFTS_STRUCTURES_V13, pinned by tests/unit/r12-t5-legal-texts.test.js); a declaration that accepted v12 is no longer
 * current (acceptanceCurrent) and termsInForce needs v13 approved. Annex 2E v3 (reconciliation A1/A5/A7/A8/A10, CONTROL annex file v3, 03/12/2026):
 * ANNEX_2E_VERSION changes only with a new annex document.
 */
export const STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION = 'conditions-structures@v13-2026-12-03';
export const ANNEX_2E_VERSION = 'annexe-2E-art28-v3-2026-12-03';
/** where the administrator reads them: the conditions page (its § 3 describes annex 2E and the art. 28(3) commitments) */
export const STRUCTURE_CONDITIONS_PATH = '/conditions-structures';

/** a reference (LIA document, legal provision, secrecy arrangement): 3 to 200 characters, not a person's contact data */
export const REFERENCE_MIN = 3;
export const REFERENCE_MAX = 200;

/**
 * R12 SEL2 — a structure's own documented retention for selections LINKED to a case (AIPD P8-SEL § 8: « durée nécessaire à l'accompagnement, selon la
 * politique documentée de la structure ; défaut : deux ans après le dernier contact »). Declared with the Sélections legal basis, never longer than the
 * decided default (ORIENTATION_BASKET_LINKED_DAYS, 730) and never under 30 days; stored under this key of Structure.settings_json (no table, no column).
 */
export const LINKED_RETENTION_KEY = 'selectionLinkedRetention';
export const LINKED_RETENTION_MIN_DAYS = 30;
export const LINKED_RETENTION_MAX_DAYS = 730;

/** the refusal codes of api/_services/legal-basis.js: the console shows « Base juridique de la structure » when it meets one */
export const LEGAL_BASIS_CODES = Object.freeze(['LEGAL_BASIS_NOT_RECORDED', 'LEGAL_BASIS_ART9_NOT_RECORDED', 'LEGAL_BASIS_TERMS_NOT_ACCEPTED']);
/** @param {any} e a proRdvRequest error */
export const isLegalBasisRefusal = (e) => LEGAL_BASIS_CODES.includes(e?.payload?.error) || LEGAL_BASIS_CODES.includes(e?.payload?.code);
