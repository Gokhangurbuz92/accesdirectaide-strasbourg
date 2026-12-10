/**
 * FA-D4 — simplified French drafts (« texte simplifié provisoire ») of the key citizen pages: home, orientation result, rights-record template,
 * account / data rights, error and empty states. French only: simplification is not translation (src/content/falc is never translated).
 *
 * Written following the rules of « Les règles du FALC », Unapei (https://falc.unapei.org/quest-ce-que-le-falc/les-regles-du-falc/, read on 18/11/2026):
 * choose the information and the order first, short and simple sentences, easy words, a difficult word explained, one sentence per line, text aligned to
 * the left, a sans-serif font of at least 14 points, concrete everyday examples.
 * The FIRST Unapei rule — people with an intellectual disability take part in writing and/or proofreading — has NOT been applied yet. These texts are
 * therefore NOT « FALC »: every draft carries the status `simplified-draft-awaiting-participatory-validation` and the page shows « Texte simplifié
 * provisoire ». The participatory review follows docs/falc/KIT_TEST_LECTEURS_FALC.md; only then may a status change, text by text, by a person.
 *
 * Content rules of the product kept here: no sentence says a person HAS a right or WILL get an aid (api/lib/entitlementWording.js); the platform never
 * decides; only facts the product actually does are described (checked against the pages' own French texts on 18/11/2026).
 */

export const FALC_DRAFT_STATUS = 'simplified-draft-awaiting-participatory-validation';
export const FALC_RULES_SOURCE = Object.freeze({ url: 'https://falc.unapei.org/quest-ce-que-le-falc/les-regles-du-falc/', publisher: 'Unapei', readOn: '2026-11-18' });

/** @typedef {{ heading: string, lines: string[], requiresApproved?: string }} FalcBlock   requiresApproved: « id@version » — the block is shown only once that legal text (or a newer one) is in force in the build (it states a fact that the release activates together with that text) */
/** @typedef {{ id: string, page: string, status: string, revisedOn: string, title: string, blocks: FalcBlock[], glossary?: Record<string, string> }} FalcPageDraft */

/** @type {Readonly<Record<string, FalcPageDraft>>} */
export const FALC_PAGE_DRAFTS = Object.freeze({
  home: {
    id: 'home', page: '/', status: FALC_DRAFT_STATUS, revisedOn: '2026-12-09',
    title: 'Ce site, c’est quoi ?',
    blocks: [
      { heading: 'Ce que vous trouvez ici', lines: [
        'Ce site parle des aides pour la vie de tous les jours.',
        'Par exemple : payer le loyer, se soigner, trouver un travail.',
        'Il explique aussi les démarches.',
        'Une démarche, c’est ce qu’il faut faire pour demander une aide.',
        'Il donne aussi des lieux où des personnes peuvent vous aider.',
        'Ces lieux sont à Strasbourg et autour de Strasbourg.',
      ] },
      { heading: 'D’où viennent les informations', lines: [
        'Les informations viennent de sites officiels.',
        'Un site officiel, c’est le site de l’État ou d’un organisme public.',
        'Chaque fiche dit quand elle a été vérifiée.',
      ] },
      { heading: 'Ce que le site ne fait pas', lines: [
        'Le site ne décide pas si vous pouvez avoir une aide.',
        'C’est l’organisme qui verse l’aide qui décide.',
        'Par exemple : la CAF ou la mairie.',
        'La CAF, c’est la Caisse d’allocations familiales.',
      ] },
      { heading: 'Comment commencer', lines: [
        'Écrivez ce que vous cherchez dans la case de recherche.',
        'Ou choisissez un besoin, par exemple « logement ».',
        'Vous pouvez aussi répondre aux questions de l’assistant.',
      ] },
    ],
  },
  orientationResult: {
    id: 'orientationResult', page: '/orientation', status: FALC_DRAFT_STATUS, revisedOn: '2026-11-18',
    title: 'Comment lire ce résultat ?',
    blocks: [
      { heading: 'Ce que vous voyez', lines: [
        'Vous voyez des aides, des démarches et des lieux.',
        'Ils parlent peut-être de votre situation.',
        'Ce n’est pas une décision.',
        'Ce résultat ne dit pas que vous allez recevoir une aide.',
      ] },
      { heading: 'Ce que vous pouvez faire', lines: [
        'Ouvrez une fiche pour lire les détails.',
        'Regardez qui décide et comment faire la demande.',
        'Vous pouvez imprimer le résultat.',
        'Vous pouvez aussi créer un lien pour le montrer à un professionnel.',
      ] },
      { heading: 'Si vous voulez parler à une personne', lines: [
        'Allez au CCAS de votre commune.',
        'Le CCAS, c’est le service social de la mairie.',
        'Vous pouvez aussi aller dans une Maison des solidarités.',
        'Ou dans un espace France Services.',
      ] },
    ],
  },
  rightDetail: {
    id: 'rightDetail', page: '/aides/:slug', status: FALC_DRAFT_STATUS, revisedOn: '2026-11-18',
    title: 'Comment lire cette fiche ?',
    blocks: [
      { heading: 'Cette fiche explique une aide', lines: [
        'Elle dit à quoi sert l’aide.',
        'Elle dit qui peut la demander.',
        'Elle dit comment faire la demande.',
      ] },
      { heading: 'Qui décide', lines: [
        'Le site ne décide pas.',
        'L’organisme qui verse l’aide étudie votre demande.',
        'C’est lui qui dit oui ou non.',
      ] },
      { heading: 'La source', lines: [
        'Sur la fiche, vous voyez la source.',
        'La source, c’est le site officiel où l’information est écrite.',
        'Vous voyez aussi la date de vérification.',
        'Si la date est ancienne, vérifiez sur le site officiel.',
      ] },
    ],
  },
  accountData: {
    id: 'accountData', page: '/compte/parametres', status: FALC_DRAFT_STATUS, revisedOn: '2026-12-01',
    title: 'Vos informations dans votre compte',
    blocks: [
      { heading: 'Voir vos informations', lines: [
        'Vous pouvez télécharger une copie de vos informations.',
        'Appuyez sur « Exporter mes données ».',
        'Le fichier contient les informations de votre compte.',
      ] },
      { heading: 'Corriger vos informations', lines: [
        'Allez dans « Mon profil ».',
        'Changez ce qui est faux.',
        'Enregistrez.',
      ] },
      { heading: 'Supprimer votre compte', lines: [
        'Appuyez sur « Supprimer mon compte ».',
        'Votre demande est enregistrée.',
        'Nous nous en occupons ensuite.',
        'Vos informations, vos rendez-vous et vos messages sont supprimés.',
        'La loi oblige parfois à garder quelques informations.',
        'Dans ce cas, nous vous le disons.',
      ] },
      { heading: 'Une question', lines: [
        'Écrivez-nous avec la page « Contact ».',
      ] },
    ],
  },
  notFound: {
    id: 'notFound', page: '*', status: FALC_DRAFT_STATUS, revisedOn: '2026-11-18',
    title: 'Cette page n’existe pas',
    blocks: [
      { heading: 'Que faire ?', lines: [
        'L’adresse de la page est peut-être fausse.',
        'Ou la page a été enlevée.',
        'Retournez à l’accueil.',
        'Ou cherchez avec la case de recherche.',
      ] },
    ],
  },
  serviceError: {
    id: 'serviceError', page: '(erreur)', status: FALC_DRAFT_STATUS, revisedOn: '2026-11-18',
    title: 'Le site a un problème',
    blocks: [
      { heading: 'Que faire ?', lines: [
        'Ce n’est pas de votre faute.',
        'Attendez quelques minutes.',
        'Puis essayez encore.',
        'Si le problème continue, écrivez-nous avec la page « Contact ».',
      ] },
    ],
  },
  emptyResults: {
    id: 'emptyResults', page: '/aides, /structures, /recherche', status: FALC_DRAFT_STATUS, revisedOn: '2026-12-09',
    title: 'Nous n’avons rien trouvé',
    blocks: [
      { heading: 'Que faire ?', lines: [
        'Essayez un autre mot.',
        'Par exemple : « loyer » à la place de « APL ».',
        'APL veut dire aide personnalisée au logement.',
        'Enlevez des filtres.',
        'Un filtre, c’est un choix qui limite les résultats.',
      ] },
    ],
  },
  // R11-E (directive 03 §4, §3.1, §3.2, §3.4): the critical steps of the citizen journey — same rules, same provisional status
  startHere: {
    id: 'startHere', page: '/par-ou-commencer', status: FALC_DRAFT_STATUS, revisedOn: '2026-12-09',
    title: 'Par où commencer ?',
    blocks: [
      { heading: 'Choisissez ce qui vous ressemble', lines: [
        'Vous connaissez le nom de l’aide ?',
        'Cherchez ce nom.',
        'Vous avez un problème ?',
        'Choisissez votre situation, par exemple « loyer ».',
      ] },
      { heading: 'Vous ne savez pas à qui parler', lines: [
        'Des personnes peuvent vous aider.',
        'Allez dans une France services, au CCAS ou à la mairie.',
        'Le CCAS, c’est le service social de la mairie.',
        'Vous n’avez pas besoin d’Internet pour cela.',
      ] },
      { heading: 'Le site ne décide pas', lines: [
        'Le site vous montre des informations.',
        'C’est l’organisme qui décide pour votre aide.',
      ] },
    ],
  },
  monEspace: {
    id: 'monEspace', page: '/compte', status: FALC_DRAFT_STATUS, revisedOn: '2026-12-01',
    title: 'Mon Espace, c’est quoi ?',
    blocks: [
      { heading: 'En haut de la page', lines: [
        'Vous voyez ce que vous devez faire.',
        'Vous voyez votre prochain rendez-vous.',
        'Vous voyez vos dates importantes.',
      ] },
      { heading: 'Si vous avez besoin d’aide', lines: [
        'Appuyez sur « J’ai besoin d’aide ».',
        'Le site vous montre où trouver une personne.',
      ] },
    ],
  },
  actionPlan: {
    id: 'actionPlan', page: '/compte/parcours', status: FALC_DRAFT_STATUS, revisedOn: '2026-12-01',
    title: 'Mon plan d’action',
    blocks: [
      { heading: 'À quoi sert le plan', lines: [
        'Le plan montre vos démarches.',
        'Une démarche, c’est ce qu’il faut faire pour demander une aide.',
        'Vous dites vous-même où vous en êtes.',
      ] },
      { heading: 'Les dates', lines: [
        'Une date officielle vient d’un site officiel.',
        'Un rappel, c’est une date que vous choisissez.',
        'Un rappel n’est pas une date officielle.',
      ] },
      { heading: 'Personne ne voit votre plan', lines: [
        'Seulement vous voyez votre plan.',
        'Le site ne dépose rien à votre place.',
      ] },
      // R12.3 (L-04, D-2026-12-08-02): true only once the deletion runs — released with notice v22 (gdpr-purge parcoursClosedStepsDeleted, citizen-inbox notice)
      { heading: 'Quand une démarche est finie', requiresApproved: 'notice-confidentialite@v22-2026-12-08', lines: [
        'Vous pouvez supprimer une démarche quand vous voulez.',
        'Une démarche finie est effacée après 2 ans.',
        'Un message vous prévient 1 mois avant.',
        'Avant, vous pouvez garder une copie.',
      ] },
      // R13 (C08, notice v23 A1): shown only once notice v23 is in force in this build — the consented reminders outside Mon Espace, never by SMS
      { heading: 'Recevoir un rappel', requiresApproved: 'notice-confidentialite@v23-2026-12-10', lines: [
        'Vous pouvez recevoir un rappel avant une date.',
        'Le rappel arrive 7 jours avant, puis 1 jour avant.',
        'Il arrive par e-mail, dans le navigateur ou sur Telegram.',
        'Seulement si vous dites oui.',
        'Le rappel donne la date, pas le nom de la démarche.',
        'Vous pouvez dire non quand vous voulez, dans « Mon compte ».',
        'Il n’y a pas de rappel par SMS.',
      ] },
    ],
  },
  appointmentPrep: {
    id: 'appointmentPrep', page: '/compte/rendez-vous', status: FALC_DRAFT_STATUS, revisedOn: '2026-12-01',
    title: 'Préparer mon rendez-vous',
    blocks: [
      { heading: 'Avant le rendez-vous', lines: [
        'Regardez la date et l’heure.',
        'Regardez l’adresse.',
        'Demandez à la structure quels papiers apporter.',
      ] },
      { heading: 'Si vous ne pouvez pas venir', lines: [
        'Vous pouvez déplacer le rendez-vous jusqu’à un jour avant.',
        'Vous pouvez aussi l’annuler.',
      ] },
    ],
  },
  // R12.2 D4-§22-02: the questions people ask about the site (/questions-frequentes) — how the site works only (account, search, appointments, personal
  // information, help), never a rule of law; every line was checked against src/components/help/faqContent.js (07/12/2026). Same rules, same status.
  faq: {
    id: 'faq', page: '/questions-frequentes', status: FALC_DRAFT_STATUS, revisedOn: '2026-12-09',
    title: 'Les questions sur le site, en facile à lire',
    blocks: [
      { heading: 'Le site', lines: [
        'Le site est gratuit.',
        'Vous pouvez lire les fiches sans compte.',
        'Le site donne des informations.',
        'Le site ne décide pas pour votre aide.',
        'C’est l’organisme qui décide.',
        'Par exemple : la CAF ou la mairie.',
        'La CAF, c’est la Caisse d’allocations familiales.',
      ] },
      { heading: 'Chercher une information', lines: [
        'Écrivez un mot dans la case de recherche.',
        'Par exemple : « loyer ».',
        'Vous pouvez choisir votre commune.',
        'Le site montre alors d’abord les lieux de votre commune.',
      ] },
      { heading: 'Votre compte', lines: [
        'Un compte sert à suivre vos démarches et vos rendez-vous.',
        'Pour créer un compte, il faut une adresse e-mail.',
        'Il faut aussi avoir 18 ans ou plus.',
        'Vous avez oublié votre mot de passe ?',
        'Appuyez sur « Mot de passe oublié ».',
        'Certaines parties du compte ne sont pas encore ouvertes.',
      ] },
      { heading: 'Les rendez-vous', lines: [
        'Certaines structures proposent des rendez-vous sur le site.',
        'Sur leur fiche, appuyez sur « Voir les créneaux disponibles ».',
        'Sinon, contactez directement la structure.',
        'Pour déplacer ou annuler, allez dans « Mes rendez-vous ».',
      ] },
      { heading: 'Vos informations personnelles', lines: [
        'Pour lire le site, nous ne vous demandons rien.',
        'Avec un compte, nous gardons ce que vous enregistrez.',
        'Il n’y a pas de publicité.',
        'Nous ne vendons pas vos informations.',
        'N’écrivez pas d’informations sur votre santé dans un message.',
        'Vous pouvez demander la suppression de votre compte.',
      ] },
      { heading: 'Besoin d’aide ?', lines: [
        'Le site ne s’occupe pas de votre dossier.',
        'Une personne peut vous aider dans un lieu d’accueil.',
        'Par exemple : le CCAS ou France Services.',
        'Le CCAS, c’est le service social de la mairie.',
        'En cas de danger, appelez le 112.',
      ] },
    ],
  },
});
