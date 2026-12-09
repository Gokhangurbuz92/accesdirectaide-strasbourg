/**
 * R12.2 D4-§22-02 — the easy-to-read version of « Questions fréquentes » in the OTHER interface languages. In French the canonical text is the simplified
 * draft `faq` of src/content/falc/citizenPages.fr.js (shown by FalcPageDraft, with its provisional label). FALC is a French simplification, not a
 * translation: in English, Turkish, Arabic, German and Ukrainian this is a PLAIN-LANGUAGE equivalent of that same draft, line for line, about how the
 * site works only (account, search, appointments, personal information, help) — never a rule of law, never that a person HAS a right.
 * The French defaults below are the draft's lines, word for word (pinned by tests/unit/r122-faq-easy-read.test.jsx).
 * Literal t() calls only: scripts/i18n-check.mjs reads the keys and French defaults from this file.
 */

/** @typedef {{ heading: string, lines: string[] }} EasyBlock */

/** @param {(key: string, fallback: string) => string} t @returns {{ title: string, blocks: EasyBlock[] }} */
export function buildFaqEasy(t) {
  return {
    title: t('help:faq.easy.title', 'Les questions sur le site, en facile à lire'),
    blocks: [
      { heading: t('help:faq.easy.site.h', 'Le site'), lines: [
        t('help:faq.easy.site.1', 'Le site est gratuit.'),
        t('help:faq.easy.site.2', 'Vous pouvez lire les fiches sans compte.'),
        t('help:faq.easy.site.3', 'Le site donne des informations.'),
        t('help:faq.easy.site.4', 'Le site ne décide pas pour votre aide.'),
        t('help:faq.easy.site.5', 'C’est l’organisme qui décide.'),
        t('help:faq.easy.site.6', 'Par exemple : la CAF ou la mairie.'),
        t('help:faq.easy.site.caf', 'La CAF, c’est la Caisse d’allocations familiales.'),
      ] },
      { heading: t('help:faq.easy.search.h', 'Chercher une information'), lines: [
        t('help:faq.easy.search.1', 'Écrivez un mot dans la case de recherche.'),
        t('help:faq.easy.search.2', 'Par exemple : « loyer ».'),
        t('help:faq.easy.search.3', 'Vous pouvez choisir votre commune.'),
        t('help:faq.easy.search.4', 'Le site montre alors d’abord les lieux de votre commune.'),
      ] },
      { heading: t('help:faq.easy.account.h', 'Votre compte'), lines: [
        t('help:faq.easy.account.1', 'Un compte sert à suivre vos démarches et vos rendez-vous.'),
        t('help:faq.easy.account.2', 'Pour créer un compte, il faut une adresse e-mail.'),
        t('help:faq.easy.account.3', 'Il faut aussi avoir 18 ans ou plus.'),
        t('help:faq.easy.account.4', 'Vous avez oublié votre mot de passe ?'),
        t('help:faq.easy.account.5', 'Appuyez sur « Mot de passe oublié ».'),
        t('help:faq.easy.account.6', 'Certaines parties du compte ne sont pas encore ouvertes.'),
      ] },
      { heading: t('help:faq.easy.rdv.h', 'Les rendez-vous'), lines: [
        t('help:faq.easy.rdv.1', 'Certaines structures proposent des rendez-vous sur le site.'),
        t('help:faq.easy.rdv.2', 'Sur leur fiche, appuyez sur « Voir les créneaux disponibles ».'),
        t('help:faq.easy.rdv.3', 'Sinon, contactez directement la structure.'),
        t('help:faq.easy.rdv.4', 'Pour déplacer ou annuler, allez dans « Mes rendez-vous ».'),
      ] },
      { heading: t('help:faq.easy.data.h', 'Vos informations personnelles'), lines: [
        t('help:faq.easy.data.1', 'Pour lire le site, nous ne vous demandons rien.'),
        t('help:faq.easy.data.2', 'Avec un compte, nous gardons ce que vous enregistrez.'),
        t('help:faq.easy.data.3', 'Il n’y a pas de publicité.'),
        t('help:faq.easy.data.4', 'Nous ne vendons pas vos informations.'),
        t('help:faq.easy.data.5', 'N’écrivez pas d’informations sur votre santé dans un message.'),
        t('help:faq.easy.data.6', 'Vous pouvez demander la suppression de votre compte.'),
      ] },
      { heading: t('help:faq.easy.help.h', 'Besoin d’aide ?'), lines: [
        t('help:faq.easy.help.1', 'Le site ne s’occupe pas de votre dossier.'),
        t('help:faq.easy.help.2', 'Une personne peut vous aider dans un lieu d’accueil.'),
        t('help:faq.easy.help.3', 'Par exemple : le CCAS ou France Services.'),
        t('help:faq.easy.help.ccas', 'Le CCAS, c’est le service social de la mairie.'),
        t('help:faq.easy.help.4', 'En cas de danger, appelez le 112.'),
      ] },
    ],
  };
}
