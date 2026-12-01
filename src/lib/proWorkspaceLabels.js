// @ts-check
/**
 * R11-P — the interface labels of the adaptive workspace, in the reader's language. French is the source (in the call, or in the code-versioned
 * library for data labels); the five other languages are in src/i18n/locales/<lang>/proworkspace.json. scripts/i18n-check.mjs reads the literal calls
 * below and the data keys of data/reference/pro-occupations.v1.json and pro-org-templates.v1.json (function.*, resp.*, family.*, hybrid.*,
 * template.*, unit.*, service.*).
 */

/** @typedef {(key: string, fallback: string, opts?: any) => string} T */

/** @type {Record<string, (t: T) => string>} */
const NAV = {
  dashboard: (t) => t('proworkspace:nav.dashboard', 'Tableau de bord'),
  guide: (t) => t('proworkspace:nav.guide', 'Guide ADA Pro'),
  workspace: (t) => t('proworkspace:nav.workspace', 'Mon espace de travail'),
  cases: (t) => t('proworkspace:nav.cases', 'Dossiers suivis'),
  selections: (t) => t('proworkspace:nav.selections', 'Sélections d’orientation'),
  referrals: (t) => t('proworkspace:nav.referrals', 'Orientations'),
  social_referrals: (t) => t('proworkspace:nav.social_referrals', 'Orientations sociales'),
  agenda: (t) => t('proworkspace:nav.agenda', 'Agenda RDV'),
  rdv_new: (t) => t('proworkspace:nav.rdv_new', 'Nouveau RDV'),
  rdv_services: (t) => t('proworkspace:nav.rdv_services', 'Services RDV'),
  availability: (t) => t('proworkspace:nav.availability', 'Disponibilités'),
  absences: (t) => t('proworkspace:nav.absences', 'Absences'),
  messages: (t) => t('proworkspace:nav.messages', 'Messages'),
  assist: (t) => t('proworkspace:nav.assist', 'Accompagner une personne'),
  structure: (t) => t('proworkspace:nav.structure', 'Ma structure'),
  team: (t) => t('proworkspace:nav.team', 'Mon équipe'),
  organisation: (t) => t('proworkspace:nav.organisation', 'Organisation interne'),
  employment: (t) => t('proworkspace:nav.employment', 'Offres d’emploi'),
  reports: (t) => t('proworkspace:nav.reports', 'Impact'),
  audit: (t) => t('proworkspace:nav.audit', 'Journal d’audit'),
  regional: (t) => t('proworkspace:nav.regional', 'Observatoire territorial'),
  settings: (t) => t('proworkspace:nav.settings', 'Paramètres'),
};

/** @type {Record<string, (t: T) => string>} */
const WIDGET = {
  today_appointments: (t) => t('proworkspace:widget.today_appointments', 'Mes rendez-vous du jour'),
  new_requests: (t) => t('proworkspace:widget.new_requests', 'Nouvelles demandes'),
  active_cases: (t) => t('proworkspace:widget.active_cases', 'Dossiers actifs'),
  pending_actions: (t) => t('proworkspace:widget.pending_actions', 'Actions à faire'),
  deadlines: (t) => t('proworkspace:widget.deadlines', 'Échéances'),
  missing_documents: (t) => t('proworkspace:widget.missing_documents', 'Justificatifs manquants'),
  referral_updates: (t) => t('proworkspace:widget.referral_updates', 'Suivi des orientations'),
  messages: (t) => t('proworkspace:widget.messages', 'Messages'),
  team_responsibilities: (t) => t('proworkspace:widget.team_responsibilities', 'Responsabilités de l’équipe'),
  allocation_exceptions: (t) => t('proworkspace:widget.allocation_exceptions', 'Demandes à attribuer'),
  capacity_fairness: (t) => t('proworkspace:widget.capacity_fairness', 'Charge par rapport à la capacité'),
  waitlist: (t) => t('proworkspace:widget.waitlist', 'Liste d’attente'),
  replacements: (t) => t('proworkspace:widget.replacements', 'Absences et remplacements'),
  setup_readiness: (t) => t('proworkspace:widget.setup_readiness', 'Configuration à compléter'),
  resource_centre: (t) => t('proworkspace:widget.resource_centre', 'Ressources'),
  alerts: (t) => t('proworkspace:widget.alerts', 'Alertes'),
};

/** @type {Record<string, (t: T) => string>} */
const SHORTCUT = {
  new_interview: (t) => t('proworkspace:shortcut.new_interview', 'Nouvel entretien'),
  new_case: (t) => t('proworkspace:shortcut.new_case', 'Nouveau dossier'),
  add_action: (t) => t('proworkspace:shortcut.add_action', 'Ajouter une action'),
  request_document: (t) => t('proworkspace:shortcut.request_document', 'Demander un justificatif'),
  write_report: (t) => t('proworkspace:shortcut.write_report', 'Rédiger un rapport'),
  prepare_meeting: (t) => t('proworkspace:shortcut.prepare_meeting', 'Préparer une réunion'),
  add_deadline: (t) => t('proworkspace:shortcut.add_deadline', 'Ajouter une échéance'),
  refer_person: (t) => t('proworkspace:shortcut.refer_person', 'Orienter une personne'),
  schedule_appointment: (t) => t('proworkspace:shortcut.schedule_appointment', 'Planifier un rendez-vous'),
  assist_person: (t) => t('proworkspace:shortcut.assist_person', 'Accompagner une personne en ligne'),
  manage_absences: (t) => t('proworkspace:shortcut.manage_absences', 'Gérer les absences'),
  check_readiness: (t) => t('proworkspace:shortcut.check_readiness', 'Vérifier la configuration'),
};

/** @type {Record<string, (t: T) => string>} */
const TOOL = {
  orientation_selections: (t) => t('proworkspace:tool.orientation_selections', 'Sélections d’orientation'),
  directory: (t) => t('proworkspace:tool.directory', 'Annuaire des structures'),
  rights_tools: (t) => t('proworkspace:tool.rights_tools', 'Aides et droits'),
  document_templates: (t) => t('proworkspace:tool.document_templates', 'Modèles de documents'),
  secure_messaging: (t) => t('proworkspace:tool.secure_messaging', 'Messagerie'),
  video: (t) => t('proworkspace:tool.video', 'Rendez-vous en visio'),
  assisted_mode: (t) => t('proworkspace:tool.assisted_mode', 'Mode accompagnant'),
  waitlist: (t) => t('proworkspace:tool.waitlist', 'Liste d’attente'),
  shared_resources: (t) => t('proworkspace:tool.shared_resources', 'Salles et ressources partagées'),
  observatory: (t) => t('proworkspace:tool.observatory', 'Observatoire territorial'),
  allocation_why: (t) => t('proworkspace:tool.allocation_why', 'Explication des attributions'),
};

/** @type {Record<string, (t: T) => string>} */
const TEMPLATE = {
  interview_note: (t) => t('proworkspace:doc.interview_note', 'Compte rendu d’entretien'),
  social_report: (t) => t('proworkspace:doc.social_report', 'Rapport social'),
  personalised_project: (t) => t('proworkspace:doc.personalised_project', 'Projet personnalisé'),
  document_request: (t) => t('proworkspace:doc.document_request', 'Demande de justificatif'),
  referral_letter: (t) => t('proworkspace:doc.referral_letter', 'Courrier d’orientation'),
  meeting_summary: (t) => t('proworkspace:doc.meeting_summary', 'Synthèse de réunion'),
  insertion_review: (t) => t('proworkspace:doc.insertion_review', 'Bilan d’insertion'),
  budget_situation: (t) => t('proworkspace:doc.budget_situation', 'Point budgétaire'),
  follow_up_plan: (t) => t('proworkspace:doc.follow_up_plan', 'Plan de suivi'),
  family_information: (t) => t('proworkspace:doc.family_information', 'Information aux familles'),
};

const KINDS = { navigation: NAV, widgets: WIDGET, shortcuts: SHORTCUT, tools: TOOL, templates: TEMPLATE };

/** the label of a catalogue item @param {T} t @param {keyof typeof KINDS} kind @param {string} id */
export function itemLabel(t, kind, id) {
  const f = KINDS[kind]?.[id];
  return f ? f(t) : id;
}

/** data labels from the libraries (key built from the code; French from the library) @param {T} t @param {string} code @param {string | null | undefined} fr */
export const functionLabel = (t, code, fr) => t(`proworkspace:${code.startsWith('resp.') ? code : `function.${code}`}`, fr || code);
/** @param {T} t @param {string} code @param {string | null | undefined} fr */
export const familyLabel = (t, code, fr) => t(`proworkspace:family.${code}`, fr || code);
/** @param {T} t @param {string} key @param {string | null | undefined} fr */
export const templateLabel = (t, key, fr) => t(`proworkspace:template.${key}`, fr || key);
/** @param {T} t @param {string} key @param {string | null | undefined} fr */
export const templateDescription = (t, key, fr) => t(`proworkspace:template.${key}.description`, fr || '');
/** @param {T} t @param {string} key @param {string | null | undefined} fr */
export const hybridLabel = (t, key, fr) => t(`proworkspace:hybrid.${key}`, fr || key);
/** @param {T} t @param {string} label @param {string | null | undefined} fr */
export const unitLabel = (t, label, fr) => t(`proworkspace:unit.${label}`, fr || label);
/** @param {T} t @param {string} label @param {string | null | undefined} fr */
export const serviceLabel = (t, label, fr) => t(`proworkspace:service.${label}`, fr || label);

/** @param {T} t @param {string} kind */
export function unitKindLabel(t, kind) {
  switch (kind) {
    case 'ESTABLISHMENT': return t('proworkspace:unit_kind.establishment', 'Établissement');
    case 'SITE': return t('proworkspace:unit_kind.site', 'Site');
    case 'SERVICE': return t('proworkspace:unit_kind.service', 'Service');
    case 'TEAM': return t('proworkspace:unit_kind.team', 'Équipe');
    default: return kind;
  }
}

/** @param {T} t @param {string} role */
export function unitRoleLabel(t, role) {
  switch (role) {
    case 'MEMBER': return t('proworkspace:unit_role.member', 'Membre');
    case 'COORDINATOR': return t('proworkspace:unit_role.coordinator', 'Coordinateur(trice)');
    case 'MANAGER': return t('proworkspace:unit_role.manager', 'Responsable');
    default: return role;
  }
}

/** @param {T} t @param {string} kind */
export function assignmentKindLabel(t, kind) {
  switch (kind) {
    case 'PERMANENT': return t('proworkspace:assignment.permanent', 'Permanente');
    case 'TEMPORARY': return t('proworkspace:assignment.temporary', 'Temporaire');
    case 'REPLACEMENT': return t('proworkspace:assignment.replacement', 'Remplacement');
    default: return kind;
  }
}

/** @param {T} t @param {string} code */
export function exceptionLabel(t, code) {
  switch (code) {
    case 'MULTIDISCIPLINARY_ROLE': return t('proworkspace:exception.multidisciplinary', 'Rôle pluridisciplinaire');
    case 'REPLACEMENT_COVER': return t('proworkspace:exception.replacement', 'Remplacement d’un(e) collègue');
    case 'SMALL_STRUCTURE': return t('proworkspace:exception.small_structure', 'Petite structure : une personne cumule plusieurs fonctions');
    case 'TRAINING_OR_TRANSITION': return t('proworkspace:exception.transition', 'Formation ou période de transition');
    case 'OTHER_DOCUMENTED': return t('proworkspace:exception.other', 'Autre raison, notée par la structure');
    default: return code;
  }
}

/** @param {T} t @param {string} code */
export function checkLabel(t, code) {
  switch (code) {
    case 'TEMPLATE_NOT_CHOSEN': return t('proworkspace:check.template_not_chosen', 'Aucun modèle d’organisation n’a été choisi.');
    case 'MEMBERS_WITHOUT_FUNCTIONS': return t('proworkspace:check.members_without_functions', 'Membres sans fonction confirmée');
    case 'FUNCTIONS_NOT_CONFIRMED': return t('proworkspace:check.functions_not_confirmed', 'Membres avec des fonctions à confirmer (l’attribution des rendez-vous ne les utilise pas encore)');
    case 'MEMBERS_WITHOUT_UNIT': return t('proworkspace:check.members_without_unit', 'Membres rattachés à aucune unité');
    case 'MEMBERS_WITHOUT_MFA': return t('proworkspace:check.members_without_mfa', 'Membres sans double authentification (ils ne reçoivent pas de rendez-vous)');
    case 'SERVICE_DRAFTS_INACTIVE': return t('proworkspace:check.service_drafts', 'Services proposés par le modèle, encore inactifs');
    case 'SERVICES_WITHOUT_FUNCTION_MAPPING': return t('proworkspace:check.services_without_mapping', 'Services actifs sans fonction associée');
    case 'SERVICES_WITHOUT_TAXONOMY': return t('proworkspace:check.services_without_taxonomy', 'Services actifs sans thème du catalogue');
    case 'MEMBERS_WITH_UNCONFIRMED_EMPTY_SCOPE': return t('proworkspace:check.unconfirmed_scope', 'Membres dont la liste de services est vide sans confirmation');
    case 'TEAM_ALLOCATION_OFF': return t('proworkspace:check.team_allocation_off', 'L’attribution automatique à l’équipe n’est pas activée : les demandes vont à la structure.');
    case 'SERVICES_WITHOUT_ELIGIBLE_MEMBERS': return t('proworkspace:check.services_without_eligible', 'Services actifs sans aucun membre éligible');
    default: return code;
  }
}

/** @param {T} t @param {string} state */
export function functionStateLabel(t, state) {
  switch (state) {
    case 'ACTIVE': return t('proworkspace:fstate.active', 'confirmée');
    case 'NOT_CONFIRMED': return t('proworkspace:fstate.not_confirmed', 'à confirmer par la structure');
    case 'AUTHORITY_NOT_VERIFIED': return t('proworkspace:fstate.authority', 'en attente d’une autorité vérifiée');
    case 'UNKNOWN_CODE': return t('proworkspace:fstate.unknown', 'inconnue de la bibliothèque');
    case 'RESPONSIBILITY': return t('proworkspace:fstate.responsibility', 'responsabilité');
    default: return state;
  }
}
