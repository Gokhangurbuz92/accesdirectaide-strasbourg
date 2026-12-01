/**
 * R11 phase D — the interface texts (French literals = the catalogue sentences, kept identical by tests/unit/r11d-request-catalogue.test.js) of the request-action catalogue (src/lib/rdvRequestCatalogue.js: the codes and the French source). One literal
 * t('ns:key', 'French') per code, so scripts/i18n-check.mjs checks the five other languages. booking:* = what the PERSON reads; pro:* = team labels.
 */

/** @typedef {(...args: any[]) => any} T i18next's t, or a plain (key, fallback) function */

/** the standard sentence the person reads for a refusal explanation code @param {T} t @param {unknown} code */
export function explanationText(t, code) {
  switch (code) {
    case 'NOT_SUITABLE_DIRECTORY': return t('booking:request.explanation.NOT_SUITABLE_DIRECTORY', 'La structure indique que cette demande ne relève pas de ses services. Vous pouvez chercher une autre structure dans l’annuaire.');
    case 'NOT_SUITABLE_ORIENTATION': return t('booking:request.explanation.NOT_SUITABLE_ORIENTATION', 'Cette demande ne relève pas des services de la structure. Une autre structure peut mieux vous aider : demandez une orientation à un service social.');
    case 'NO_CAPACITY_OTHER_SLOT': return t('booking:request.explanation.NO_CAPACITY_OTHER_SLOT', 'La structure ne peut pas recevoir cette demande à ce créneau. Vous pouvez demander un autre créneau.');
    case 'NO_CAPACITY_LATER': return t('booking:request.explanation.NO_CAPACITY_LATER', 'La structure n’a plus de place pour ce service en ce moment. Vous pouvez refaire une demande plus tard ou vous inscrire sur la liste d’attente si elle est proposée.');
    case 'OUT_OF_TERRITORY_LOCAL': return t('booking:request.explanation.OUT_OF_TERRITORY_LOCAL', 'La structure n’intervient pas pour votre lieu de résidence. Vous pouvez chercher une structure proche de chez vous dans l’annuaire.');
    case 'ALREADY_SUPPORTED_CONTACT': return t('booking:request.explanation.ALREADY_SUPPORTED_CONTACT', 'La structure indique qu’un accompagnement est déjà en cours pour cette démarche. Vous pouvez contacter la personne qui vous suit déjà.');
    case 'DUPLICATE_KEEP_OTHER': return t('booking:request.explanation.DUPLICATE_KEEP_OTHER', 'Vous avez déjà une autre demande en cours pour ce service. Cette demande-ci est close ; l’autre reste valable.');
    case 'SERVICE_UNAVAILABLE_LATER': return t('booking:request.explanation.SERVICE_UNAVAILABLE_LATER', 'Ce service est momentanément indisponible. Vous pouvez refaire une demande plus tard ou contacter la structure.');
    default: return t('booking:request.explanation.OTHER_CONTACT', 'La structure ne peut pas donner suite à cette demande. Vous pouvez la contacter pour en savoir plus.');
  }
}

/** the short label of a structured refusal reason @param {T} t @param {unknown} code */
export function reasonLabel(t, code) {
  switch (code) {
    case 'NOT_SUITABLE': return t('booking:request.reason.NOT_SUITABLE', 'La demande ne relève pas de nos services');
    case 'NO_CAPACITY': return t('booking:request.reason.NO_CAPACITY', 'Pas de place disponible');
    case 'OUT_OF_TERRITORY': return t('booking:request.reason.OUT_OF_TERRITORY', 'Hors de notre territoire');
    case 'ALREADY_SUPPORTED': return t('booking:request.reason.ALREADY_SUPPORTED', 'Accompagnement déjà en cours');
    case 'DUPLICATE_REQUEST': return t('booking:request.reason.DUPLICATE_REQUEST', 'Demande en double');
    case 'SERVICE_UNAVAILABLE': return t('booking:request.reason.SERVICE_UNAVAILABLE', 'Service momentanément indisponible');
    default: return t('booking:request.reason.OTHER', 'Autre raison (texte complémentaire obligatoire)');
  }
}

/** the standard question of a clarification @param {T} t @param {unknown} code */
export function questionText(t, code) {
  switch (code) {
    case 'DOCUMENTS_NEEDED': return t('booking:request.question.DOCUMENTS_NEEDED', 'La structure a besoin de documents pour préparer ce rendez-vous. Apportez-les ou contactez la structure pour savoir lesquels.');
    case 'MORE_DETAILS': return t('booking:request.question.MORE_DETAILS', 'La structure a besoin de quelques précisions pour bien préparer ce rendez-vous. Contactez-la ou répondez depuis vos messages.');
    case 'CONFIRM_MODALITY': return t('booking:request.question.CONFIRM_MODALITY', 'La structure vous demande de confirmer la façon dont vous souhaitez être reçu(e) (sur place ou à distance).');
    case 'CONFIRM_LANGUAGE': return t('booking:request.question.CONFIRM_LANGUAGE', 'La structure vous demande si vous avez besoin d’un interprète ou d’une autre langue pour ce rendez-vous.');
    default: return t('booking:request.question.OTHER', 'La structure a une question sur votre demande. Le détail est indiqué ci-dessous.');
  }
}

/** what happens next for the person, per state (null = nothing to add) @param {T} t @param {unknown} state */
export function nextStepText(t, state) {
  switch (state) {
    case 'REQUESTED': return t('booking:request.next.REQUESTED', 'Votre demande attend la réponse de la structure.');
    case 'CLARIFICATION_REQUESTED': return t('booking:request.next.CLARIFICATION_REQUESTED', 'La structure a une question : lisez-la ci-dessous. Le créneau reste réservé pour vous.');
    case 'ALTERNATIVE_PROPOSED': return t('booking:request.next.ALTERNATIVE_PROPOSED', 'La structure vous propose un autre horaire. Il est réservé pour vous : acceptez-le ou refusez-le.');
    case 'REASSIGNMENT_PROPOSED': return t('booking:request.next.REASSIGNMENT_PROPOSED', 'La structure propose de vous recevoir dans un autre service ou une autre modalité. Acceptez ou refusez la proposition.');
    case 'TRANSFER_PROPOSED': return t('booking:request.next.TRANSFER_PROPOSED', 'La structure propose de vous orienter vers une autre structure. Rien n’est transmis sans votre accord : ce n’est pas un rendez-vous.');
    case 'OFFERED': return t('booking:request.next.OFFERED', 'Un créneau s’est libéré et vous est réservé pour un temps limité : acceptez-le ou refusez-le.');
    default: return null;
  }
}

/** the badge of a pending v2 state (person and team) @param {T} t @param {unknown} state */
export function stateLabel(t, state) {
  switch (state) {
    case 'CLARIFICATION_REQUESTED': return t('booking:request.state.CLARIFICATION_REQUESTED', 'Question de la structure');
    case 'ALTERNATIVE_PROPOSED': return t('booking:request.state.ALTERNATIVE_PROPOSED', 'Autre horaire proposé');
    case 'REASSIGNMENT_PROPOSED': return t('booking:request.state.REASSIGNMENT_PROPOSED', 'Autre service proposé');
    case 'TRANSFER_PROPOSED': return t('booking:request.state.TRANSFER_PROPOSED', 'Orientation proposée (pas un rendez-vous)');
    case 'OFFERED': return t('booking:request.state.OFFERED', 'Créneau proposé (liste d’attente)');
    default: return null;
  }
}

/** the team's label of an action kind @param {T} t @param {unknown} kind */
export function actionLabel(t, kind) {
  switch (kind) {
    case 'ACCEPT': return t('pro:request_actions.kind.ACCEPT', 'Accepter');
    case 'REASSIGN_INTERNAL': return t('pro:request_actions.kind.REASSIGN_INTERNAL', 'Réattribuer dans l’équipe');
    case 'PROPOSE_TRANSFER': return t('pro:request_actions.kind.PROPOSE_TRANSFER', 'Proposer une orientation vers une autre structure');
    case 'REQUEST_CLARIFICATION': return t('pro:request_actions.kind.REQUEST_CLARIFICATION', 'Poser une question à la personne');
    case 'PROPOSE_SLOT': return t('pro:request_actions.kind.PROPOSE_SLOT', 'Proposer un autre horaire');
    default: return t('pro:request_actions.kind.REFUSE', 'Refuser (motif obligatoire)');
  }
}

/** the team's label of an allocation reason code (« why this professional ») @param {T} t @param {unknown} code */
export function allocationCodeLabel(t, code) {
  switch (code) {
    case 'ELIGIBLE': return t('pro:allocation.code.ELIGIBLE', 'Peut recevoir ce service');
    case 'NOT_BOOKABLE': return t('pro:allocation.code.NOT_BOOKABLE', 'Ne prend pas de rendez-vous');
    case 'SERVICE_NOT_AUTHORISED': return t('pro:allocation.code.SERVICE_NOT_AUTHORISED', 'Service non attribué à ce membre');
    case 'SERVICE_SCOPE_UNCONFIRMED': return t('pro:allocation.code.SERVICE_SCOPE_UNCONFIRMED', 'Services du membre non confirmés');
    case 'FUNCTION_NOT_CONFIRMED': return t('pro:allocation.code.FUNCTION_NOT_CONFIRMED', 'Fonction requise non confirmée');
    case 'MODE_NOT_OFFERED': return t('pro:allocation.code.MODE_NOT_OFFERED', 'Modalité non assurée');
    case 'OUTSIDE_REPLACEMENT_WINDOW': return t('pro:allocation.code.OUTSIDE_REPLACEMENT_WINDOW', 'Hors de la période de remplacement');
    case 'REPLACEMENT_COVER': return t('pro:allocation.code.REPLACEMENT_COVER', 'Remplace un collègue');
    case 'BUSY': return t('pro:allocation.code.BUSY', 'Déjà occupé à cet horaire');
    case 'ABSENT': return t('pro:allocation.code.ABSENT', 'Absent ou structure fermée');
    case 'OUTSIDE_HOURS': return t('pro:allocation.code.OUTSIDE_HOURS', 'Hors de ses horaires');
    case 'CALENDAR_UNAVAILABLE': return t('pro:allocation.code.CALENDAR_UNAVAILABLE', 'Agenda connecté indisponible ou occupé');
    case 'CAPACITY_DAY_FULL': return t('pro:allocation.code.CAPACITY_DAY_FULL', 'Capacité du jour atteinte');
    case 'CAPACITY_WEEK_FULL': return t('pro:allocation.code.CAPACITY_WEEK_FULL', 'Capacité de la semaine atteinte');
    case 'CAPACITY_MINUTES_FULL': return t('pro:allocation.code.CAPACITY_MINUTES_FULL', 'Temps déclaré de la semaine atteint');
    case 'NOT_CHOSEN_BY_PERSON': return t('pro:allocation.code.NOT_CHOSEN_BY_PERSON', 'Non choisi par la personne');
    case 'CHOSEN_BY_PERSON': return t('pro:allocation.code.CHOSEN_BY_PERSON', 'Choisi par la personne');
    case 'PREVIOUS_REQUESTED': return t('pro:allocation.code.PREVIOUS_REQUESTED', 'La personne a demandé la même personne');
    case 'CONTINUITY_PREVIOUS': return t('pro:allocation.code.CONTINUITY_PREVIOUS', 'Continuité : déjà rencontré pour ce service');
    case 'CONTINUITY_REPLACEMENT': return t('pro:allocation.code.CONTINUITY_REPLACEMENT', 'Continuité : remplace la personne habituelle');
    case 'LOWEST_LOAD_RATIO': return t('pro:allocation.code.LOWEST_LOAD_RATIO', 'Charge la plus faible au regard de sa capacité');
    case 'TIE_LEAST_RECENT': return t('pro:allocation.code.TIE_LEAST_RECENT', 'À égalité : attribution la moins récente');
    case 'TIE_ROTATION': return t('pro:allocation.code.TIE_ROTATION', 'À égalité : rotation équitable');
    case 'ONLY_CANDIDATE': return t('pro:allocation.code.ONLY_CANDIDATE', 'Seule personne disponible');
    case 'MANUAL_ASSIGNMENT': return t('pro:allocation.code.MANUAL_ASSIGNMENT', 'Attribution manuelle');
    default: return String(code || '');
  }
}

/** the team's label of an allocation mode @param {T} t @param {unknown} mode */
export function allocationModeLabel(t, mode) {
  switch (mode) {
    case 'AUTO': return t('pro:allocation.mode.AUTO', 'Automatique');
    case 'CHOSEN': return t('pro:allocation.mode.CHOSEN', 'Choisi par la personne');
    case 'PREVIOUS': return t('pro:allocation.mode.PREVIOUS', 'Même personne que précédemment');
    case 'MANUAL': return t('pro:allocation.mode.MANUAL', 'Manuelle');
    case 'REASSIGNED': return t('pro:allocation.mode.REASSIGNED', 'Réattribuée');
    default: return t('pro:allocation.mode.EXCEPTION', 'À traiter par la coordination');
  }
}
