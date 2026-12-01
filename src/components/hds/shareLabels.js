// @ts-nocheck
/** CR-01 D-15 — the labels of the closed lists (one literal call per code, so that every language file carries them) @param {(k: string, d: string) => string} t */
export function shareLabels(t) {
  return {
    purpose: {
      ACCOMPANIMENT: t('compte:hds_dossiers.purpose_ACCOMPANIMENT', 'm’accompagner dans mes démarches'),
      RIGHTS_APPLICATION: t('compte:hds_dossiers.purpose_RIGHTS_APPLICATION', 'préparer ou examiner ma demande d’aide ou de droit'),
      HOUSING: t('compte:hds_dossiers.purpose_HOUSING', 'ma demande de logement ou d’hébergement'),
      ORIENTATION: t('compte:hds_dossiers.purpose_ORIENTATION', 'm’orienter vers le service adapté à ma situation'),
    },
    section: {
      SUMMARY: t('compte:hds_dossiers.secs_SUMMARY', 'titre et texte'),
      DOCUMENTS: t('compte:hds_dossiers.secs_DOCUMENTS', 'documents'),
      HEALTH: t('compte:hds_dossiers.secs_HEALTH', 'informations de santé'),
    },
  };
}

