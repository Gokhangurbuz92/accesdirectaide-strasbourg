// @ts-check
/**
 * R11 phase C — the document types of an individual accompaniment (directive 01 §7.1) and what each may be used for: audiences, the acknowledgement
 * intents a structure may request, the required signers, and the legal-level note shown in the interface. Shared by the server (the rules) and the
 * browser (the choices). Source of the levels: CONTROL/master/completion/RESEARCH_TO_IMPLEMENTATION_2026-12-01/SIGNATURE_DECISION_MATRIX.md and owner
 * decision D-2026-12-01-04 (native acknowledgement only; never labelled qualified or advanced; paper alternative; no provider).
 *
 * The native acknowledgement is EVIDENCE OF A DELIBERATE ACT (receipt, reading, agreement) by an authenticated person on an exact version (hash). It is
 * not an electronic signature in the sense of eIDAS art. 3, 25–26 that the platform would certify, and never a qualified one (only a qualified signature
 * benefits from the presumption of reliability: Code civil art. 1367 al. 2, décret 2017-1416). Every type keeps the paper alternative.
 */

export const DOCUMENT_TYPES = Object.freeze({
  COMPTE_RENDU_ENTRETIEN: { audiences: ['INTERNAL', 'CITIZEN'], intents: ['CONFIRM_READ'], requiredSigners: {}, legal: 'INFORMATIVE' },
  NOTE_SITUATION: { audiences: ['INTERNAL', 'CITIZEN'], intents: ['CONFIRM_READ'], requiredSigners: {}, legal: 'INFORMATIVE' },
  RAPPORT_SOCIAL: { audiences: ['INTERNAL', 'CITIZEN', 'PARTNER'], intents: ['CONFIRM_READ'], requiredSigners: {}, legal: 'INFORMATIVE_PERSON_INFORMED' },
  COMPTE_RENDU_COORDINATION: { audiences: ['INTERNAL', 'PARTNER'], intents: [], requiredSigners: {}, legal: 'INTERNAL_NO_ACK' },
  PROJET_ACCOMPAGNEMENT: { audiences: ['INTERNAL', 'CITIZEN'], intents: ['AGREE_CONTENT', 'CONFIRM_READ'], requiredSigners: { AGREE_CONTENT: ['CITIZEN', 'PROFESSIONAL'] }, legal: 'AGREEMENT_EVIDENCE_PAPER_IF_FORMAL' },
  BILAN_INTERMEDIAIRE: { audiences: ['INTERNAL', 'CITIZEN'], intents: ['CONFIRM_READ', 'AGREE_CONTENT'], requiredSigners: { AGREE_CONTENT: ['CITIZEN'] }, legal: 'AGREEMENT_EVIDENCE' },
  BILAN_FIN: { audiences: ['INTERNAL', 'CITIZEN'], intents: ['CONFIRM_READ', 'AGREE_CONTENT'], requiredSigners: { AGREE_CONTENT: ['CITIZEN'] }, legal: 'AGREEMENT_EVIDENCE' },
  DEMANDE_TRANSMISSION: { audiences: ['INTERNAL', 'PARTNER'], intents: [], requiredSigners: {}, legal: 'INTERNAL_NO_ACK' },
  RECAP_CITOYEN: { audiences: ['CITIZEN'], intents: ['ACKNOWLEDGE_RECEIPT', 'CONFIRM_READ'], requiredSigners: {}, legal: 'RECEIPT' },
  ATTESTATION_PRESENCE: { audiences: ['CITIZEN'], intents: ['ACKNOWLEDGE_RECEIPT'], requiredSigners: {}, legal: 'RECEIPT' },
  OUTIL_SUIVI: { audiences: ['INTERNAL', 'CITIZEN'], intents: ['CONFIRM_READ'], requiredSigners: {}, legal: 'INFORMATIVE' },
});
/** listed in the editor as NOT available: an institution's own form needs an approved template and that institution's permission (none today) */
export const UNAVAILABLE_TYPES = Object.freeze(['FORMULAIRE_INSTITUTION']);
export const INTENTS = Object.freeze(['ACKNOWLEDGE_RECEIPT', 'CONFIRM_READ', 'AGREE_CONTENT']);
/** signer kinds the native workflow serves today. REPRESENTATIVE needs a verified authority covering case documents (none yet → refused); PARTNER: no */
export const SIGNER_KINDS = Object.freeze(['CITIZEN', 'PROFESSIONAL', 'REPRESENTATIVE']);
/** the two evidence levels of migration 0066 (CHECK): nothing else exists, and no label of this product calls them a qualified or advanced signature */
export const EVIDENCE_LEVELS = Object.freeze(['NATIVE_ACKNOWLEDGEMENT', 'PAPER_RECORDED']);
/** share purposes (what the person receives the document for) */
export const SHARE_PURPOSES = Object.freeze(['FOR_INFORMATION', 'FOR_YOUR_RECORDS', 'FOR_COMMENT', 'BEFORE_AGREEMENT']);
/** the signer order reserved for the share row of a version (acknowledgement signers use 1..19) */
export const SHARE_SIGNER_ORDER = 20;
export const DECLINE_REASONS = Object.freeze(['DISAGREE_CONTENT', 'NEED_CORRECTION', 'NEED_MORE_TIME', 'PREFER_PAPER', 'NOT_CONCERNED', 'OTHER', 'NO_REASON_GIVEN']);
export const CANCEL_REASONS = Object.freeze(['CHANGED_DOCUMENT', 'SENT_BY_MISTAKE', 'NO_LONGER_NEEDED', 'DOCUMENT_WITHDRAWN', 'ACCESS_ENDED', 'OTHER']);
export const WITHDRAW_REASONS = Object.freeze(['ERROR_IN_CONTENT', 'WRONG_PERSON', 'SENT_BY_MISTAKE', 'REPLACED', 'PERSON_REQUEST', 'OTHER']);
export const AMEND_REASONS = Object.freeze(['FACTUAL_CORRECTION', 'PERSON_CORRECTION_REQUEST', 'UPDATE_AFTER_EVENT', 'TYPO', 'OTHER']);
/** words a label of this product must never use about the native acknowledgement (tests/unit/r11c-* read every locale) */
export const FORBIDDEN_LABELS = Object.freeze([/signature\s+électronique\s+(qualifiée|avancée)/i, /qualified\s+(electronic\s+)?signature/i, /advanced\s+(electronic\s+)?signature/i,
  /signé\s+électroniquement/i, /electronically\s+signed/i]);

/** @param {string} type */
export const typePolicy = (type) => /** @type {any} */ (DOCUMENT_TYPES)[type] || null;
