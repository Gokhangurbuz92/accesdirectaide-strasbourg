// @ts-check
/**
 * R11 phase C — the interface wording of the case-document codes (namespace `casedocs`): types, statuses, intents, purposes, reasons, evidence levels and
 * the legal-level note of each type (SIGNATURE_DECISION_MATRIX.md). The native acknowledgement is never called a signature here; a paper signature is.
 */
import { useT } from '@/i18n';

export const labelOf = (/** @type {Record<string, string>} */ map, /** @type {string | null | undefined} */ code) => (code && map?.[code]) || code || '';

/** a Blob download started by an explicit click (never automatic, never an e-mail attachment) @param {string} fileName @param {string} mime @param {string} content */
export function downloadText(fileName, mime, content) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** SHA-256 of a text, in the browser (a person can check the fingerprint of what she downloaded) @param {string} text */
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function useCaseDocumentLabels() {
  const { t } = useT('casedocs');
  return {
    types: {
      COMPTE_RENDU_ENTRETIEN: t('casedocs:type.cr_entretien', 'Compte rendu d’entretien'), NOTE_SITUATION: t('casedocs:type.note_situation', 'Note de situation'),
      RAPPORT_SOCIAL: t('casedocs:type.rapport_social', 'Rapport social'), COMPTE_RENDU_COORDINATION: t('casedocs:type.cr_coordination', 'Compte rendu de coordination'),
      PROJET_ACCOMPAGNEMENT: t('casedocs:type.projet', 'Projet ou accord d’accompagnement'), BILAN_INTERMEDIAIRE: t('casedocs:type.bilan_inter', 'Bilan intermédiaire'),
      BILAN_FIN: t('casedocs:type.bilan_fin', 'Bilan de fin'), DEMANDE_TRANSMISSION: t('casedocs:type.transmission', 'Demande de transmission'),
      RECAP_CITOYEN: t('casedocs:type.recap', 'Récapitulatif pour la personne'), ATTESTATION_PRESENCE: t('casedocs:type.attestation', 'Attestation de rendez-vous ou de présence'),
      OUTIL_SUIVI: t('casedocs:type.outil', 'Outil de suivi'), FORMULAIRE_INSTITUTION: t('casedocs:type.institution', 'Formulaire d’un organisme (non disponible)'),
      PAPER_SIGNED_COPY: t('casedocs:type.paper_copy', 'Copie d’un document signé sur papier'),
    },
    statuses: {
      DRAFT: t('casedocs:status.draft', 'Brouillon'), IN_REVIEW: t('casedocs:status.in_review', 'En relecture'), FINALISED: t('casedocs:status.finalised', 'Finalisé'),
      SHARED: t('casedocs:status.shared', 'Finalisé et transmis'), SUPERSEDED: t('casedocs:status.superseded', 'Remplacé par une version plus récente'), WITHDRAWN: t('casedocs:status.withdrawn', 'Retiré'),
      APPROVED: t('casedocs:status.approved', 'Relu et approuvé'),
    },
    audiences: { INTERNAL: t('casedocs:audience.internal', 'Équipe de la structure (interne)'), CITIZEN: t('casedocs:audience.citizen', 'La personne accompagnée'), PARTNER: t('casedocs:audience.partner', 'Un partenaire (via une orientation)') },
    states: { VALUE: t('casedocs:state.value', 'Renseigné'), NOT_APPLICABLE: t('casedocs:state.na', 'Sans objet'), UNKNOWN: t('casedocs:state.unknown', 'Inconnu'), NOT_COLLECTED: t('casedocs:state.not_collected', 'Non renseigné') },
    intents: { ACKNOWLEDGE_RECEIPT: t('casedocs:intent.receipt', 'Accusé de réception'), CONFIRM_READ: t('casedocs:intent.read', 'Confirmation de lecture'), AGREE_CONTENT: t('casedocs:intent.agree', 'Accord sur le contenu') },
    requestStatuses: { PENDING: t('casedocs:req.pending', 'En attente'), ACKNOWLEDGED: t('casedocs:req.acknowledged', 'Répondu'), DECLINED: t('casedocs:req.declined', 'Refusé'), EXPIRED: t('casedocs:req.expired', 'Expiré'), CANCELLED: t('casedocs:req.cancelled', 'Retiré ou annulé') },
    shareStatuses: { PENDING: t('casedocs:share.sent', 'Envoyé'), ACKNOWLEDGED: t('casedocs:share.received', 'Réception confirmée'), DECLINED: t('casedocs:share.declined', 'Refusé'), EXPIRED: t('casedocs:share.expired', 'Expiré'), CANCELLED: t('casedocs:share.withdrawn', 'Retiré par la structure') },
    signers: { CITIZEN: t('casedocs:signer.citizen', 'La personne accompagnée'), PROFESSIONAL: t('casedocs:signer.pro', 'Un professionnel de la structure'), REPRESENTATIVE: t('casedocs:signer.rep', 'Un représentant légal (autorité vérifiée)') },
    evidence: { NATIVE_ACKNOWLEDGEMENT: t('casedocs:evidence.native', 'Accusé enregistré dans AccesDirectAide (pas une signature électronique certifiée)'), PAPER_RECORDED: t('casedocs:evidence.paper', 'Signature manuscrite sur papier, enregistrée') },
    paper: { RECORDED: t('casedocs:paper.recorded', 'Enregistrée, non vérifiée par un second membre'), CHECKED_AGAINST_ORIGINAL: t('casedocs:paper.checked', 'Copie vérifiée sur l’original par un second membre') },
    purposes: { FOR_INFORMATION: t('casedocs:purpose.info', 'Pour information'), FOR_YOUR_RECORDS: t('casedocs:purpose.records', 'Pour vos dossiers'), FOR_COMMENT: t('casedocs:purpose.comment', 'Pour avoir votre avis'), BEFORE_AGREEMENT: t('casedocs:purpose.before', 'Avant une demande d’accord') },
    declineReasons: { DISAGREE_CONTENT: t('casedocs:decline.disagree', 'Je ne suis pas d’accord avec le contenu'), NEED_CORRECTION: t('casedocs:decline.correction', 'Une information est à corriger'),
      NEED_MORE_TIME: t('casedocs:decline.time', 'J’ai besoin de plus de temps'), PREFER_PAPER: t('casedocs:decline.paper', 'Je préfère signer sur papier'), NOT_CONCERNED: t('casedocs:decline.not_concerned', 'Ce document ne me concerne pas'),
      OTHER: t('casedocs:decline.other', 'Autre raison'), NO_REASON_GIVEN: t('casedocs:decline.none', 'Je ne souhaite pas donner de raison') },
    cancelReasons: { CHANGED_DOCUMENT: t('casedocs:cancel.changed', 'Le document a changé'), SENT_BY_MISTAKE: t('casedocs:cancel.mistake', 'Envoyé par erreur'), NO_LONGER_NEEDED: t('casedocs:cancel.not_needed', 'Plus nécessaire'),
      DOCUMENT_WITHDRAWN: t('casedocs:cancel.withdrawn', 'Document retiré'), ACCESS_ENDED: t('casedocs:cancel.access', 'Accès terminé'), OTHER: t('casedocs:cancel.other', 'Autre') },
    withdrawReasons: { ERROR_IN_CONTENT: t('casedocs:withdraw.error', 'Erreur dans le contenu'), WRONG_PERSON: t('casedocs:withdraw.wrong_person', 'Mauvaise personne'), SENT_BY_MISTAKE: t('casedocs:withdraw.mistake', 'Envoyé par erreur'),
      REPLACED: t('casedocs:withdraw.replaced', 'Remplacé par un autre document'), PERSON_REQUEST: t('casedocs:withdraw.person', 'À la demande de la personne'), OTHER: t('casedocs:withdraw.other', 'Autre') },
    amendReasons: { FACTUAL_CORRECTION: t('casedocs:amend.fact', 'Correction d’un fait'), PERSON_CORRECTION_REQUEST: t('casedocs:amend.person', 'Correction demandée par la personne'),
      UPDATE_AFTER_EVENT: t('casedocs:amend.update', 'Mise à jour après un événement'), TYPO: t('casedocs:amend.typo', 'Faute de frappe'), OTHER: t('casedocs:amend.other', 'Autre') },
    legal: {
      INFORMATIVE: t('casedocs:legal.informative', 'Document d’information : une confirmation de lecture suffit ; elle ne vaut pas accord.'),
      INFORMATIVE_PERSON_INFORMED: t('casedocs:legal.person_informed', 'La personne peut confirmer qu’elle a lu ce rapport ; cela ne vaut ni accord ni consentement à une transmission.'),
      INTERNAL_NO_ACK: t('casedocs:legal.internal', 'Document interne : pas de demande d’accusé à la personne.'),
      AGREEMENT_EVIDENCE: t('casedocs:legal.agreement', 'Accord recueilli dans l’espace de la personne : preuve d’accord, pas une signature électronique qualifiée. La signature sur papier reste possible.'),
      AGREEMENT_EVIDENCE_PAPER_IF_FORMAL: t('casedocs:legal.agreement_formal', 'Accord recueilli dans l’espace de la personne : preuve d’accord, pas une signature. Si un texte impose une signature (par exemple un document individuel de prise en charge d’un établissement), faites signer sur papier.'),
      RECEIPT: t('casedocs:legal.receipt', 'Accusé de réception : prouve la remise, pas la lecture ni l’accord.'),
    },
    fieldErrors: { REQUIRED: t('casedocs:err.required', 'Obligatoire : renseignez-le ou choisissez « sans objet » ou « inconnu ».'), INVALID_DATE: t('casedocs:err.date', 'Date invalide.'),
      TOO_LONG: t('casedocs:err.too_long', 'Texte trop long.'), INVALID_AMOUNT: t('casedocs:err.amount', 'Montant invalide (exemple : 1234,50).'), INVALID_OPTION: t('casedocs:err.option', 'Choix invalide.'),
      EMPTY: t('casedocs:err.empty', 'Champ vide : choisissez un état si l’information manque.'), INTERNAL_NOT_SHAREABLE: t('casedocs:err.internal', 'Information interne : elle ne peut pas figurer dans ce document.'),
      OVERRIDE_REASON_REQUIRED: t('casedocs:err.override_reason', 'Indiquez pourquoi vous remplacez la donnée du dossier.'), INVALID_ITEM: t('casedocs:err.item', 'Ligne invalide.'), UNKNOWN_SOURCE: t('casedocs:err.source', 'Fiche du catalogue introuvable.') },
  };
}
