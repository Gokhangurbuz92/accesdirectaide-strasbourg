// @ts-nocheck
/**
 * R11 phase B — the wording of the case-work codes (api/_services/casework*.js) in the interface language. The server stores and sends codes only; every
 * sentence lives here (French = the default text of each key, the five other languages in src/i18n/locales/<lang>/casework.json).
 */
import { useMemo } from 'react';
import { useT } from '@/i18n';

export const labelOf = (map, code) => (code && map?.[code]) || code || '';

export function useCaseworkLabels() {
  const { t, i18n } = useT('casework');
  const lang = i18n.language;
  return useMemo(() => ({
    nextSteps: {
      INFORMATION_ONLY: t('casework:next.information_only', 'Information seulement'), ONE_OFF_INTERVENTION: t('casework:next.one_off', 'Intervention ponctuelle'),
      FOLLOW_UP_PROPOSED: t('casework:next.follow_up', 'Proposer un suivi'), ONGOING_ACCEPTED: t('casework:next.ongoing', 'Accompagnement durable (accord de la personne dans son espace)'),
      REFERRAL: t('casework:next.referral', 'Orientation indiquée (envoi à préparer dans Coordination)'), NO_FOLLOW_UP: t('casework:next.none', 'Pas de suite'),
      CITIZEN_DECLINES: t('casework:next.declines', 'La personne ne souhaite pas de suite'), PENDING_EVALUATION: t('casework:next.pending', 'Évaluation en attente'),
    },
    channels: {
      IN_PERSON: t('casework:channel.in_person', 'Sur place'), PHONE: t('casework:channel.phone', 'Téléphone'), VIDEO: t('casework:channel.video', 'Visio'), EMAIL: t('casework:channel.email', 'E-mail'),
      MESSAGE: t('casework:channel.message', 'Message'), HOME_VISIT: t('casework:channel.home_visit', 'Visite à domicile'), LETTER: t('casework:channel.letter', 'Courrier'), OTHER: t('casework:channel.other', 'Autre'),
    },
    attendance: {
      HELD: t('casework:attendance.held', 'Entretien tenu'), NO_SHOW: t('casework:attendance.no_show', 'Personne absente'),
      CANCELLED_BY_PERSON: t('casework:attendance.cancelled_person', 'Annulé par la personne'), CANCELLED_BY_STRUCTURE: t('casework:attendance.cancelled_structure', 'Annulé par la structure'),
    },
    purposes: {
      FIRST_MEETING: t('casework:purpose.first_meeting', 'Premier entretien'), RIGHTS_ACCESS: t('casework:purpose.rights', 'Accès aux droits'), ADMIN_HELP: t('casework:purpose.admin', 'Aide administrative'),
      HOUSING: t('casework:purpose.housing', 'Logement'), EMPLOYMENT: t('casework:purpose.employment', 'Emploi, formation'), BUDGET: t('casework:purpose.budget', 'Budget'),
      HEALTH_ACCESS: t('casework:purpose.health', 'Accès aux soins'), FAMILY: t('casework:purpose.family', 'Famille'), MOBILITY: t('casework:purpose.mobility', 'Mobilité'),
      DIGITAL: t('casework:purpose.digital', 'Numérique'), OTHER: t('casework:purpose.other', 'Autre'),
    },
    sharedItems: {
      MEETING_RECORDS: t('casework:shared.meetings', 'Les comptes rendus de vos entretiens, pour assurer la continuité de votre suivi'),
      PLAN_AND_GOALS: t('casework:shared.plan', 'Les objectifs que vous choisissez ensemble, pour suivre leur avancement'),
      TASKS: t('casework:shared.tasks', 'Les actions à faire et leurs échéances, pour ne rien oublier'),
      APPOINTMENTS: t('casework:shared.appointments', 'Vos rendez-vous avec la structure'),
      DOCUMENTS_YOU_CHOOSE: t('casework:shared.documents', 'Seulement les documents que vous choisissez de partager'),
    },
    kinds: { TRIAGE: t('casework:kind.triage', 'Demande à examiner'), ONE_OFF: t('casework:kind.one_off', 'Aide ponctuelle'), FOLLOW_UP: t('casework:kind.follow_up', 'Suivi'), ONGOING: t('casework:kind.ongoing', 'Accompagnement durable') },
    episodeStatus: { PROPOSED: t('casework:ep.proposed', 'Proposé, en attente de la personne'), ACTIVE: t('casework:ep.active', 'En cours'), PAUSED: t('casework:ep.paused', 'Suspendu'), CLOSED: t('casework:ep.closed', 'Terminé') },
    decisions: { NOT_ASKED: t('casework:decision.not_asked', 'Pas encore demandé'), ACCEPTED: t('casework:decision.accepted', 'Accepté par la personne'), DECLINED: t('casework:decision.declined', 'Non accepté'), UNKNOWN: t('casework:decision.unknown', 'Inconnu') },
    closureReasons: {
      GOALS_MET: t('casework:closure.goals_met', 'Objectifs atteints'), GOALS_PARTLY_MET: t('casework:closure.goals_partly_met', 'Objectifs en partie atteints'),
      INFORMATION_PROVIDED: t('casework:closure.information', 'Information donnée'), ONE_OFF_DONE: t('casework:closure.one_off', 'Aide ponctuelle réalisée'),
      REFERRED_ELSEWHERE: t('casework:closure.referred', 'Orientation vers une autre structure'), NO_FOLLOW_UP_NEEDED: t('casework:closure.no_follow_up', 'Pas de suite nécessaire'),
      CITIZEN_DECLINED: t('casework:closure.declined', 'Proposition non acceptée'), CITIZEN_WITHDREW: t('casework:closure.withdrew', 'Fin demandée par la personne'),
      NO_RESPONSE: t('casework:closure.no_response', 'Sans nouvelles de la personne'), MOVED_AWAY: t('casework:closure.moved', 'Déménagement'),
      SERVICE_NOT_SUITABLE: t('casework:closure.not_suitable', 'Service non adapté'), ORGANISATION_CLOSED: t('casework:closure.org_closed', 'Fermeture de la structure'), OTHER: t('casework:closure.other', 'Autre'),
    },
    goalStatuses: {
      PROPOSED: t('casework:goal.proposed', 'Proposé'), ACTIVE: t('casework:goal.active', 'En cours'), PAUSED: t('casework:goal.paused', 'En pause'), MET: t('casework:goal.met', 'Atteint'),
      PARTIALLY_MET: t('casework:goal.partly', 'En partie atteint'), NOT_MET: t('casework:goal.not_met', 'Non atteint'), ABANDONED: t('casework:goal.abandoned', 'Abandonné'), UNKNOWN: t('casework:goal.unknown', 'Inconnu'),
    },
    agreement: { NOT_ASKED: t('casework:agreement.not_asked', 'Avis non demandé'), AGREED: t('casework:agreement.agreed', 'D’accord'), DISAGREED: t('casework:agreement.disagreed', 'Pas d’accord'), UNKNOWN: t('casework:agreement.unknown', 'Inconnu') },
    achievement: { ACHIEVED: t('casework:achv.achieved', 'Atteint'), PARTLY_ACHIEVED: t('casework:achv.partly', 'En partie atteint'), NOT_ACHIEVED: t('casework:achv.not', 'Non atteint'), UNKNOWN: t('casework:achv.unknown', 'Je ne sais pas / inconnu'), PREFER_NOT_TO_SAY: t('casework:achv.prefer_not', 'Je préfère ne pas répondre') },
    applicationStatuses: {
      TO_PREPARE: t('casework:app.to_prepare', 'À préparer'), DOCUMENTS_MISSING: t('casework:app.docs_missing', 'Pièces manquantes'), SUBMITTED_BY_PERSON: t('casework:app.submitted_person', 'Déposée par la personne'),
      SUBMITTED_WITH_HELP: t('casework:app.submitted_help', 'Déposée avec notre aide'), RECEIPT_RECEIVED: t('casework:app.receipt', 'Accusé de réception reçu'), AWAITING_RESPONSE: t('casework:app.awaiting', 'En attente de réponse'),
      RENEWAL_DUE: t('casework:app.renewal', 'Renouvellement à prévoir'), APPEAL_IN_PROGRESS: t('casework:app.appeal', 'Recours en cours'), ABANDONED: t('casework:app.abandoned', 'Abandonnée'), UNKNOWN: t('casework:app.unknown', 'Inconnu'),
    },
    officialResponses: { GRANTED: t('casework:official.granted', 'Accordée (décision officielle)'), PARTLY_GRANTED: t('casework:official.partly', 'Accordée en partie'), REFUSED: t('casework:official.refused', 'Refusée (décision officielle)'), NO_DECISION_YET: t('casework:official.none', 'Pas encore de décision'), UNKNOWN: t('casework:official.unknown', 'Inconnu') },
    corrections: {
      WRONG_DATE: t('casework:corr.date', 'Date erronée'), WRONG_CHANNEL: t('casework:corr.channel', 'Canal erroné'), WRONG_PERSON_OR_CASE: t('casework:corr.person', 'Mauvais dossier'), DUPLICATE: t('casework:corr.duplicate', 'Doublon'),
      INACCURATE_SUMMARY: t('casework:corr.summary', 'Compte rendu inexact'), WRONG_STATUS: t('casework:corr.status', 'Statut erroné'), OTHER: t('casework:corr.other', 'Autre'),
    },
    taskTypes: {
      FOLLOW_UP: t('casework:task.follow_up', 'Suivi à faire'), CALL_BACK: t('casework:task.call_back', 'Rappeler'), DOCUMENT_REQUEST: t('casework:task.document', 'Demander un justificatif'),
      DEMARCHE_FOLLOW_UP: t('casework:task.demarche', 'Suivre une démarche'), REVIEW: t('casework:task.review', 'Faire le point'), APPOINTMENT_TO_SCHEDULE: t('casework:task.appointment', 'Planifier un rendez-vous'),
      PARTNER_FOLLOW_UP: t('casework:task.partner', 'Relancer un partenaire'), CITIZEN_ACTION: t('casework:task.citizen', 'Action de la personne'), CASE_HANDOVER: t('casework:task.handover', 'Reprendre un dossier (départ d’un membre)'),
      CASE_REVIEW_ESCALATION: t('casework:task.escalation', 'Revue demandée'), CHANGE_OF_PROFESSIONAL_REQUESTED: t('casework:task.change', 'Demande de changement de professionnel·le'), OTHER: t('casework:task.other', 'Autre'),
      DOCUMENT_REVIEW: t('casework:task.document_review', 'Relire un document'), DOCUMENT_CORRECTION_REQUEST: t('casework:task.document_correction', 'Question ou correction demandée sur un document'),   // R11 phase C
      // R12.1 D1-§11B-13 (LAB prototype): a change the PERSON chose to signal (never created by a professional)
      CITIZEN_CHANGE_ADDRESS: t('casework:task.chg_address', 'La personne signale : changement d’adresse'), CITIZEN_CHANGE_CONTACT_DETAILS: t('casework:task.chg_contact', 'La personne signale : nouvelles coordonnées'),
      CITIZEN_CHANGE_HOUSEHOLD: t('casework:task.chg_household', 'La personne signale : changement dans le foyer'), CITIZEN_CHANGE_INCOME: t('casework:task.chg_income', 'La personne signale : changement de ressources'),
      CITIZEN_CHANGE_WORK_SITUATION: t('casework:task.chg_work', 'La personne signale : changement de situation professionnelle'), CITIZEN_CHANGE_HOUSING_SITUATION: t('casework:task.chg_housing', 'La personne signale : changement de logement'),
      CITIZEN_CHANGE_AVAILABILITY: t('casework:task.chg_availability', 'La personne signale : changement de disponibilités'),
    },
    taskStatuses: { OPEN: t('casework:tstatus.open', 'À faire'), IN_PROGRESS: t('casework:tstatus.in_progress', 'En cours'), WAITING: t('casework:tstatus.waiting', 'En attente'), DONE: t('casework:tstatus.done', 'Fait'), CANCELLED: t('casework:tstatus.cancelled', 'Annulé') },
    assignees: { PROFESSIONAL: t('casework:assignee.pro', 'Professionnel·le'), TEAM: t('casework:assignee.team', 'Équipe'), CITIZEN: t('casework:assignee.citizen', 'La personne'), PARTNER: t('casework:assignee.partner', 'Partenaire (suivi seulement)') },
    priorities: { LOW: t('casework:priority.low', 'Basse'), NORMAL: t('casework:priority.normal', 'Normale'), HIGH: t('casework:priority.high', 'Haute') },
    views: {
      mine: t('casework:view.mine', 'Mes dossiers actifs'), to_assign: t('casework:view.to_assign', 'À attribuer'), team: t('casework:view.team', 'Équipe'), waiting: t('casework:view.waiting', 'En attente'),
      follow_up: t('casework:view.follow_up', 'À relancer'), in_progress: t('casework:view.in_progress', 'En cours'), suspended: t('casework:view.suspended', 'Suspendus'), closed: t('casework:view.closed', 'Clôturés'),
    },
    taskViews: {
      mine: t('casework:tview.mine', 'Mes tâches'), overdue: t('casework:tview.overdue', 'En retard'), due_soon: t('casework:tview.due_soon', 'Cette semaine'), waiting: t('casework:tview.waiting', 'En attente'),
      team: t('casework:tview.team', 'Équipe'), citizen: t('casework:tview.citizen', 'Actions des personnes'), partner: t('casework:tview.partner', 'Partenaires'), manager: t('casework:tview.manager', 'Responsable'), done: t('casework:tview.done', 'Terminées'),
    },
    quality: {
      NO_NEXT_DATE: t('casework:quality.no_next_date', 'Aucune prochaine date n’est prévue pour cet accompagnement.'), GOAL_WITHOUT_DUE_DATE: t('casework:quality.goal_due', 'Un objectif en cours n’a pas d’échéance.'),
      PROPOSAL_UNANSWERED: t('casework:quality.proposal', 'Une proposition attend la réponse de la personne depuis plus de 14 jours.'), MEETING_WITHOUT_SUMMARY: t('casework:quality.summary', 'Un entretien tenu n’a pas de compte rendu.'),
      TASK_OVERDUE: t('casework:quality.task_overdue', 'Une tâche est en retard.'), OPEN_TASKS_ON_CLOSED_CASE: t('casework:quality.closed_tasks', 'Des tâches restent ouvertes alors que l’accompagnement est terminé.'),
      NO_ONE_IN_CHARGE: t('casework:quality.no_one', 'Personne n’est en charge de ce dossier.'),
    },
    stalledWhat: { PROPOSAL: t('casework:stalled.proposal', 'Proposition'), ACCOMPANIMENT: t('casework:stalled.accompaniment', 'Accompagnement'), TASK: t('casework:stalled.task', 'Tâche'),
      REFERRAL: t('casework:stalled.referral', 'Orientation'), SOCIAL_REFERRAL: t('casework:stalled.social_referral', 'Orientation sociale') },
    stalledWhy: { NO_ANSWER_FROM_PERSON: t('casework:stalled.no_answer', 'pas de réponse de la personne'), NO_CONTACT_NO_NEXT_STEP: t('casework:stalled.no_contact', 'ni contact récent ni prochaine étape datée'),
      TASK_OVERDUE: t('casework:stalled.overdue', 'échéance dépassée'), WAITING_TOO_LONG: t('casework:stalled.waiting', 'en attente depuis longtemps'),
      NO_ANSWER_IN_WINDOW: t('casework:stalled.no_answer_window', 'pas de réponse dans le délai annoncé par la structure destinataire (ce n’est pas un délai légal)'),
      ACCEPTED_NO_STEP: t('casework:stalled.accepted_no_step', 'acceptée, sans étape enregistrée depuis 14 jours'), ENDED_WITHOUT_FOLLOW_UP: t('casework:stalled.ended_no_follow_up', 'terminée sans suite : voir avec la personne quelle suite lui proposer') },
    stalledNext: { PERSON: t('casework:stalled.next_person', 'la personne'), PROFESSIONAL: t('casework:stalled.next_pro', 'le ou la professionnel·le en charge'), UNASSIGNED: t('casework:stalled.next_none', 'personne (à attribuer)'),
      CITIZEN: t('casework:stalled.next_person', 'la personne'), PARTNER: t('casework:stalled.next_partner', 'un partenaire'), TEAM: t('casework:stalled.next_team', 'l’équipe'),
      OUR_ORGANISATION: t('casework:stalled.next_ours', 'notre structure'), OTHER_ORGANISATION: t('casework:stalled.next_other', 'l’autre structure') },
  }), [t, lang]);   // eslint-disable-line react-hooks/exhaustive-deps -- recomputed when the language changes
}
