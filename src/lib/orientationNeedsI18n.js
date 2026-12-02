// The labels of src/config/orientationNeeds.js in the interface language, at display time only (the server, api/_services/orientation-basket.js, keeps the
// French list as it is). Same codes, terms and order; French stays the default text of each key, so the French screens are unchanged.
import { useMemo } from 'react';
import { useT } from '@/i18n';
import { BASKET_MODES, FOLLOW_UPS, ITEM_KINDS, ORIENTATION_NEEDS, REASON_CODES } from '@/config/orientationNeeds';

/** keeps the French map's keys and order; a key without a translation keeps its French label @param {Readonly<Record<string, string>>} base @param {Readonly<Record<string, string>>} labels */
const over = (base, labels) => Object.freeze(Object.fromEntries(Object.keys(base).map((k) => [k, labels[k] || base[k]])));

export function useOrientationLabels() {
  const { t, i18n } = useT('pro');
  const lang = i18n.language;
  return useMemo(() => {
    /** @type {Record<string, string>} */
    const needLabels = {
      LOGEMENT: t('pro:orientation_needs.logement', 'Logement, hébergement'), SANTE: t('pro:orientation_needs.sante', 'Santé, soins'),
      HANDICAP: t('pro:orientation_needs.handicap', 'Handicap'), AUTONOMIE: t('pro:orientation_needs.autonomie', 'Personnes âgées, autonomie'),
      EMPLOI: t('pro:orientation_needs.emploi', 'Emploi, insertion'), FAMILLE: t('pro:orientation_needs.famille', 'Famille, enfants'),
      BUDGET: t('pro:orientation_needs.budget', 'Budget, alimentation, dettes'), DROITS: t('pro:orientation_needs.droits', 'Accès aux droits, démarches'),
      MOBILITE: t('pro:orientation_needs.mobilite', 'Mobilité, transport'), SEJOUR: t('pro:orientation_needs.sejour', 'Droit au séjour, personnes étrangères'),
      LIEN_SOCIAL: t('pro:orientation_needs.lien_social', 'Lien social, culture, loisirs'),
    };
    const needs = Object.freeze(ORIENTATION_NEEDS.map((n) => Object.freeze({ ...n, label: needLabels[n.code] || n.label })));
    const needLabel = (/** @type {string} */ code) => needs.find((n) => n.code === code)?.label || code;
    const followUps = over(FOLLOW_UPS, {
      A_PROPOSER: t('pro:orientation_follow_ups.a_proposer', 'À proposer'), PROPOSE: t('pro:orientation_follow_ups.propose', 'Proposé à la personne'),
      FAIT: t('pro:orientation_follow_ups.fait', 'Démarche faite'), SANS_SUITE: t('pro:orientation_follow_ups.sans_suite', 'Sans suite'),
    });
    const itemKinds = over(ITEM_KINDS, {
      aide: t('pro:orientation_item_kinds.aide', 'Aide'), demarche: t('pro:orientation_item_kinds.demarche', 'Démarche'), structure: t('pro:orientation_item_kinds.structure', 'Lieu d’accueil'),
    });
    // R12 P8-SEL: the structured reasons and the three selection modes
    const reasons = over(REASON_CODES, {
      MATCHES_NEED: t('pro:orientation_reasons.matches_need', 'Correspond à un besoin retenu'), FIRST_STEP: t('pro:orientation_reasons.first_step', 'Première démarche à engager'),
      NEARBY: t('pro:orientation_reasons.nearby', 'Lieu proche ou facile d’accès'), INFORMATION: t('pro:orientation_reasons.information', 'Pour information'),
      ALTERNATIVE: t('pro:orientation_reasons.alternative', 'Solution complémentaire ou de repli'), TO_CHECK: t('pro:orientation_reasons.to_check', 'À vérifier au prochain entretien'),
      REFERENCE: t('pro:orientation_reasons.reference', 'Ressource de référence sur le thème'),
    });
    const modes = over(BASKET_MODES, {
      RESOURCE: t('pro:selections.mode_resource', 'Collection de ressources (aucune personne)'),
      INDIVIDUAL: t('pro:selections.mode_individual', 'Préparation d’orientation ordinaire (non sensible)'),
      PROTECTED: t('pro:selections.mode_protected', 'Sélection protégée (santé, handicap, dossier suivi)'),
    });
    return { needs, needLabel, followUps, itemKinds, reasons, modes };
  }, [t, lang]);   // eslint-disable-line react-hooks/exhaustive-deps -- the labels follow the interface language
}
