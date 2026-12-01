// @ts-nocheck
/**
 * R11-E — the labels of the codes of « Mon plan d'action » (src/lib/parcoursFollowup.js), the access-condition rows (src/lib/accessConditions.js), the
 * « Par où commencer ? » profiles (src/lib/startProfiles.js) and the life events, in the interface language. One explicit t() call per key, so
 * scripts/i18n-check.mjs sees and checks each of them in the six languages.
 */
import { useMemo } from 'react';
import { useT } from '@/i18n';

export function useJourneyLabels() {
  const { t } = useT('journey');
  return useMemo(() => ({
    priority: { HIGH: t('journey:priority.HIGH', 'Priorité haute'), MEDIUM: t('journey:priority.MEDIUM', 'Priorité moyenne'), LOW: t('journey:priority.LOW', 'Priorité basse') },
    whoActs: { ME: t('journey:who.ME', 'Moi'), ORGANISATION: t('journey:who.ORGANISATION', 'L’organisme'), HELPER: t('journey:who.HELPER', 'Une personne qui m’aide'), PROFESSIONAL: t('journey:who.PROFESSIONAL', 'Un ou une professionnelle qui m’accompagne') },
    awaiting: { NOTHING: t('journey:awaiting.NOTHING', 'Rien pour le moment'), DECISION: t('journey:awaiting.DECISION', 'Une décision'), DOCUMENT_REQUEST: t('journey:awaiting.DOCUMENT_REQUEST', 'Une demande de documents'), APPOINTMENT: t('journey:awaiting.APPOINTMENT', 'Un rendez-vous'), PAYMENT: t('journey:awaiting.PAYMENT', 'Un paiement'), ANSWER: t('journey:awaiting.ANSWER', 'Une réponse à ma question') },
    documents: { NOT_CHECKED: t('journey:documents.NOT_CHECKED', 'Pas encore vérifiés'), MISSING: t('journey:documents.MISSING', 'Il en manque'), READY: t('journey:documents.READY', 'Prêts') },
    channel: { ONLINE: t('journey:channel.ONLINE', 'En ligne'), IN_PERSON: t('journey:channel.IN_PERSON', 'Sur place, au guichet'), PHONE: t('journey:channel.PHONE', 'Par téléphone'), POST: t('journey:channel.POST', 'Par courrier'), WITH_HELPER: t('journey:channel.WITH_HELPER', 'Avec une personne qui m’aide') },
    obstacles: { DOCUMENTS_MISSING: t('journey:obstacle.DOCUMENTS_MISSING', 'Il me manque des papiers'), NO_INTERNET: t('journey:obstacle.NO_INTERNET', 'Pas d’accès à Internet'), NO_DEVICE: t('journey:obstacle.NO_DEVICE', 'Pas d’ordinateur ni de smartphone'), LANGUAGE: t('journey:obstacle.LANGUAGE', 'La langue'), HARD_TO_UNDERSTAND: t('journey:obstacle.HARD_TO_UNDERSTAND', 'Difficile à comprendre'), CANNOT_REACH: t('journey:obstacle.CANNOT_REACH', 'Je n’arrive pas à joindre l’organisme'), TRANSPORT: t('journey:obstacle.TRANSPORT', 'Le trajet'), WAITING_LONG: t('journey:obstacle.WAITING_LONG', 'L’attente est longue'), COST: t('journey:obstacle.COST', 'Le coût') },
    marks: { official: t('journey:mark.official', 'Date officielle'), estimate: t('journey:mark.estimate', 'Date annoncée (estimation)'), reminder: t('journey:mark.reminder', 'Mon rappel'), submitted: t('journey:mark.submitted', 'Déposée le (selon moi)') },
    access: {
      rows: { provides: t('journey:access.row.provides', 'Ce que le lieu propose'), public: t('journey:access.row.public', 'Pour qui'), conditions: t('journey:access.row.conditions', 'Conditions d’accès'), coverage: t('journey:access.row.coverage', 'Zone couverte'), cost: t('journey:access.row.cost', 'Coût'), languages: t('journey:access.row.languages', 'Langues'), accessibility: t('journey:access.row.accessibility', 'Accessibilité'), hours: t('journey:access.row.hours', 'Horaires'), booking: t('journey:access.row.booking', 'Comment demander un rendez-vous ou le contacter'), documents: t('journey:access.row.documents', 'Documents à apporter'), waiting: t('journey:access.row.waiting', 'Délai ou place disponible') },
      states: { confirmed: t('journey:access.state.confirmed', 'Vérifié'), outdated: t('journey:access.state.outdated', 'À revérifier (vérification ancienne)'), declared: t('journey:access.state.declared', 'Déclaré, non vérifié par AccesDirectAide'), estimated: t('journey:access.state.estimated', 'Estimation'), unknown: t('journey:access.state.unknown', 'Non connu') },
      booking: { online_ada: t('journey:access.booking.online_ada', 'Demande de rendez-vous en ligne sur AccesDirectAide'), online_external: t('journey:access.booking.online_external', 'Rendez-vous sur le site du lieu'), phone: t('journey:access.booking.phone', 'Téléphone'), email: t('journey:access.booking.email', 'Courriel'), website: t('journey:access.booking.website', 'Site internet'), on_site: t('journey:access.booking.on_site', 'Sur place, à l’adresse indiquée') },
      stepFree: t('journey:access.step_free', 'Accessible aux personnes à mobilité réduite (selon la source)'),
    },
    profiles: {
      knows_aid: { title: t('journey:start.knows_aid.title', 'Je connais le nom de l’aide ou de la démarche'), body: t('journey:start.knows_aid.body', 'Cherchez-la par son nom : la fiche officielle dit à qui s’adresser et comment faire.') },
      problem: { title: t('journey:start.problem.title', 'J’ai un problème, mais je ne sais pas quelle aide existe'), body: t('journey:start.problem.body', 'Choisissez ce qui vous arrive (loyer, travail, famille…) : vous verrez les aides à vérifier, les démarches et les lieux.') },
      whom: { title: t('journey:start.whom.title', 'Je ne sais pas à qui m’adresser'), body: t('journey:start.whom.body', 'Trouvez un lieu près de chez vous, ou demandez à une personne : une France services, le CCAS ou la mairie peuvent vous orienter.') },
      several: { title: t('journey:start.several.title', 'J’ai plusieurs besoins en même temps'), body: t('journey:start.several.body', 'Regardez chaque situation, puis gardez vos démarches au même endroit dans Mon Parcours (avec un compte).') },
      assisted: { title: t('journey:start.assisted.title', 'J’ai besoin qu’on m’aide à faire mes démarches'), body: t('journey:start.assisted.body', 'Pas d’Internet, pas de smartphone, difficile à lire ou en français : des personnes peuvent faire avec vous, sur place.') },
    },
    routes: {
      search: t('journey:route.search', 'Chercher par nom'), aides: t('journey:route.aides', 'Toutes les aides'), demarches: t('journey:route.demarches', 'Toutes les démarches'),
      situation: t('journey:route.situation', 'Ma situation'), besoins: t('journey:route.besoins', 'Trouver par besoin'), droits: t('journey:route.droits', 'Explorer les droits par besoin'),
      structures: t('journey:route.structures', 'Annuaire des lieux'), france_services: t('journey:route.france_services', 'Les France services de l’annuaire'),
      orientation: t('journey:route.orientation', 'Répondre à quelques questions'), parcours: t('journey:route.parcours', 'Mon Parcours (avec un compte)'),
      assist_mode: t('journey:route.assist_mode', 'Mode accompagnant : se faire aider à côté de vous'), guide: t('journey:route.guide', 'Guide d’utilisation du site'),
    },
    lifeEvents: {
      arrival: t('journey:life.arrival', 'J’arrive à Strasbourg'), birth: t('journey:life.birth', 'Une naissance'), separation: t('journey:life.separation', 'Une séparation'),
      bereavement: t('journey:life.bereavement', 'Le décès d’un proche'), job_loss: t('journey:life.job_loss', 'Je perds mon emploi'), leaving_ase: t('journey:life.leaving_ase', 'Je sors de l’aide sociale à l’enfance'),
      retirement: t('journey:life.retirement', 'La retraite'), disability: t('journey:life.disability', 'Un handicap'), housing: t('journey:life.housing', 'Je cherche un logement'),
      territory_change: t('journey:life.territory_change', 'Je déménage ou je change de territoire'),
    },
  }), [t]);
}
