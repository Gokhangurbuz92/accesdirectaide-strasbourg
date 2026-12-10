/**
 * R45 (ENG-LR-5) — draft legal documents: citizen terms, professional terms, structure conditions, privacy notice (GDPR art. 13 and 14), and the
 * A-I / A-II variant of the legal notice (ENG-LR-4). French is the authoritative text (keys of the « legaldraft » namespace; the five other languages
 * are translations, labelled as such). The French masters with the owner approval box are in STRASBOURG_FULL_PRODUCT_PLAN/CONTROL/r45/.
 *
 * STATUS: every document is DRAFT_PENDING_OWNER_APPROVAL. Nothing here is a final legal claim, a decision of the controller or a legal opinion.
 *  - Production build (VERCEL_ENV=production): a draft is neither linked nor shown, unless VITE_LEGAL_DOCS_APPROVED_VERSION names it
 *    (« id@version », or the bare version, comma-separated) — then it is in force.
 *  - Any other build with VITE_LEGAL_DRAFT_PREVIEW=1 (LAB): the drafts render with a visible « Projet — non approuvé » banner.
 *  - Otherwise: hidden (fail-closed). The existing in-force pages (/cgu, /politique-confidentialite, /mentions-legales) are not affected.
 * Proposed legal bases (section 3 bis: functions not open yet) come from CONTROL/r44/R44_DECISIONS_RGPD_D1_D6_FR_v2.md (annexes A and B), NOT approved (D2).
 * The retention periods of section 4 are the APPROVED policy of api/_services/retention-policy.js (controller, 09/11/2026): no « proposé » badge since v4.
 * A notice-only change still moves the ONE shared version (v4, v5, v6): every document carries LEGAL_DRAFTS_VERSION, and Production keeps hiding all of them
 * until VITE_LEGAL_DOCS_APPROVED_VERSION names « id@version ».
 */

export const LEGAL_DRAFT_STATUS = Object.freeze({
  DRAFT_PENDING_OWNER_APPROVAL: 'DRAFT_PENDING_OWNER_APPROVAL',
});

/**
 * the version shared by the R45 drafts; a change of any French text below needs a new version (the owner approves a version, not a file).
 * Since v7 (18/11/2026) TWO versions coexist, each approvable by name: v6 (texts below, unchanged byte for byte) and v7 = v6 + one sentence of the
 * privacy notice § 4 (LEGAL_DRAFTS_V7_SENTENCE). The build shows the NEWEST version that VITE_LEGAL_DOCS_APPROVED_VERSION names (draftFor), the
 * newest draft in LAB preview. LEGAL_DRAFTS_VERSION = v7, the version shared by the citizen terms, the notice and the A-I / A-II variant. Since v8
 * (19/11/2026) a version may cover only some documents: v8 exists for the two professional documents only (see LEGAL_DRAFTS_V8 below).
 */
export const LEGAL_DRAFTS_V6 = 'v6-2026-11-17';   // Owner conditions N2 / C3 / C4 / C6 on v5 (17/11/2026, CONTROL/v2/V6_METIN_FARKI_FR.md): § 4 the Mailjet deletion sentence describes the real outcomes (asked before our erasure, retried 3 days at most inside the one-month deadline, then erased anyway and flagged for a person; 6c and the old address of a change: one attempt), Vercel logs by criterion (1 day on Pro, 30 days with Observability Plus — the option's state is NOT verified); § 3 P16, § 5, § 6 provider roles made consistent (processor for your data; Vercel, Sinch and Upstash also controllers for some technical data, « notamment »); § 7 framework list re-read 17/11/2026. NOT approved: Production keeps hiding the drafts until VITE_LEGAL_DOCS_APPROVED_VERSION names v6; v5 was never in force. v5-2026-11-15 = provider verification (15/11/2026, CONTROL/v2/V4_SAGLAYICI_DOGRULAMA_2026-11-15.md): § 4 Mailjet retention by objective criterion (90 days free plan / 13 months paid plan), recipient address kept as a contact and deleted at Mailjet when the account is erased, Vercel logs 1 day, Neon history tied to the free plan; § 6 Vercel and Sinch also act as controllers for some technical data; § 7 clauses incorporated, official Data Privacy Framework list (see the comment above the notice). v4-2026-11-15 = final review (15/11/2026): approved retention periods without the « proposé » badge, § 7 transfers rewritten from primary sources, § 11 basis and period no longer « proposées », § 4 consent / support lines, § 6 Vercel network, § 8 post-mortem directives (see the comment above the notice). v3-2026-11-14 = V2 legal review (14/11/2026): booking, assistant, contact form and rendez-vous recipients marked « pas encore ouvert »; Mon Espace self-service rights. v2-2026-11-09 = V2 final candidate (09/11/2026): + security review D3/D6 (erasure on request, hashed counters, unactivated accounts 7 days). Release B (D2 V2, 08/11/2026): notice split V2 / later waves, A7 preference, no phone, Mailjet

/**
 * @typedef {{ id: string, title: string, paras?: string[], items?: string[], proposed?: boolean, itemKeys?: Record<number, string>, paraKeys?: Record<number, string>, titleKey?: string }} DraftSection
 * @typedef {{ id: string, key: string, path: string | null, version: string, status: string, title: string, intro: string, introKey?: string, sections: DraftSection[] }} DraftDocument
 */

const V2_STATUS_NOTE = 'Cette notice décrit les traitements des comptes personnels (section 3). Les rendez-vous, les messages, les rappels et le partage de dossiers ne sont pas encore ouverts : leurs bases légales sont indiquées à titre de proposition (section 3 bis) et seront confirmées avant leur ouverture.';

/** @type {DraftDocument[]} */
export const LEGAL_DRAFT_DOCUMENTS_V6 = [
  {
    id: 'cgu-citoyen',
    key: 'cguCitoyen',
    path: '/cgu/citoyen',
    version: LEGAL_DRAFTS_V6,
    status: LEGAL_DRAFT_STATUS.DRAFT_PENDING_OWNER_APPROVAL,
    title: "Conditions d'utilisation — particuliers",
    intro: "Ces conditions s'appliquent à toute personne qui utilise AccesDirectAide pour elle-même, avec ou sans compte.",
    sections: [
      { id: 'operator', title: '1. Qui propose le service', paras: [
        "Le service est proposé par {{operator}}, personne physique, qui exploite AccesDirectAide à titre personnel et bénévole. Aucune association n'a été créée à ce jour.",
        'Contact : {{contact}}.',
      ] },
      { id: 'free', title: '2. Un service gratuit', paras: [
        "Le service est gratuit. Aucun paiement ne vous est demandé, ni par AccesDirectAide ni, par son intermédiaire, par une structure. Le site ne contient pas de publicité.",
      ] },
      { id: 'noDecision', title: "3. Ce que le service ne fait pas", paras: [
        "AccesDirectAide n'est pas un site de l'administration. Il vous aide à trouver une information, à vérifier si une aide peut vous concerner et à contacter une structure. Il ne prend aucune décision sur vos droits : seul l'organisme compétent (Caf, CPAM, France Travail, Collectivité européenne d'Alsace, CCAS…) décide.",
        "Les informations sont données à titre indicatif, avec leur source officielle et leur date. Elles peuvent changer : vérifiez-les auprès de la source indiquée.",
      ] },
      { id: 'ai', title: "4. L'assistant automatique (pas encore ouvert)", paras: [
        "L'assistant automatique n'est pas encore ouvert. Quand il le sera, il pourra chercher, expliquer et proposer un brouillon. Il pourra se tromper. Il ne donnera pas de conseil juridique et ne décidera de rien.",
        "Lorsqu'il sera ouvert, n'y écrivez pas d'information sur votre santé, un handicap, votre situation administrative ou celle d'une autre personne.",
      ] },
      { id: 'account', title: '5. Votre compte', items: [
        "Un compte vous donne accès à votre espace personnel (Mon Espace). Il sera nécessaire pour demander un rendez-vous lorsque cette fonction sera ouverte ; elle ne l'est pas encore.",
        'Vous devez avoir 18 ans ou plus pour créer un compte.',
        'Vous donnez des informations exactes et gardez votre mot de passe secret.',
        "Votre compte est personnel : n'agissez pas au nom d'une autre personne sans son accord.",
      ] },
      { id: 'appointments', title: '6. Les rendez-vous (pas encore ouverts)', paras: [
        "La demande de rendez-vous n'est pas encore ouverte. Les règles ci-dessous s'appliqueront lorsqu'elle le sera ; ces conditions seront alors mises à jour et les titulaires d'un compte en seront informés.",
        "Une demande de rendez-vous ne sera pas un rendez-vous confirmé : c'est la structure qui confirmera, proposera un autre créneau ou refusera. Elle pourra aussi modifier ou annuler un rendez-vous ; vous en serez informé dans votre espace.",
        "Vous pourrez annuler votre demande ou votre rendez-vous depuis votre espace. Il faudra prévenir le plus tôt possible.",
        "Chaque structure fixe ses propres règles d'accueil. AccesDirectAide ne garantit ni une place disponible ni l'attribution d'une aide.",
        "Le message joint à une demande sera facultatif. Il ne sera transmis qu'avec votre accord, que vous pourrez retirer à tout moment depuis votre espace.",
      ] },
      { id: 'use', title: '7. Utilisation correcte', items: [
        "Ne publiez ni n'envoyez de contenu illicite, injurieux ou qui porte atteinte à une autre personne.",
        "Ne cherchez pas à accéder aux données d'autrui ni à perturber le service.",
        "N'utilisez pas de programme pour extraire le contenu en masse ou pour utiliser une fonction du service de façon automatisée, y compris, lorsqu'elle sera ouverte, la réservation de créneaux.",
      ] },
      { id: 'deletion', title: '8. Supprimer votre compte', paras: [
        "Vous pouvez demander la suppression de votre compte à tout moment, depuis votre espace ou en écrivant à {{contact}}. Une personne vérifie la demande avant la suppression, pour éviter une erreur ou une usurpation.",
        "Certaines données peuvent être gardées pour une durée limitée quand une obligation ou la défense d'un droit l'exige ; la notice de confidentialité en donne la liste.",
        "En cas d'usage contraire à ces conditions, le compte peut être suspendu. Vous en êtes informé avec le motif, sauf urgence de sécurité, et vous pouvez présenter vos observations.",
      ] },
      { id: 'liability', title: '9. Responsabilité', paras: [
        "L'exploitant prend des moyens raisonnables pour que l'information soit exacte et le service disponible. Il ne peut pas garantir l'absence de toute erreur ni un fonctionnement sans interruption. Il corrige les erreurs signalées dans les meilleurs délais.",
        "Il n'est pas responsable des décisions des organismes et des structures, ni du contenu des sites extérieurs vers lesquels il renvoie.",
        "Il reste responsable de ses fautes dans les conditions prévues par la loi. Aucune clause de ces conditions ne réduit les droits que la loi vous reconnaît.",
      ] },
      { id: 'changes', title: '10. Évolution et fin du service', paras: [
        "Ces conditions peuvent évoluer. Chaque version est publiée avec sa date. Avant un changement important, les titulaires d'un compte sont informés et peuvent supprimer leur compte.",
        "Si le service s'arrête ou est repris par une autre personne, par exemple une association créée plus tard, les titulaires d'un compte sont informés à l'avance. Aucune donnée n'est transmise sans information préalable.",
      ] },
      { id: 'law', title: '11. Droit applicable et litiges', paras: [
        "Ces conditions sont soumises au droit français. En cas de difficulté, écrivez d'abord à {{contact}} : une solution amiable est recherchée.",
        "Médiation de la consommation : son application à un service gratuit édité par un particulier, hors de toute activité professionnelle, est à vérifier. Aucun médiateur n'est désigné à ce jour.",
        'À défaut de solution amiable, vous pouvez saisir la juridiction compétente selon les règles de droit commun.',
        'La version française de ces conditions est la seule juridiquement de référence ; les traductions sont une aide à la compréhension.',
      ] },
    ],
  },
  {
    id: 'cgu-professionnel',
    key: 'cguPro',
    path: '/cgu/professionnel',
    version: LEGAL_DRAFTS_V6,
    status: LEGAL_DRAFT_STATUS.DRAFT_PENDING_OWNER_APPROVAL,
    title: "Conditions d'utilisation — professionnels",
    intro: "Ces conditions s'appliquent aux professionnels qui utilisent un compte ADA Pro créé à l'invitation de leur structure.",
    sections: [
      { id: 'operator', title: '1. Qui propose le service', paras: [
        "Le service est proposé par {{operator}}, personne physique, qui exploite AccesDirectAide à titre personnel et bénévole. Aucune association n'a été créée à ce jour. Contact : {{contact}}.",
        "Le service est gratuit pour les professionnels et pour leur structure. Rien n'est facturé.",
      ] },
      { id: 'account', title: '2. Votre compte professionnel', items: [
        "Le compte est créé sur invitation de votre structure. Il est personnel : ne le partagez pas.",
        "La double authentification est obligatoire. Gardez vos moyens de connexion secrets.",
        "Votre structure gère les accès de son équipe et désactive votre compte quand vous la quittez.",
      ] },
      { id: 'use', title: '3. Utilisation au service des personnes', items: [
        "Utilisez le compte seulement pour les missions de votre structure.",
        "N'ouvrez les informations d'une personne que lorsque c'est nécessaire à sa demande.",
        "Ne copiez pas ces informations hors des outils prévus par votre structure.",
        "Respectez le secret professionnel et les règles de votre structure.",
        "N'écrivez pas de donnée de santé ou de handicap dans un champ libre, sauf si c'est indispensable à la demande.",
      ] },
      { id: 'appointments', title: '4. Rendez-vous', paras: [
        "Vous confirmez, proposez un autre créneau ou refusez les demandes qui vous sont adressées, dans un délai raisonnable. Tenez vos créneaux à jour.",
        "La plateforme et son assistant ne décident d'aucun droit. Un brouillon proposé par l'assistant doit être vérifié avant tout usage.",
      ] },
      { id: 'data', title: '5. Vos propres données', paras: [
        "Pour votre compte, la plateforme traite votre nom, votre adresse électronique professionnelle, votre rôle, vos créneaux et le journal de vos actions. La notice de confidentialité décrit ces traitements, leurs bases légales proposées et leurs durées.",
        'Vos actions sont journalisées pour la sécurité et le contrôle des accès.',
      ] },
      { id: 'incident', title: '6. Incident de sécurité', paras: [
        "Signalez sans délai à {{contact}} toute perte d'un moyen de connexion, tout accès suspect ou toute erreur d'envoi.",
      ] },
      { id: 'end', title: '7. Suspension et fin', paras: [
        "En cas d'usage contraire à ces conditions, le compte peut être suspendu. Vous et votre structure en êtes informés, sauf urgence de sécurité.",
      ] },
      { id: 'liability', title: '8. Responsabilité et droit applicable', paras: [
        "Chacun répond de ses propres fautes dans les conditions prévues par la loi. L'exploitant n'est pas responsable des décisions de votre structure ni des organismes.",
        "Ces conditions sont soumises au droit français. En cas de difficulté, écrivez d'abord à {{contact}}.",
        'La version française de ces conditions est la seule juridiquement de référence ; les traductions sont une aide à la compréhension.',
      ] },
    ],
  },
  {
    id: 'conditions-structures',
    key: 'structures',
    path: '/conditions-structures',
    version: LEGAL_DRAFTS_V6,
    status: LEGAL_DRAFT_STATUS.DRAFT_PENDING_OWNER_APPROVAL,
    title: 'Conditions pour les structures',
    intro: "Ces conditions décrivent les règles proposées aux structures (associations, services publics, établissements) qui figurent dans l'annuaire ou qui reçoivent des demandes de rendez-vous. Aucune structure ne les a signées à ce jour.",
    sections: [
      { id: 'directory', title: "1. Fiche dans l'annuaire", paras: [
        "Les fiches viennent de sources officielles ou publiques : FINESS, data·inclusion, l'Annuaire de l'administration (Service-Public / DILA). Chaque fiche indique sa source et sa date.",
        "Une fiche signale qu'un service existe. Elle ne garantit ni une place ni une admission.",
        'La structure peut demander la correction ou la mise à jour de sa fiche à {{contact}}.',
      ] },
      { id: 'agreement', title: '2. Raccordement aux rendez-vous', paras: [
        "Pour recevoir des demandes de rendez-vous, une convention écrite est signée entre la structure et l'exploitant. Elle désigne un référent. Le raccordement est gratuit : aucune somme n'est versée par la structure ni à la structure.",
        "L'exploitant est {{operator}}, personne physique, qui exploite AccesDirectAide à titre personnel et bénévole. Aucune association n'a été créée à ce jour. Contact : {{contact}}.",
      ] },
      { id: 'roles', title: '3. Rôles pour les données personnelles', paras: [
        "Pour ce qu'elle reçoit (demandes, coordonnées, message accepté par la personne), la structure est responsable de son propre traitement, dans ses dossiers et selon ses obligations.",
        "Pour la gestion de la demande dans la plateforme, l'exploitant et la structure seraient responsables conjoints (RGPD, art. 26). Un accord le précisera ; ses grandes lignes seront mises à la disposition des personnes.",
        "Si la structure utilise l'outil comme son propre agenda, l'exploitant agirait comme sous-traitant (RGPD, art. 28), sous un contrat écrit.",
      ] },
      { id: 'commitments', title: '4. Engagements de la structure', items: [
        'Répondre aux demandes dans un délai raisonnable et tenir ses créneaux à jour.',
        "Gérer les comptes de son équipe : inviter, retirer les droits et désactiver un compte au départ d'une personne.",
        'Informer les personnes comme le prévoient ses propres obligations.',
        "Déclarer, avant l'ouverture, les services dont la nature peut révéler une donnée de santé ou de handicap.",
        "Appliquer le retrait par une personne de son accord au message : effacer toute copie, ou la garder sous sa propre responsabilité en l'en informant.",
      ] },
      { id: 'sensitive', title: '5. Services sensibles', paras: [
        "La réservation des services dont la nature peut révéler une donnée de santé ou de handicap est fermée à ce jour. Son ouverture suppose un indicateur « service sensible », le consentement explicite de la personne et une vérification des exigences d'hébergement des données de santé (à vérifier).",
      ] },
      { id: 'operatorCommitments', title: "6. Engagements de l'exploitant", items: [
        'Fournir le service gratuitement, avec des mesures de sécurité adaptées.',
        'Prévenir la structure sans retard injustifié de tout incident touchant les données qui la concernent.',
        "Ne pas utiliser ces données à d'autres fins et ne jamais les vendre.",
      ] },
      { id: 'end', title: '7. Durée, fin et droit applicable', paras: [
        "Chaque partie peut mettre fin au raccordement avec un préavis fixé dans la convention. À la fin, les données sont restituées ou effacées selon la convention.",
        "Chacun répond de ses propres fautes. Ces conditions sont soumises au droit français ; une solution amiable est recherchée d'abord.",
        'La version française de ces conditions est la seule juridiquement de référence ; les traductions sont une aide à la compréhension.',
      ] },
    ],
  },
  /*
   * v6-2026-11-17 — sources read on 17/11/2026 (this session; public pages only, no provider account opened) for what v6 changes:
   *  § 4  Mailjet deletion: https://dev.mailjet.com/docs/email-api/contact-management/gdpr-delete-contacts (« 200 OK »; « Any other response will indicate
   *       that the deletion was not successfully processed »; « Contact details are immediately anonymized and all records will be deleted after 30 days »).
   *       The outcomes the sentence describes are the code's: api/_services/privacy.js (mailContactRetryWindow: 3 days after the first failure, never later
   *       than 3 days before the one-month deadline of api/_services/dsr-deadline.js), api/_services/dsr-erasure-review.js (parking, « Relancer », daily
   *       retry in execute mode), api/_services/mail-contact-failures.js (address-free record « intervention humaine requise »), gdpr-purge step 6c and
   *       api/_services/email-change.js (one attempt). Tests: tests/unit/v6-mail-contact-erasure.test.js, tests/integration/v6-mail-contact-erasure-db.test.js.
   *       Send API: « If you send an email to a contact that does not exist yet in Mailjet, the contact is automatically created and saved. »
   *       (https://dev.mailjet.com/email/guides/send-api-v31/).
   *  § 4  Mailjet M1 re-read in a browser: « On Free plans, statistics and campaigns are kept for 90 days. On Paid plans, statistics and campaigns are kept
   *       for 13 months. » ; « Your templates and contacts are kept for the lifetime of your account. » The plan of our account is NOT verified → both figures.
   *  § 4  Vercel: https://vercel.com/docs/logs/runtime (last updated 2026-08-28; table « Plan / Retention time »: Hobby 1 hour, Pro 1 day, Pro with
   *       Observability Plus 30 days, Enterprise 3 days, Enterprise with Observability Plus 30 days) and https://vercel.com/docs/observability/observability-plus
   *       (last updated 2026-07-06): « For teams created or upgraded to Pro on or after April 3, 2026, Observability Plus is enabled by default »; it can be
   *       disabled in Billing, and a project can be excluded. Read-only API check 17/11/2026 (Vercel CLI 65.7.0, `vercel api`, GET only): team
   *       billing.plan « pro », status « active », no trial, Pro invoice item since 21/01/2026 (before the 03/04/2026 default); GET
   *       /v1/observability/manage/configuration/projects answered « Observability Plus is not enabled » (404) → 1 day applies today. The text keeps the
   *       criterion because the option can be switched on at any time (owner confirms in the dashboard).
   *  § 6  Roles: Vercel DPA (Last Updated March 17, 2026) § 4.a / § 4.b; Sinch DPA version 8 (29 October 2025) § 3(a)(iv) « independent data controller »;
   *       Upstash DPA (Last Update Date: April, 2025), scope: the DPA « does not apply to Upstash's Processing of any Personal Data for its own
   *       business/customer relationship administration purposes, its own marketing activities or service analytics, its own information and systems security
   *       purposes »; Databricks DPA v3 § 2.1 (processor only; the MCSA was not re-read). « notamment » because the terms of Microsoft, Scaleway and
   *       Cloudflare were not re-read on this point.
   *  § 7  dataprivacyframework.gov/list re-read in a browser on 17/11/2026: Vercel Inc., Upstash, Inc., Databricks, Inc. « Active » (EU-U.S., UK
   *       Extension, Swiss-U.S.); Mailgun Technologies, Inc. « Active » (EU-U.S., UK Extension) — still never stated for Mailjet.
   *
   * v5-2026-11-15 — sources read on 15/11/2026 for the factual claims of the privacy notice (primary / official pages only). The provider claims were
   * re-read for v5 (verification report CONTROL/v2/V4_SAGLAYICI_DOGRULAMA_2026-11-15.md, sources V1–V7, M1–M8, U1–U5, N1–N5):
   *  § 4  CONSENT_SUPERSEDED_DAYS = 1095 (created_at of a decision replaced by a newer one) and SUPPORT_REQUEST_DAYS = 365 (closedAt):
   *       api/_services/retention-policy.js; purge steps deletedConsentLogsCount / supportRequestsDeleted in api/_handlers/cron/gdpr-purge.js; a help request
   *       is a row of « SupportRequest » written by the help form (api/_services/support.js, categories ACCOUNT…; surface « support » closed in the V2 scope).
   *  § 4  Vercel runtime logs: https://vercel.com/docs/logs/runtime (table « Plan / Retention time »: Hobby 1 hour, Pro 1 day, Pro with Observability Plus
   *       30 days, Enterprise 3 days). The team is on Pro (CLI `vercel teams ls`, 15/11/2026) → « 1 jour ». Account fact NOT verified: Observability Plus off.
   *  § 4  Mailjet (M1) Help Center « How long are my statistics kept? », https://documentation.mailjet.com/hc/en-us/articles/360042755094-How-long-are-my-statistics-kept
   *       (read in a browser; refuses automated fetch): statistics and campaigns 90 days on Free plans, 13 months on paid plans; templates and contacts kept
   *       for the lifetime of the account. The plan of our account is NOT recorded → both figures, by criterion (« formule gratuite » / « formule payante »).
   *       (M2) Sinch DPA v8 (29/10/2025), https://sinch.com/legal/terms-and-conditions/other-sinch-terms-conditions/data-processing-agreement/ § 11(b):
   *       deletion within 90 days following termination of the account; § 3(a)(iv): Sinch « independent data controller » for transmitting messages
   *       (anti-spam, fraud, network security). No source states a period for message CONTENT → « Mailjet ne publie pas de durée… ».
   *       (M4) Send API v3.1 guide, https://dev.mailjet.com/email/guides/send-api-v31/: the Send API saves each recipient address as a contact.
   *  § 4  « L'adresse enregistrée chez Mailjet est supprimée lorsque votre compte est effacé » is true through api/_services/mail-contact-erasure.js
   *       (Mailjet « GDPR Delete contacts », https://dev.mailjet.com/docs/email-api/contact-management/gdpr-delete-contacts: the contact is anonymised at once,
   *       its records deleted after 30 days), called by the account erasure, purge step 6c and the confirmed change of address (tests/unit/v5-mail-contact-erasure.test.js).
   *  § 4  Neon history window: https://neon.com/docs/introduction/plans (Free: 6 hours; Launch up to 7 days, Scale up to 30) → tied to the free plan in the text.
   *  § 6  Vercel: docs/production-hosting.md § 1 (« fonctions à Francfort (fra1) ; pages et fichiers publics distribués par le réseau mondial de Vercel »).
   *  § 6  Roles: Vercel DPA https://vercel.com/legal/dpa § 4.a (processor of Customer Data, Pro and Enterprise), § 4.b (Vercel « is the Controller » of
   *       Service-Generated Data); Sinch DPA § 3(a)(iv) (above). DPAs incorporated by the terms: Vercel Terms § 11.1, Upstash Terms § D.5, Mailjet Terms § 4.
   *  § 7  SCC, Commission Implementing Decision (EU) 2021/914 of 4 June 2021 (https://eur-lex.europa.eu/legal-content/FR/ALL/?uri=CELEX%3A32021D0914), named by:
   *       Vercel DPA § 13.3 and Schedule 3 (Module Two) ; Upstash DPA https://upstash.com/trust/dpa.pdf § 3.2(B), Annex 2 (the Data Privacy Framework first,
   *       SCC if it does not cover the transfer or is invalidated) ; Sinch DPA § 12 (c)–(d) ; Cloudflare DPA https://www.cloudflare.com/cloudflare-customer-dpa/
   *       (1.1 g). Microsoft: SCC offered through its DPA (https://learn.microsoft.com/en-us/compliance/regulatory/offering-eu-model-clauses).
   *       Neon / Databricks (N4): Databricks DPA v3 (2023-07-21), https://www.databricks.com/legal/dpa § 8.1 and Annex B — SCC « deemed incorporated »,
   *       Modules Two and Three; https://neon.com/dpa names Databricks, Inc. as the contracting party.
   *  § 7  EU–US Data Privacy Framework: stated by the provider and Active on dataprivacyframework.gov/list, read 15/11/2026 — Vercel Inc. (privacy policy
   *       https://vercel.com/legal/privacy-policy ; changelog of 4 June 2024), Upstash, Inc. (https://upstash.com/trust/privacy.pdf), Databricks, Inc.
   *       The list is a status on the day it was read: re-read it at each notice version. NOT stated for Mailjet / Sinch: the listed company is Mailgun
   *       Technologies, Inc., a US affiliate — Mailjet SAS is a French company.
   *  § 7  Sinch AB (publ) is « a Swedish limited liability company » (https://www.group.sinch.com/corporate-governance); US entities of the group (Sinch America Inc.,
   *       Mailgun Technologies, Inc.) and Mailjet SAS (France): https://sinch.com/legal/data-protection-agreement-sub-processors/.
   *  § 8  Loi n° 78-17 du 6 janvier 1978, article 85 (LEGIARTI000039280582, version in force since 01/01/2020), I:
   *       https://www.legifrance.gouv.fr/loda/article_lc/LEGIARTI000039280582/2026-11-15.
   */
  {
    id: 'notice-confidentialite',
    key: 'privacyNotice',
    path: '/confidentialite/notice',
    version: LEGAL_DRAFTS_V6,
    status: LEGAL_DRAFT_STATUS.DRAFT_PENDING_OWNER_APPROVAL,
    title: 'Notice de confidentialité (RGPD, articles 13 et 14)',
    intro: 'Cette notice explique quelles données personnelles AccesDirectAide traite, pourquoi, sur quelle base, pendant combien de temps, et quels sont vos droits.',
    sections: [
      { id: 'controller', title: '1. Responsable du traitement', paras: [
        "Le responsable du traitement est {{controller}}, personne physique, qui exploite AccesDirectAide à titre personnel et bénévole. Aucune association n'a été créée à ce jour. Aucun délégué à la protection des données n'est désigné.",
        "Pour vos données : écrivez à {{contact}}. Plusieurs droits peuvent aussi être exercés directement depuis votre espace (section 8).",
      ] },
      { id: 'status', title: '2. Statut de cette notice', paras: [V2_STATUS_NOTE] },
      { id: 'purposes', title: '3. Finalités et bases légales des comptes personnels', items: [
        "P1 — Fonctionnement et sécurité du site public (journaux techniques, limitation du nombre de requêtes, cookie de sécurité « __csrf ») : intérêt légitime (art. 6, 1, f).",
        "P2 — Création et tenue du compte (adresse électronique vérifiée, mot de passe protégé, déclaration « 18 ans ou plus », preuve de l'acceptation des conditions d'utilisation et de leur version) : exécution du contrat que sont les conditions d'utilisation (art. 6, 1, b), pour les seules données nécessaires au compte. L'acceptation des conditions et la déclaration de majorité ne sont pas des consentements au sens du RGPD. Aucun numéro de téléphone n'est demandé.",
        "P2b — Réglages d'affichage facultatifs (taille du texte, contraste, animations réduites, lecture à voix haute, FALC) : ils sont enregistrés uniquement dans votre navigateur, sur votre appareil (stockage local). Ils ne sont pas envoyés à AccesDirectAide et ne sont pas enregistrés dans votre compte : nous ne les recevons pas. Ils ne se synchronisent donc pas entre vos appareils ; sur un autre appareil ou un autre navigateur, il faut les choisir à nouveau. Ils restent sur l'appareil après la déconnexion. Vous pouvez les modifier ou les remettre à zéro à tout moment (« Réinitialiser l'affichage »), ou les effacer avec les données de votre navigateur. Ils servent uniquement à l'affichage que vous avez choisi : ils ne disent rien de votre santé ou d'un handicap, et aucune information de ce type n'est demandée. Ce stockage sur votre appareil, fait à votre demande pour adapter l'affichage, ne fait pas l'objet d'une demande de consentement (article 82 de la loi Informatique et Libertés).",
        "P3 — Connexion et verrouillage après plusieurs échecs : exécution du contrat (art. 6, 1, b) pour la connexion ; intérêt légitime de protéger les comptes (art. 6, 1, f) pour les mesures de sécurité.",
        "P10a — E-mails de service liés au compte (vérification de l'adresse, mot de passe, changement d'adresse, avis du compte) : exécution du contrat (art. 6, 1, b).",
        "P12 — Journal des actions d'administration : intérêt légitime (art. 6, 1, f).",
        "P13 — Exercice de vos droits : obligation légale (art. 6, 1, c ; articles 12 à 22 du RGPD). Conservation bloquée (« gel ») d'une donnée précise : obligation légale lorsqu'une autorité ou un juge l'exige (art. 6, 1, c) ; sinon, pour constater, exercer ou défendre un droit en justice, intérêt légitime (art. 6, 1, f) et, pour une donnée sensible, art. 9, 2, f — accès restreint, durée limitée au litige.",
        "P14 — Journaux de sécurité : intérêt légitime (art. 6, 1, f).",
        "P15 — Effacement aux échéances : obligation légale (art. 6, 1, c ; art. 5, 1, e et 17 du RGPD). Archives de preuve à accès restreint (par exemple la preuve d'un consentement ou d'une demande d'exercice des droits) : intérêt légitime (art. 6, 1, f), pour la durée indiquée en section 4.",
        "P16 — Prestataires techniques : pour vos données, ils agissent sur instruction (art. 28) et n'ont pas de base propre ; ce que certains traitent aussi pour leur propre compte relève de leur propre responsabilité (section 6).",
      ], paras: [
        "Aucune finalité ne repose sur une mission d'intérêt public. Aucune décision produisant des effets juridiques n'est prise de façon automatisée : le service ne décide d'aucun droit.",
        "Sans adresse électronique, aucun compte ne peut être créé ; les champs facultatifs peuvent rester vides.",
      ] },
      { id: 'purposes-later', title: '3 bis. Fonctions non encore ouvertes (bases proposées)', proposed: true, paras: [
        "Ces traitements ne sont pas en service. Leurs bases légales seront confirmées par le responsable du traitement avant leur ouverture ; cette notice sera alors mise à jour.",
      ], items: [
        "P4 — Recherche d'un rendez-vous et affichage du nom des professionnels : pour vous, exécution des conditions (art. 6, 1, b) ; pour les professionnels, intérêt légitime de l'exploitant et de leur structure (art. 6, 1, f).",
        "P4p — Comptes des professionnels, y compris leur double authentification : intérêt légitime (art. 6, 1, f) ; exécution des conditions professionnelles acceptées (art. 6, 1, b).",
        "P5 — Demande, report, annulation, confirmation ou refus d'un rendez-vous, et messages de service liés : exécution des conditions (art. 6, 1, b).",
        "P5s — Rendez-vous auprès d'un service dont la nature peut révéler une donnée de santé ou de handicap : exécution des conditions (art. 6, 1, b) et consentement explicite (art. 9, 2, a) par une case distincte. Cette réservation n'est pas ouverte.",
        "P6 — Message facultatif joint à une demande : consentement (art. 6, 1, a) et consentement explicite (art. 9, 2, a), retirable à tout moment.",
        "P7 — Affectation d'un professionnel à un rendez-vous : exécution des conditions (art. 6, 1, b) ; choix « sans préférence » : intérêt légitime de la structure (art. 6, 1, f).",
        "P8 — Orientations entre professionnels (fonction fermée) : consentement à chaque partage (art. 6, 1, a ; art. 9, 2, a).",
        "P9 — Dossiers partagés et suivi (fonction fermée) : consentement au partage (art. 6, 1, a ; art. 9, 2, a).",
        "P10b/P10c — Rappel la veille et notifications du navigateur : consentement (art. 6, 1, a), retirable à tout moment.",
        "P11 — Disponibilités Outlook d'une structure (désactivé) : base choisie par la structure ; l'exploitant agit pour elle.",
      ] },
      { id: 'retention', title: '4. Durées de conservation', items: [
        "Compte (adresse électronique, mot de passe protégé, nom affiché, langue, préférences de notification, date de la dernière connexion) : tant que vous l'utilisez. Vous pouvez demander son effacement à tout moment depuis votre espace : une personne vérifie la demande, pour éviter une erreur ou une usurpation, puis efface le compte dans un délai d'un mois au plus.",
        "Compte inactif : un compte sans activité de votre part (connexion) pendant 24 mois pourra être effacé. Cet effacement n'est pas encore en service ; avant qu'il le soit, cette notice indiquera comment vous serez prévenu. Compte jamais activé (adresse électronique jamais confirmée) : effacé avec la trace de son inscription au plus tard 8 jours après sa création : l'effacement automatique a lieu une fois par jour dès que le compte a 7 jours.",
        "Liens de vérification de l'adresse, de mot de passe et de changement d'adresse : valables 15 minutes (30 minutes pour un changement d'adresse) ; un lien expiré ou déjà utilisé ne fonctionne plus. Nous n'en gardons qu'une empreinte (et, pour un changement d'adresse, la nouvelle adresse chiffrée) ; leur suppression automatique après expiration n'est pas encore activée : ils sont supprimés avec le compte.",
        "Session de connexion : 7 jours au plus. Après 5 échecs de connexion, le compte est verrouillé 15 minutes.",
        "Compteurs de limitation des requêtes (votre adresse IP et, pour la connexion, la création de compte et l'envoi de liens, une empreinte de votre adresse électronique, jamais l'adresse elle-même) : effacés à la fin de leur fenêtre, de quelques minutes à une heure. Les journaux n'en gardent qu'une empreinte condensée.",
        "E-mails de service : leur contenu n'est pas conservé par AccesDirectAide ; la trace de l'envoi (numéro du message chez le prestataire) est gardée 12 mois. Si une adresse refuse définitivement les messages, une empreinte de l'adresse (pas l'adresse elle-même) bloque les envois ; ce blocage est revu après 12 mois et supprimé s'il n'est plus justifié. Lorsque votre compte est effacé, nous demandons à Mailjet de supprimer l'adresse qu'il a enregistrée, avant de l'effacer chez nous ; quand Mailjet confirme, il l'anonymise aussitôt et efface ses enregistrements après 30 jours. S'il ne confirme pas, nous réessayons pendant 3 jours au plus, sans dépasser le délai d'un mois pour répondre à votre demande ; si l'échec persiste, votre compte est quand même effacé chez nous, une personne est avertie pour intervenir, et l'adresse peut rester chez Mailjet selon la règle indiquée plus bas (journaux techniques des prestataires). Pour un compte jamais activé, la demande à Mailjet est faite au moment de son effacement automatique, sans nouvel essai. Après un changement d'adresse, la même demande est faite pour l'ancienne adresse, sans nouvel essai.",
        "Archives à accès restreint après l'effacement d'un compte : preuve de l'acceptation des conditions d'utilisation et de la déclaration « 18 ans ou plus », 12 mois ; demandes d'exercice des droits, 3 ans après leur clôture. Elles ne servent qu'à prouver ou à se défendre en cas de litige.",
        "Décisions de consentement remplacées par une décision plus récente : 3 ans après leur enregistrement.",
        "Demandes d'aide adressées au support par le formulaire d'aide (pas encore ouvert), y compris pour retrouver l'accès à un compte : 12 mois après la clôture de la demande.",
        "Journaux d'administration et de sécurité (sans votre adresse électronique) : 12 mois.",
        "Conservation bloquée (« gel ») d'une donnée précise, lorsqu'une autorité l'exige ou qu'un litige l'impose : jusqu'à la fin de la procédure ; la trace de la levée est gardée 12 mois.",
        "Journaux techniques des prestataires : l'hébergeur (Vercel) garde ses journaux d'exécution 1 jour avec son offre Pro, et 30 jours lorsque son option « Observability Plus » est activée pour le site. Le prestataire d'e-mails (Mailjet) garde les statistiques d'envoi 90 jours avec la formule gratuite de Mailjet, 13 mois avec une formule payante ; il enregistre l'adresse du destinataire comme contact et la garde tant que notre compte Mailjet existe, sauf si nous la supprimons avant ; à la fin de notre contrat, il efface les données dans un délai de 90 jours. Mailjet ne publie pas de durée pour le contenu des messages.",
        "Historique de restauration : copies de sauvegarde chiffrées, 35 jours au plus ; historique de la base de données chez Neon, 6 heures au plus avec la formule gratuite de Neon, que nous utilisons. Une donnée effacée peut subsister dans ces copies pendant ces durées ; elle n'est utilisée que pour réparer un incident. Pour qu'une restauration ne fasse pas revenir une personne effacée, une trace de chaque effacement (identifiant technique du compte et de la demande, date ; ni adresse ni nom) est gardée 40 jours hors de la base, chez Upstash (Francfort).",
        "Fonctions pas encore ouvertes (notamment rendez-vous, message facultatif, notifications des professionnels, assistant, membres du foyer, historique de consultation, favoris, suivi des démarches) : leurs durées seront annoncées dans cette notice avant leur ouverture. Pour les rendez-vous confirmés, tenus ou manqués, la durée envisagée est de 1 an après la date du rendez-vous, puis anonymisation.",
      ], paras: [
        "Aucune de ces durées n'est imposée par un texte : elles sont fixées par le responsable du traitement. La suppression automatique à ces échéances n'est pas encore entièrement activée ; vous pouvez demander l'effacement à tout moment.",
      ] },
      { id: 'recipients', title: '5. Destinataires', paras: [
        "Vos données ne sont ni vendues ni louées. Y ont accès : l'exploitant ; les prestataires techniques de la section 6, sur instruction pour vos données (la section 6 indique aussi ce que certains traitent pour leur propre compte).",
        "Lorsque les rendez-vous seront ouverts (ils ne le sont pas encore), la structure que vous choisirez pour un rendez-vous recevra aussi ce qui lui sera transmis (section 9).",
      ] },
      { id: 'processors', title: '6. Prestataires techniques (sous-traitants)', items: [
        'Vercel Inc. : hébergement du site et des fonctions serveur, exécutées à Francfort ; les pages elles-mêmes (contenu statique, sans donnée de compte) sont distribuées par le réseau mondial de Vercel.',
        'Neon (contrat Databricks, Inc.) : base de données hébergée à Francfort.',
        'Upstash, Inc. : compteurs de sécurité et limitation du nombre de requêtes, à Francfort.',
        "Mailjet (groupe Sinch) : envoi des e-mails de service (vérification de l'adresse, mot de passe, avis du compte) ; données hébergées par Google Cloud à Francfort (Allemagne) et Saint-Ghislain (Belgique).",
        'Microsoft : boîte de réception de l\'adresse de contact.',
        "Scaleway SAS (France) et Cloudflare, Inc. : copies de sauvegarde de la base de données. La tâche de sauvegarde s'exécute chez Scaleway, à Paris, et chiffre la copie avant tout envoi ; Cloudflare la stocke dans l'Union européenne sans pouvoir la lire.",
      ], paras: [
        "Pour vos données, chacun de ces prestataires agit sur instruction, comme sous-traitant, dans le cadre d'un accord de traitement des données (article 28 du RGPD) intégré à ses conditions de service. Certains traitent aussi, pour leur propre compte et sous leur propre responsabilité, des données techniques liées à l'utilisation de leur service, notamment : Vercel, pour les données d'usage générées par son service ; Sinch (Mailjet), pour acheminer les messages, lutter contre le spam et la fraude et sécuriser son réseau ; Upstash, pour la sécurité et l'analyse de son propre service.",
      ] },
      { id: 'transfers', title: '7. Transferts hors de l\'Union européenne', paras: [
        "La plupart de ces prestataires appartiennent à des groupes établis aux États-Unis ; Mailjet appartient au groupe suédois Sinch, qui a des filiales aux États-Unis : un accès depuis les États-Unis est possible. Les garanties prévues sont les clauses contractuelles types de la Commission européenne (décision d'exécution (UE) 2021/914), intégrées aux conditions de chaque prestataire. Vercel Inc. et Upstash, Inc. sont en outre inscrites sur la liste officielle du cadre de protection des données UE–États-Unis (consultée le 17 novembre 2026) ; Upstash s'appuie d'abord sur ce cadre, et sur les clauses contractuelles types s'il ne s'applique plus. Databricks, Inc. (Neon) y est également inscrite. Scaleway SAS fait exception : c'est une société française, qui exécute la tâche de sauvegarde à Paris.",
      ] },
      { id: 'rights', title: '8. Vos droits', items: [
        "Accès, rectification, effacement et limitation de vos données.",
        "Portabilité, pour les données traitées sur la base des conditions d'utilisation ou de votre consentement.",
        "Opposition, pour les traitements fondés sur l'intérêt légitime.",
        "Retrait de votre consentement à tout moment, aussi simplement que vous l'avez donné. Le retrait ne remet pas en cause ce qui a été fait avant.",
        "Directives sur le sort de vos données après votre décès (conservation, effacement, communication) : vous pouvez en définir, selon l'article 85 de la loi Informatique et Libertés.",
      ], paras: [
        "Depuis votre espace, vous pouvez vous-même : télécharger une copie de vos données (export), corriger les informations de votre compte, demander l'effacement de votre compte et demander la limitation de l'utilisation de vos données.",
        'Vous pouvez aussi écrire à {{contact}}, pour ces droits comme pour les autres. Une réponse vous est donnée dans un délai d\'un mois.',
        'Vous pouvez aussi adresser une réclamation à la CNIL (www.cnil.fr).',
      ] },
      { id: 'booking', title: '9. Quand vous demanderez un rendez-vous (projet)', paras: [
        "La demande de rendez-vous n'est pas encore ouverte. Ce qui suit s'appliquera lorsqu'elle le sera.",
        "La structure choisie recevra votre nom, votre adresse électronique, votre téléphone si vous l'indiquez, le créneau demandé et, si vous l'avez accepté, votre message.",
        "Pour ce qu'elle recevra, la structure sera responsable de son propre traitement : elle décidera de ce qu'elle en fait dans ses dossiers, selon ses obligations. Vous pourrez exercer vos droits auprès d'elle.",
        "Pour la gestion de la demande dans la plateforme, l'exploitant et la structure seraient responsables conjoints ; un accord le précisera et ses grandes lignes seront publiées. Aucune structure n'a signé d'accord à ce jour.",
      ] },
      { id: 'sensitive', title: '10. Services sensibles (projet)', paras: [
        "Certains services peuvent révéler une information sur votre santé ou un handicap, par exemple un service de santé mentale ou d'addictologie. Une demande de rendez-vous auprès de ces services ne serait traitée qu'avec votre consentement explicite, donné par une case distincte non cochée. Retirer ce consentement annulerait la demande.",
        'La réservation de ces services est fermée à ce jour.',
      ] },
      { id: 'art14', title: '11. Professionnels et contacts des structures (article 14)', paras: [
        "L'annuaire contient des informations sur des structures et, le cas échéant, sur leurs contacts professionnels (nom de la structure, adresse de l'établissement, téléphone et adresse électronique professionnels, parfois le nom d'un responsable). Elles ne sont pas collectées auprès de vous : elles viennent de sources officielles ou publiques — FINESS, data·inclusion, l'Annuaire de l'administration (Service-Public / DILA). Chaque fiche indique sa source et sa date.",
        "Finalité : informer le public sur les services qui existent. Base : intérêt légitime (article 6, paragraphe 1, f) du RGPD. Durée : tant que la source officielle publie l'information ; mise à jour à chaque import.",
        "Si votre structure vous crée un compte professionnel, elle fournit votre nom et votre adresse professionnelle : les sections 3 à 8 s'appliquent aussi à vous.",
        'Vous pouvez demander une rectification ou vous opposer à l\'affichage d\'une donnée qui vous concerne : {{contact}}.',
      ] },
      { id: 'language', title: '12. Langue de référence', paras: [
        'La version française de cette notice est la seule juridiquement de référence ; les traductions sont une aide à la compréhension.',
      ] },
    ],
  },
];

/** The A-I / A-II legal notice texts live in the « legal » namespace (MentionsLegales.jsx); this entry gives them the same approval state. */
export const LEGAL_NOTICE_VARIANT_DOCUMENT_V6 = Object.freeze({
  id: 'mentions-legales-a1-a2',
  key: 'mentionsVariant',
  path: null,
  version: LEGAL_DRAFTS_V6,
  status: LEGAL_DRAFT_STATUS.DRAFT_PENDING_OWNER_APPROVAL,
});

/*
 * v7-2026-11-18 — owner decision D5 b (17/11/2026): the erasure trace also has an encrypted second copy in the K3 object storage (Cloudflare R2, EU
 * jurisdiction; api/_services/erasure-tombstone-copy.js). v7 = v6 + three appended sentences of the privacy notice, nothing else (diff:
 * CONTROL/v2/V7_METIN_FARKI_FR.md): § 4 « Historique de restauration » (LEGAL_DRAFTS_V7_SENTENCE) and, for the provider-role consistency the owner requires
 * between §§ 3, 5 and 6, the Cloudflare entry of § 6 (LEGAL_DRAFTS_V7_PROCESSOR_SENTENCE) and the Upstash entry of § 6, which in v6 did not name the
 * erasure traces § 4 places there (LEGAL_DRAFTS_V7_UPSTASH_SENTENCE; §§ 3 and 5 list no storage per provider: unchanged). Cloudflare's
 * role is the one § 6 already states for the backups (processor; Cloudflare DPA https://www.cloudflare.com/cloudflare-customer-dpa/, cited above for v5).
 * The copy is written only while v7 is approved (copyWriteConfig): Production can open on v6 with the copy off. The translations of the extended items
 * are the « i13_v7 » / « i3_v7 » / « i6_v7 » keys (itemKeys).
 */
export const LEGAL_DRAFTS_V7 = 'v7-2026-11-18';
export const LEGAL_DRAFTS_V7_SENTENCE = "Une seconde copie chiffrée de cette trace, que Cloudflare ne peut pas lire, est gardée 40 jours chez Cloudflare dans l'Union européenne.";
export const LEGAL_DRAFTS_V7_PROCESSOR_SENTENCE = "Cloudflare garde aussi, dans l'Union européenne et sans pouvoir la lire, la seconde copie chiffrée des traces d'effacement (section 4).";
/** v7 also closes a v6 gap: § 4 places the erasure traces at Upstash (since v3) but the § 6 Upstash entry did not name them */
export const LEGAL_DRAFTS_V7_UPSTASH_SENTENCE = "Upstash garde aussi, à Francfort, les traces d'effacement (section 4).";
/** v7 additions: section → { item index (0-based) → [appended sentence, translation key] } (notice-confidentialite only) */
export const LEGAL_DRAFTS_V7_ADDITIONS = Object.freeze({ retention: { 12: [LEGAL_DRAFTS_V7_SENTENCE, 'i13_v7'] }, processors: { 2: [LEGAL_DRAFTS_V7_UPSTASH_SENTENCE, 'i3_v7'], 5: [LEGAL_DRAFTS_V7_PROCESSOR_SENTENCE, 'i6_v7'] } });
/** @param {DraftDocument} d @returns {DraftDocument} */
const toV7 = (d) => ({ ...d, version: LEGAL_DRAFTS_V7, sections: d.sections.map((s) => {
  /** @type {Record<number, string[]> | undefined} */ const add = d.id === 'notice-confidentialite' ? /** @type {any} */ (LEGAL_DRAFTS_V7_ADDITIONS)[s.id] : undefined;
  if (!add || !s.items) return s;
  return { ...s, items: s.items.map((x, i) => (add[i] ? `${x} ${add[i][0]}` : x)), itemKeys: Object.fromEntries(Object.entries(add).map(([i, a]) => [Number(i), a[1]])) };
}) });
/** @type {DraftDocument[]} */
export const LEGAL_DRAFT_DOCUMENTS_V7 = LEGAL_DRAFT_DOCUMENTS_V6.map(toV7);
export const LEGAL_NOTICE_VARIANT_DOCUMENT_V7 = Object.freeze({ ...LEGAL_NOTICE_VARIANT_DOCUMENT_V6, version: LEGAL_DRAFTS_V7 });

/*
 * v8-2026-11-19 — G4 (19/11/2026): planned opening of the ADA Pro accounts (invitation only, double authentication, structure administration only; cases,
 * referrals, dossiers, appointments, messages and the assistant CLOSED). v8 exists for the TWO professional documents only (LEGAL_DRAFTS_V8_DOCUMENT_IDS;
 * the privacy notice joined v8 later the same day, see below): the citizen terms and the A-I / A-II variant stay at v7 (no v8 of them exists, so « cgu-citoyen@v8-… » approves nothing). v8 = v7
 * (= v6 byte for byte for these two documents) with the factual errors corrected, nothing else (diff: CONTROL/v2/V8_METIN_FARKI_FR.md; French masters:
 * CONTROL/r45/R45_CGU_PROFESSIONNEL_FR_v8-2026-11-19.md and R45_CONDITIONS_STRUCTURES_FR_v8-2026-11-19.md):
 *  cgu-professionnel § 5  « votre nom » removed — ProUser has no name column (src/db/schema.ts: email, password_hash, role, status, structureId, notification
 *                         preferences, MFA); the list is exactly what the account holds; « vos créneaux » only once appointments are open for the structure.
 *  cgu-professionnel § 4  appointments are closed: conditional (« lorsqu'elle est ouverte pour votre structure ») and « (pas encore ouverts) » in the title;
 *                         the assistant sentence removed (no AI runs in Production: capability ai.processing is out of the AIPD, api/_utils/capabilities.js).
 *  conditions-structures  intro: structures do not receive appointment requests today, and a structure administrator accepts these conditions at the invited
 *                         sign-up (api/_utils/pro-terms.js) — the scope names the ADA Pro accounts; § 2, § 3 p1 and § 4 i1 / i5: appointments and the message
 *                         are closed — conditional. § 1 (directory: public listings carry their official source and verification date, api/lib/publicVisibility.js),
 *                         § 5, § 6, § 7 and the other items are true as written: unchanged.
 * Translations: the changed texts have their own keys (« title_v8 », « intro_v8 », « p1_v8 », « i1_v8 »… : titleKey / introKey / paraKeys / itemKeys); the v6
 * keys keep the v6 translations, which v6 and v7 still render.
 */
export const LEGAL_DRAFTS_V8 = 'v8-2026-11-19';
export const LEGAL_DRAFTS_V8_DOCUMENT_IDS = Object.freeze(['cgu-professionnel', 'conditions-structures', 'notice-confidentialite']);
/*
 * notice-confidentialite v8 (G4 notice, 19/11/2026; diff CONTROL/v2/V8_NOTICE_FARKI_FR.md, master CONTROL/r45/R45_NOTICE_CONFIDENTIALITE_FR_v8-2026-11-19.md).
 * v8 = v7 + exactly two changes; the citizen terms and the A-I / A-II variant stay at v7, v6 / v7 of the notice unchanged byte for byte.
 *  § 11 p3  « elle fournit votre nom » removed: ProUser has no name column (src/db/schema.ts: email, password_hash, role, status, structureId,
 *           notificationEmailEnabled / notificationPrefs, mfa_secret). The invitation (Invitation.email) is sent by a structure administrator or by the
 *           platform (api/_handlers/pro/invite.js: STRUCTURE_ADMIN or SUPERADMIN, authorizePlatformInvitation); the password is a one-way scrypt hash
 *           (api/_utils/password-hash.js); actions go to AuditLog (logProAudit, api/_utils/auth.js); the acceptance of cgu-professionnel (and
 *           conditions-structures for a STRUCTURE_ADMIN) is recorded « document@version » in ConsentLog, proof level CONTRACT_ACCEPTANCE
 *           (api/_utils/pro-terms.js) — not a GDPR consent.
 *  § 3 p3   (new) /droits (static view bundled at build time, no field, no request of its own: G3_RIGHTS_VIEW) and /orientation in the browser-only
 *           mode (VITE_ORIENTATION_BROWSER_ONLY=1: computed in the page, no answer sent, no storage: G4_ORIENTATION_BROWSER). What remains is the
 *           host's ordinary logs of page requests, already described: P1 (§ 3) and « Journaux techniques des prestataires » (§ 4) — Vercel runtime
 *           logs include static requests served from its cache (https://vercel.com/docs/logs/runtime, « Available log types », read 19/11/2026).
 */
export const LEGAL_DRAFTS_V8_PRO_ACCOUNT_PARAGRAPH = "Si un compte professionnel vous est ouvert, c'est sur invitation envoyée à votre adresse électronique professionnelle par un administrateur de votre structure ou par l'exploitant. Ce compte contient votre adresse électronique professionnelle, votre rôle, votre structure, votre mot de passe sous forme hachée (irréversible), le secret de votre double authentification, le journal de vos actions et vos préférences de notification. Votre acceptation des conditions d'utilisation des professionnels (et, pour un administrateur de structure, des conditions des structures) est enregistrée avec leur version dans le registre des consentements ; ce n'est pas un consentement au sens du RGPD. Les sections 3 à 8 s'appliquent aussi à vous.";
export const LEGAL_DRAFTS_V8_BROWSER_ONLY_PARAGRAPH = "La page publique « Explorer les droits par besoin » (/droits) et le questionnaire d'orientation (/orientation), lorsqu'il fonctionne entièrement dans votre navigateur, font leurs calculs dans votre navigateur : ils n'envoient aucune de vos réponses à AccesDirectAide et n'enregistrent rien, ni chez nous ni sur votre appareil. Seuls subsistent, comme pour toute page du site, les journaux techniques habituels de l'hébergeur sur les pages demandées (P1 ci-dessus ; durée en section 4, « Journaux techniques des prestataires »).";
/** v8 changes: document → { intro?: [text, key], sections: { section → { title?: [text, key], paras?: { index → [text, key] }, items?: { index → [text, key] } } } } */
export const LEGAL_DRAFTS_V8_CHANGES = Object.freeze({
  'cgu-professionnel': { sections: {
    appointments: {
      title: ['4. Rendez-vous (pas encore ouverts)', 'title_v8'],
      paras: {
        0: ["La prise de rendez-vous n'est pas encore ouverte. Lorsqu'elle est ouverte pour votre structure, vous confirmez, proposez un autre créneau ou refusez les demandes qui vous sont adressées, dans un délai raisonnable, et vous tenez vos créneaux à jour.", 'p1_v8'],
        1: ["La plateforme ne décide d'aucun droit : seul l'organisme compétent décide.", 'p2_v8'],
      },
    },
    data: { paras: {
      0: ["Pour votre compte, la plateforme traite votre adresse électronique professionnelle, votre rôle, votre structure, votre mot de passe sous forme hachée (irréversible), le secret de votre double authentification, le journal de vos actions et vos préférences de notification. Lorsque la prise de rendez-vous est ouverte pour votre structure, elle traite aussi vos créneaux. La notice de confidentialité décrit ces traitements, leurs bases légales proposées et leurs durées.", 'p1_v8'],
    } },
  } },
  'conditions-structures': {
    intro: ["Ces conditions décrivent les règles proposées aux structures (associations, services publics, établissements) qui figurent dans l'annuaire, dont l'équipe utilise des comptes ADA Pro ou qui recevront des demandes de rendez-vous lorsque cette fonction sera ouverte ; elle ne l'est pas encore. Aucune structure ne les a signées à ce jour.", 'intro_v8'],
    sections: {
      agreement: {
        title: ['2. Raccordement aux rendez-vous (pas encore ouvert)', 'title_v8'],
        paras: { 0: ["La prise de rendez-vous n'est pas encore ouverte. Lorsqu'elle le sera, une structure ne recevra des demandes de rendez-vous qu'après la signature d'une convention écrite avec l'exploitant, qui désignera un référent. Le raccordement sera gratuit : aucune somme ne sera versée par la structure ni à la structure.", 'p1_v8'] },
      },
      roles: { paras: {
        0: ["Lorsque la prise de rendez-vous sera ouverte, la structure sera responsable de son propre traitement pour ce qu'elle recevra (demandes, coordonnées, message accepté par la personne), dans ses dossiers et selon ses obligations.", 'p1_v8'],
      } },
      commitments: { items: {
        0: ['Lorsque la prise de rendez-vous sera ouverte : répondre aux demandes dans un délai raisonnable et tenir ses créneaux à jour.', 'i1_v8'],
        4: ["Lorsque le message joint à une demande sera ouvert : appliquer le retrait par une personne de son accord à ce message, c'est-à-dire effacer toute copie, ou la garder sous sa propre responsabilité en l'en informant.", 'i5_v8'],
      } },
    },
  },
  'notice-confidentialite': { sections: {
    purposes: { paras: {
      2: [LEGAL_DRAFTS_V8_BROWSER_ONLY_PARAGRAPH, 'p3_v8'],
    } },
    art14: { paras: {
      2: [LEGAL_DRAFTS_V8_PRO_ACCOUNT_PARAGRAPH, 'p3_v8'],
    } },
  } },
});
/**
 * @param {Record<number, string[]> | undefined} ch @param {string[] | undefined} list @param {Record<number, string> | undefined} keys
 * @returns {[string[] | undefined, Record<number, string> | undefined]}
 */
const applyV8 = (ch, list, keys) => (ch && list
  ? [[...list.map((x, i) => (ch[i] ? ch[i][0] : x)), ...Object.keys(ch).map(Number).filter((i) => i >= list.length).sort((a, b) => a - b).map((i) => ch[i][0])],
    { ...(keys || {}), ...Object.fromEntries(Object.entries(ch).map(([i, a]) => [Number(i), a[1]])) }]
  : [list, keys]);   // an index at or past the end of the list appends a new text (notice v8: § 3 p3)
/** @param {DraftDocument} d @returns {DraftDocument} */
const toV8 = (d) => {
  const c = /** @type {any} */ (LEGAL_DRAFTS_V8_CHANGES)[d.id];
  return { ...d, version: LEGAL_DRAFTS_V8, ...(c.intro ? { intro: c.intro[0], introKey: c.intro[1] } : {}), sections: d.sections.map((s) => {
    const sc = c.sections[s.id];
    if (!sc) return s;
    const [paras, paraKeys] = applyV8(sc.paras, s.paras, s.paraKeys);
    const [items, itemKeys] = applyV8(sc.items, s.items, s.itemKeys);
    return { ...s, ...(sc.title ? { title: sc.title[0], titleKey: sc.title[1] } : {}), ...(paras ? { paras, paraKeys } : {}), ...(items ? { items, itemKeys } : {}) };
  }) };
};
/** @type {DraftDocument[]} the two professional documents and the privacy notice */
export const LEGAL_DRAFT_DOCUMENTS_V8 = LEGAL_DRAFT_DOCUMENTS_V7.filter((d) => LEGAL_DRAFTS_V8_DOCUMENT_IDS.includes(d.id)).map(toV8);

/*
 * v9-2026-11-19 — G8 (19/11/2026): the privacy notice that must be in force before ADA Pro opens to a pilot structure (surfaces admin,accounts,pro; NO
 * capability open; no data about the people a structure accompanies). v9 exists for the privacy notice ONLY (LEGAL_DRAFTS_V9_DOCUMENT_IDS): the citizen
 * terms and the A-I / A-II variant stay v7, the professional terms and the structure conditions stay v8; v6 / v7 / v8 of the notice unchanged byte for byte.
 * Diff: CONTROL/v2/V9_NOTICE_FARKI_FR.md; master CONTROL/r45/R45_NOTICE_CONFIDENTIALITE_FR_v9-2026-11-19.md. Why: v8 § 3 bis lists P4p (professional accounts)
 * among the functions « pas en service », § 2 says the notice covers personal accounts only, § 4 gives no retention for a professional account, § 8 offers
 * self-service rights that ADA Pro does not have, and § 11 p3_v8 sends the professional to §§ 3–8 as if they applied unchanged. Code facts per text:
 *  § 2 p1_v9     the narrow opening: api/_utils/capabilities.js (pro.account / pro.structure_admin, aipd in, no HDS) — referrals, cases, dossiers,
 *                appointments, messages behind closed capabilities / surfaces (tests/integration/g8-pro-pilot-onboarding-db.test.js: every such route 503).
 *  § 3 p4p_v9    (moved from § 3 bis, basis no longer « proposée »): invitation api/_handlers/pro/invite.js; MFA mandatory in Production
 *                (proMfaRequired, api/_utils/auth.js); team / invitations / structure record proposals / reports (ROUTE_CAPABILITIES pro.structure_admin);
 *                display name and job title optional (api/_services/pro-public-profile.js); notifications (api/_services/pro-notifications.js, e.g.
 *                structure-proposals.js); journal logProAudit → AuditLog. The acceptance of cgu-professionnel is recorded (api/_utils/pro-terms.js).
 *  § 3 bis       P4p removed (it is now in § 3); P4 (display of professionals' names for a booking) stays: appointments are closed.
 *  § 4 proAccount_v9  ProUser columns (src/db/schema.ts) + ProProfile.displayName / jobTitle; departure = disable (api/_handlers/pro/team.js, sessions end);
 *                PRO_USER_DISABLED_DAYS = 365 in the APPROVED policy (api/_services/retention-policy.js) but the purge step disabledProUsersReport is
 *                kind « report » (api/_handlers/cron/gdpr-purge.js): « pas encore automatisé », done by the operator with ERASE_PRO_ACCOUNT
 *                (api/_services/pro-account-admin.js: only an already disabled account; address, password hash, factor, preferences, public profile,
 *                notifications, invitations erased / anonymised; the row keeps id, role, structure); closure of the structure's space: same erasure for
 *                every member (api/_services/org-closure.js, incl. redeemed invitations since f661851). Proof of the terms acceptance: ConsentLog
 *                subject PRO_USER (id + document@version, no address) — NO purge step covers it (CONSENT_AFTER_ERASURE_DAYS only for CITIZEN_USER rows,
 *                anchored on a citizen DSRRequest): « 12 mois », the citizen figure, is an OWNER DECISION and « pas encore automatisée ».
 *  § 4 proLinks_v9    invitation 7 days single use, only its hash stored (invite.js, api/_utils/invite-token.js); MFA activation link 72 h
 *                (mfa-invitation.js); password reset 1 hour in KV = Upstash (forgot-password.js, key « reset:pro:<sha256> », ex 3600);
 *                INVITATION_GRACE_DAYS = 30 (step deletedInvitationsCount NOT among approvedSteps: not automated); session 12 h at most
 *                (PRO_SESSION_MAX_AGE_SECONDS); LOGIN_PRO 5 per 15 min per IP and per address (rateLimit.js, address keyed-hashed).
 *  § 4 proLogs_v9     PRO_NOTIFICATION_DAYS = 180 and AUDIT_LOG_DAYS = 365, steps not approved (not automated); logProAudit stores the IP (AuditLog.ip)
 *                and never the address (R47); the Mailjet contact deletion (api/_services/mail-contact-erasure.js) is NOT called by pro-account-admin.js
 *                nor org-closure.js — said as such.
 *  § 4 i14_v9    « notifications des professionnels » no longer « pas encore ouvertes » (in-app notices exist: proLogs_v9); orientations named instead.
 *  § 5 pro_v9    the structure administrator sees and exports the team (email, role, status, notification preferences) and the structure journal
 *                (exportOrganization, api/_services/structure-proposals.js); display name / title: not published (the professional search endpoint is in no surface list and booking is closed).
 *  § 6 i3_v9 / i4_v9  Upstash also holds the pro reset links (1 h); Mailjet also sends the invitations and notices of professional accounts.
 *  § 8 pro_v9    no self-service export / erasure in ADA Pro: by writing; self-service of display name, title (pro-public-profile.js) and
 *                notification preferences (setPreferences, pro-notifications.js).
 *  § 11 p3_v9    p3_v8 + display name / job title + which sections carry the professional rules.
 * Translations: every changed or new text has its own « …_v9 » key; inserted / removed list entries keep the keys of the other entries (explicit keys).
 */
export const LEGAL_DRAFTS_V9 = 'v9-2026-11-19';
export const LEGAL_DRAFTS_V9_DOCUMENT_IDS = Object.freeze(['notice-confidentialite']);
export const LEGAL_DRAFTS_V9_STATUS_PARAGRAPH = "Cette notice décrit les traitements des comptes personnels (section 3) et des comptes professionnels ADA Pro (section 3, P4p, et section 11). Dans ADA Pro, seules sont ouvertes les fonctions de compte, d'équipe et de fiche de la structure (avec son journal et ses statistiques) : les fonctions qui traiteraient des informations sur les personnes accompagnées sont fermées. Les rendez-vous, les messages, les rappels, les orientations entre professionnels et le partage de dossiers ne sont pas encore ouverts : leurs bases légales sont indiquées à titre de proposition (section 3 bis) et seront confirmées avant leur ouverture.";
export const LEGAL_DRAFTS_V9_P4P = "P4p — Comptes professionnels ADA Pro (création sur invitation, connexion avec double authentification obligatoire, gestion de l'équipe et des invitations par l'administrateur de la structure, propositions de mise à jour de la fiche de la structure, nom affiché et fonction facultatifs, notifications et e-mails de service, journal des actions) : exécution des conditions d'utilisation des professionnels acceptées à l'inscription (art. 6, 1, b) ; sécurité des comptes et journal des actions : intérêt légitime de l'exploitant et de la structure à protéger les accès (art. 6, 1, f).";
export const LEGAL_DRAFTS_V9_PRO_ACCOUNT_RETENTION = "Compte professionnel ADA Pro (adresse électronique professionnelle, rôle, structure, mot de passe sous forme hachée, secret de double authentification, préférences de notification et, si vous les indiquez, nom affiché et fonction) : tant que vous êtes membre de l'équipe de votre structure. Lorsque vous la quittez, l'administrateur de votre structure, ou l'exploitant, désactive le compte : vos sessions prennent fin aussitôt. Un compte désactivé est gardé 12 mois au plus, pour permettre sa réactivation et la preuve des actions, puis effacé ; cet effacement n'est pas encore automatisé : l'exploitant le fait depuis sa console d'administration. Vous pouvez demander l'effacement plus tôt en écrivant à {{contact}}. L'effacement supprime votre adresse, votre mot de passe, votre double authentification, vos préférences, votre nom affiché et votre fonction, vos notifications et votre adresse dans les invitations qui vous ont été envoyées ; le compte ne garde que son identifiant technique, son rôle et sa structure, auxquels renvoient les journaux. Lorsque l'espace de votre structure est fermé, les comptes de son équipe sont effacés de la même façon. La preuve de votre acceptation des conditions des professionnels (identifiant du compte, document, version et date, sans votre adresse) est gardée 12 mois après l'effacement ; cette suppression n'est pas encore automatisée.";
export const LEGAL_DRAFTS_V9_PRO_LINKS_RETENTION = "Compte professionnel — invitations, liens et sessions : l'invitation est valable 7 jours et une seule fois, le lien d'activation de la double authentification 72 heures, le lien de réinitialisation du mot de passe 1 heure (il est gardé chez Upstash, à Francfort, pendant cette heure). D'un lien d'invitation, nous ne gardons qu'une empreinte, avec l'adresse invitée et le rôle ; une invitation expirée est supprimée 30 jours après son expiration — cette suppression n'est pas encore automatisée — et elle est dans tous les cas effacée ou anonymisée avec votre compte. Session de connexion : 12 heures au plus. Au-delà de 5 tentatives de connexion en 15 minutes depuis la même adresse IP ou pour la même adresse électronique, les tentatives suivantes sont refusées pendant 15 minutes au plus.";
export const LEGAL_DRAFTS_V9_PRO_LOGS_RETENTION = "Compte professionnel — notifications, journal et e-mails : les notifications affichées dans ADA Pro sont gardées 180 jours ; le journal de vos actions (date, action, structure, adresse IP de connexion ; sans votre adresse électronique) suit la règle des journaux d'administration et de sécurité ci-dessous (12 mois). Ces suppressions ne sont pas encore automatisées. Les e-mails qui vous sont envoyés (invitation, mot de passe, avis) suivent la règle « E-mails de service » ci-dessous ; toutefois, la demande de suppression de l'adresse chez Mailjet n'est pas encore faite pour un compte professionnel : l'adresse enregistrée chez Mailjet lors de ces envois peut y rester selon la règle « Journaux techniques des prestataires ».";
export const LEGAL_DRAFTS_V9_PRO_RECIPIENTS = "Pour un compte professionnel, les administrateurs de votre structure voient aussi votre adresse professionnelle, votre rôle, l'état de votre compte, vos préférences de notification et le journal des actions de la structure, et peuvent les exporter (export des données de la structure). Votre nom affiché et votre fonction, si vous les indiquez, ne sont pas publiés sur le site public.";
export const LEGAL_DRAFTS_V9_PRO_RIGHTS = "Pour un compte professionnel, ces fonctions de libre-service n'existent pas : écrivez à {{contact}} pour accéder à vos données, en obtenir une copie, les faire corriger ou effacer, ou en demander la limitation. Dans ADA Pro, vous pouvez vous-même modifier votre nom affiché, votre fonction et vos préférences de notification.";
export const LEGAL_DRAFTS_V9_PRO_ACCOUNT_PARAGRAPH = "Si un compte professionnel vous est ouvert, c'est sur invitation envoyée à votre adresse électronique professionnelle par un administrateur de votre structure ou par l'exploitant. Ce compte contient votre adresse électronique professionnelle, votre rôle, votre structure, votre mot de passe sous forme hachée (irréversible), le secret de votre double authentification, le journal de vos actions et vos préférences de notification, ainsi que, si vous les indiquez, votre nom affiché et votre fonction. Votre acceptation des conditions d'utilisation des professionnels (et, pour un administrateur de structure, des conditions des structures) est enregistrée avec leur version dans le registre des consentements ; ce n'est pas un consentement au sens du RGPD. Les sections 3 à 8 s'appliquent aussi à vous, avec les règles propres aux comptes professionnels qu'elles indiquent : finalité et base en section 3 (P4p), durées en section 4, destinataires en section 5, exercice de vos droits en section 8.";
/**
 * v9 changes (notice-confidentialite only): section → { title?: [text, key], paras? / items?: { replace?: { index → [text, key] },
 * insertAfter?: { index → [[text, key], …] }, remove?: index[] } } — indexes are those of the v8 list.
 */
export const LEGAL_DRAFTS_V9_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    status: { paras: { replace: { 0: [LEGAL_DRAFTS_V9_STATUS_PARAGRAPH, 'p1_v9'] } } },
    purposes: { title: ['3. Finalités et bases légales des comptes personnels et professionnels', 'title_v9'], items: { insertAfter: { 3: [[LEGAL_DRAFTS_V9_P4P, 'p4p_v9']] } } },
    'purposes-later': { items: { remove: [1] } },
    retention: { items: {
      insertAfter: { 0: [[LEGAL_DRAFTS_V9_PRO_ACCOUNT_RETENTION, 'proAccount_v9'], [LEGAL_DRAFTS_V9_PRO_LINKS_RETENTION, 'proLinks_v9'], [LEGAL_DRAFTS_V9_PRO_LOGS_RETENTION, 'proLogs_v9']] },
      replace: { 13: ["Fonctions pas encore ouvertes (notamment rendez-vous, message facultatif, orientations entre professionnels, assistant, membres du foyer, historique de consultation, favoris, suivi des démarches) : leurs durées seront annoncées dans cette notice avant leur ouverture. Pour les rendez-vous confirmés, tenus ou manqués, la durée envisagée est de 1 an après la date du rendez-vous, puis anonymisation.", 'i14_v9'] },
    } },
    recipients: { paras: { insertAfter: { 0: [[LEGAL_DRAFTS_V9_PRO_RECIPIENTS, 'pro_v9']] } } },
    processors: { items: { replace: {
      2: ["Upstash, Inc. : compteurs de sécurité et limitation du nombre de requêtes, à Francfort. Upstash garde aussi, à Francfort, les traces d'effacement (section 4) et, pendant 1 heure, les liens de réinitialisation du mot de passe des comptes professionnels.", 'i3_v9'],
      3: ["Mailjet (groupe Sinch) : envoi des e-mails de service (vérification de l'adresse, mot de passe, avis du compte, invitations et avis des comptes professionnels) ; données hébergées par Google Cloud à Francfort (Allemagne) et Saint-Ghislain (Belgique).", 'i4_v9'],
    } } },
    rights: { paras: { insertAfter: { 0: [[LEGAL_DRAFTS_V9_PRO_RIGHTS, 'pro_v9']] } } },
    art14: { paras: { replace: { 2: [LEGAL_DRAFTS_V9_PRO_ACCOUNT_PARAGRAPH, 'p3_v9'] } } },
  } },
});
/**
 * applies one v9 list change; every entry of the result gets an explicit key (the v8 key of a kept entry, so an insertion or a removal never shifts a
 * translation onto another text)
 * @param {any} ch @param {string[] | undefined} list @param {Record<number, string> | undefined} keys @param {'i' | 'p'} prefix
 * @returns {[string[] | undefined, Record<number, string> | undefined]}
 */
const applyV9 = (ch, list, keys, prefix) => {
  if (!ch || !list) return [list, keys];
  /** @type {Array<[string, string]>} */ const out = [];
  list.forEach((x, i) => {
    if (!(ch.remove || []).includes(i)) out.push(ch.replace?.[i] ? [ch.replace[i][0], ch.replace[i][1]] : [x, keys?.[i] || `${prefix}${i + 1}`]);
    for (const [t, k] of ch.insertAfter?.[i] || []) out.push([t, k]);
  });
  return [out.map((e) => e[0]), Object.fromEntries(out.map((e, i) => [i, e[1]]))];
};
/** @param {DraftDocument} d @returns {DraftDocument} */
const toV9 = (d) => {
  const c = /** @type {any} */ (LEGAL_DRAFTS_V9_CHANGES)[d.id];
  return { ...d, version: LEGAL_DRAFTS_V9, sections: d.sections.map((s) => {
    const sc = c.sections[s.id];
    if (!sc) return s;
    const [paras, paraKeys] = applyV9(sc.paras, s.paras, s.paraKeys, 'p');
    const [items, itemKeys] = applyV9(sc.items, s.items, s.itemKeys, 'i');
    return { ...s, ...(sc.title ? { title: sc.title[0], titleKey: sc.title[1] } : {}), ...(paras ? { paras, paraKeys } : {}), ...(items ? { items, itemKeys } : {}) };
  }) };
};
/** @type {DraftDocument[]} the privacy notice only */
export const LEGAL_DRAFT_DOCUMENTS_V9 = LEGAL_DRAFT_DOCUMENTS_V8.filter((d) => LEGAL_DRAFTS_V9_DOCUMENT_IDS.includes(d.id)).map(toV9);

/*
 * cgu-professionnel v9-2026-11-22 — G14 (22/11/2026; owner approved notice-confidentialite v9-2026-11-19 on 22/11/2026 with « pro kabul kanıtı 12 ay » and
 * « devre dışı pro hesapları 12 ay sonra elle silinecek », and asked for this draft; owner sheet CONTROL/master/G14_CGU_PRO_V9_ONAY_TR.md, master
 * CONTROL/r45/R45_CGU_PROFESSIONNEL_FR_v9-2026-11-22.md). v9-2026-11-22 exists for the professional terms ONLY (LEGAL_DRAFTS_V9_PRO_DOCUMENT_IDS): the
 * structure conditions stay v8, the notice v9-2026-11-19, the citizen terms v7; v6 / v7 / v8 of cgu-professionnel unchanged byte for byte. NOT approved.
 * v9 = v8 with the sentences that become false when the `pro` surface opens corrected, the two owner retention decisions, and nothing else:
 *  intro_v9 / § 2 i1_v9  « créé(e) sur / à l'invitation de votre structure » — the FIRST administrator of a pilot structure (and the successor of a sole
 *                administrator) is invited by the platform (SUPERADMIN, api/_services/platform-invitation.js, api/_handlers/pro/invite.js; runbook G8 § 5
 *                step 4, § 6.2). Same wording as the notice v9 § 11 p3.
 *  § 4 p3_v9     (new) video only « si la visioconférence est activée »: capability `video` closed and out of the AIPD (api/_utils/capabilities.js),
 *                VIDEO_PROVIDER off by default. No provider named (8x8 JaaS has no DPA yet) and no promise: a reference to the notice (whose § 2 / § 4
 *                already say functions not open yet are described there before opening).
 *  § 5 p1_v9     « bases légales proposées » — the notice v9 § 3 P4p gives the bases as decided: art. 6, 1, b (these terms) and art. 6, 1, f (account
 *                security, journal). + display name and job title, optional (ProProfile, api/_services/pro-public-profile.js), as in the notice v9.
 *  § 7 p1_v9     « Vous et votre structure en êtes informés » — neither DISABLE_PRO_ACCOUNT (api/_services/pro-account-admin.js) nor the team screen
 *                (api/_handlers/pro/team.js, USER_DISABLED) sends any notice to the person: a neutral, true statement, no new commitment (owner condition
 *                22/11/2026: no obligation beyond his existing approvals).
 *  § 7 p2_v9     (new) owner decisions 22/11/2026, word for word the notice v9 § 4 proAccount_v9: disabled account 12 months at most, then erased by the
 *                operator (ERASE_PRO_ACCOUNT; purge step disabledProUsersReport is a report only: « pas encore automatisé »); closure of the structure's
 *                space erases the team the same way (api/_services/org-closure.js); proof of acceptance (ConsentLog PRO_USER, id + document@version, no
 *                address; api/_utils/pro-terms.js) 12 months after the erasure, no purge step: « pas encore automatisée ».
 * The sole-administrator rule (api/_services/sole-admin.js) governs ADA's own « propose, then confirm » reviews; the professional terms name no review rule:
 * nothing to change. Acceptance recording is unchanged: Production records the APPROVED version only (proTermsReference).
 * Translations: every changed or new text has its own « …_v9 » key (explicit keys, as for the notice v9).
 */
export const LEGAL_DRAFTS_V9_PRO = 'v9-2026-11-22';
export const LEGAL_DRAFTS_V9_PRO_DOCUMENT_IDS = Object.freeze(['cgu-professionnel']);
export const LEGAL_DRAFTS_CGU_PRO_V9_INTRO = "Ces conditions s'appliquent aux professionnels qui utilisent un compte ADA Pro, créé sur invitation d'un administrateur de leur structure ou de l'exploitant.";
export const LEGAL_DRAFTS_CGU_PRO_V9_INVITATION = "Le compte est créé sur invitation envoyée à votre adresse électronique professionnelle par un administrateur de votre structure ou par l'exploitant (par exemple pour le premier administrateur d'une structure). Il est personnel : ne le partagez pas.";
export const LEGAL_DRAFTS_CGU_PRO_V9_VIDEO = "Si la visioconférence est activée pour votre structure (elle ne l'est pas à ce jour), son traitement et son prestataire sont décrits dans la notice de confidentialité.";
export const LEGAL_DRAFTS_CGU_PRO_V9_DATA = "Pour votre compte, la plateforme traite votre adresse électronique professionnelle, votre rôle, votre structure, votre mot de passe sous forme hachée (irréversible), le secret de votre double authentification, le journal de vos actions et vos préférences de notification, ainsi que, si vous les indiquez, votre nom affiché et votre fonction. Lorsque la prise de rendez-vous est ouverte pour votre structure, elle traite aussi vos créneaux. Ces traitements reposent sur l'exécution des présentes conditions (article 6, 1, b du RGPD) et, pour la sécurité des comptes et le journal des actions, sur l'intérêt légitime de l'exploitant et de votre structure à protéger les accès (article 6, 1, f). La notice de confidentialité les décrit (section 3, P4p), avec leurs durées (section 4) et la façon d'exercer vos droits (section 8).";
export const LEGAL_DRAFTS_CGU_PRO_V9_SUSPENSION = "En cas d'usage contraire à ces conditions ou d'incident de sécurité, l'administrateur de votre structure ou l'exploitant peut désactiver votre compte : vos sessions prennent fin aussitôt. Aucun avis automatique ne vous est envoyé lorsque votre compte est désactivé.";
export const LEGAL_DRAFTS_CGU_PRO_V9_RETENTION = "Un compte désactivé est gardé 12 mois au plus, pour permettre sa réactivation et la preuve des actions, puis effacé par l'exploitant ; cet effacement n'est pas encore automatisé. Vous pouvez demander l'effacement plus tôt en écrivant à {{contact}}. Lorsque l'espace de votre structure est fermé, les comptes de son équipe sont effacés de la même façon. La preuve de votre acceptation de ces conditions (identifiant du compte, document, version et date, sans votre adresse) est gardée 12 mois après l'effacement ; cette suppression n'est pas encore automatisée.";
/** the v8 sentences v9 corrects (kept here for the tests and the owner sheet; v8 itself is unchanged) */
export const LEGAL_DRAFTS_CGU_PRO_V9_REPLACED = Object.freeze([
  "Le compte est créé sur invitation de votre structure.",
  'leurs bases légales proposées',
  'Vous et votre structure en êtes informés',
]);
/** v9 changes (cgu-professionnel only): same shape as LEGAL_DRAFTS_V9_CHANGES (indexes are those of the v8 list) */
export const LEGAL_DRAFTS_CGU_PRO_V9_CHANGES = Object.freeze({
  'cgu-professionnel': { intro: [LEGAL_DRAFTS_CGU_PRO_V9_INTRO, 'intro_v9'], sections: {
    account: { items: { replace: { 0: [LEGAL_DRAFTS_CGU_PRO_V9_INVITATION, 'i1_v9'] } } },
    appointments: { paras: { insertAfter: { 1: [[LEGAL_DRAFTS_CGU_PRO_V9_VIDEO, 'p3_v9']] } } },
    data: { paras: { replace: { 0: [LEGAL_DRAFTS_CGU_PRO_V9_DATA, 'p1_v9'] } } },
    end: { paras: { replace: { 0: [LEGAL_DRAFTS_CGU_PRO_V9_SUSPENSION, 'p1_v9'] }, insertAfter: { 0: [[LEGAL_DRAFTS_CGU_PRO_V9_RETENTION, 'p2_v9']] } } },
  } },
});
/** @param {DraftDocument} d @returns {DraftDocument} */
const toV9Pro = (d) => {
  const c = /** @type {any} */ (LEGAL_DRAFTS_CGU_PRO_V9_CHANGES)[d.id];
  return { ...d, version: LEGAL_DRAFTS_V9_PRO, ...(c.intro ? { intro: c.intro[0], introKey: c.intro[1] } : {}), sections: d.sections.map((s) => {
    const sc = c.sections[s.id];
    if (!sc) return s;
    const [paras, paraKeys] = applyV9(sc.paras, s.paras, s.paraKeys, 'p');
    const [items, itemKeys] = applyV9(sc.items, s.items, s.itemKeys, 'i');
    return { ...s, ...(paras ? { paras, paraKeys } : {}), ...(items ? { items, itemKeys } : {}) };
  }) };
};
/** @type {DraftDocument[]} the professional terms only */
export const LEGAL_DRAFT_DOCUMENTS_V9_PRO = LEGAL_DRAFT_DOCUMENTS_V8.filter((d) => LEGAL_DRAFTS_V9_PRO_DOCUMENT_IDS.includes(d.id)).map(toV9Pro);

/*
 * v10-2026-11-22 / v11-2026-11-22 — G14 (22/11/2026): Mon Parcours, LIMITED version (owner batch approval « G14 toplu onay », point 2, 22/11/2026; masters:
 * CONTROL/master/completion/G14_MON_PARCOURS_NOTICE_CGU_V10_FR.md). Mon Parcours opens BEFORE ADA Pro (K8 has no date) and the notice must never describe
 * ADA Pro as open while it is closed, so the Mon Parcours texts exist on two bases:
 *  v10  cgu-citoyen            = v7 (in force) + one item in § 5 « Votre compte » (account.parcours_v10): declarative, no free text, deletion.
 *       notice-confidentialite = v8 (in force in Production since G4) + three texts: § 3 item P17 (purposes.p17_v10), § 4 item « Mon Parcours »
 *                                (retention.parcours_v10: 24 months after closure, notice 30 days before, backups up to 35 days, possible reappearance after a
 *                                restore), § 4 « functions not open yet » without « suivi des démarches » (retention.i14_v10, from the v8 list).
 *       → put in force at the Mon Parcours opening.
 *  v11  notice-confidentialite = v9 (approved by the owner on 22/11/2026 for the ADA Pro opening) + the SAME three texts (retention.i14_v11 from the v9 list).
 *       APPROVED FOR ACTIVATION AT THE ADA PRO (K8) OPENING ONLY (LEGAL_DRAFTS_V11_ACTIVATION); a draft until VITE_LEGAL_DOCS_APPROVED_VERSION names it.
 * Every earlier version unchanged byte for byte. Translations: the « …_v10 » / « …_v11 » keys of src/i18n/locales/<lang>/legaldraft.json.
 */
export const LEGAL_DRAFTS_V10 = 'v10-2026-11-22';
export const LEGAL_DRAFTS_V10_DOCUMENT_IDS = Object.freeze(['cgu-citoyen', 'notice-confidentialite']);
export const LEGAL_DRAFTS_V11 = 'v11-2026-11-22';
export const LEGAL_DRAFTS_V11_DOCUMENT_IDS = Object.freeze(['notice-confidentialite']);
/** v11 is approved (owner, 22/11/2026) but goes into force only with the ADA Pro opening (K8): it carries the v9 texts on professional accounts */
export const LEGAL_DRAFTS_V11_ACTIVATION = 'APPROVED_FOR_ACTIVATION_AT_K8 — approuvée le 22/11/2026, à mettre en vigueur seulement à l’ouverture d’ADA Pro (K8)';
export const LEGAL_DRAFTS_V10_P17 = "P17 — Mon Parcours, le suivi personnel de vos démarches (une démarche choisie dans une liste fermée de démarches courantes, un lieu public publié si vous le choisissez, l'état que vous indiquez, une échéance avec la fiche officielle qui s'y rapporte, l'historique des changements sans texte) : exécution des conditions d'utilisation (art. 6, 1, b). Mon Parcours n'enregistre aucun texte libre et ne propose aucune démarche liée à la santé, au handicap, à la vie sexuelle, à une infraction ou une procédure pénale, au droit au séjour, à des violences subies, à la protection de l'enfance, à une mesure de protection juridique ou à une situation de grande précarité. Vos étapes ne sont visibles que par vous : aucune structure, aucun professionnel, aucune personne de confiance et aucun administrateur ne les voit dans le service. Les rappels d'échéance se font seulement dans les notifications de Mon Espace, jamais par e-mail ni par SMS pour le moment.";
export const LEGAL_DRAFTS_V10_PARCOURS_RETENTION = "Mon Parcours : une étape en cours est gardée tant que vous la gardez ; vous pouvez la supprimer à tout moment. Une étape terminée ou abandonnée est effacée, avec son historique, 24 mois après sa clôture ; un avis vous prévient dans Mon Espace 30 jours avant, et vous pouvez télécharger vos données à tout moment. Une étape effacée peut subsister jusqu'à 35 jours dans les copies de sauvegarde (« Historique de restauration » ci-dessous) ; si une restauration avait lieu pendant ce délai, une étape que vous aviez supprimée pourrait réapparaître : vous en seriez prévenu et pourriez la supprimer à nouveau.";
/** v10 (from v8): the v8 list without « suivi des démarches » */
export const LEGAL_DRAFTS_V10_NOT_OPEN = "Fonctions pas encore ouvertes (notamment rendez-vous, message facultatif, notifications des professionnels, assistant, membres du foyer, historique de consultation, favoris) : leurs durées seront annoncées dans cette notice avant leur ouverture. Pour les rendez-vous confirmés, tenus ou manqués, la durée envisagée est de 1 an après la date du rendez-vous, puis anonymisation.";
/** v11 (from v9): the v9 list without « suivi des démarches » */
export const LEGAL_DRAFTS_V11_NOT_OPEN = "Fonctions pas encore ouvertes (notamment rendez-vous, message facultatif, orientations entre professionnels, assistant, membres du foyer, historique de consultation, favoris) : leurs durées seront annoncées dans cette notice avant leur ouverture. Pour les rendez-vous confirmés, tenus ou manqués, la durée envisagée est de 1 an après la date du rendez-vous, puis anonymisation.";
export const LEGAL_DRAFTS_V10_CGU_PARCOURS = "Mon Parcours : vous pouvez y suivre vous-même des démarches choisies dans une liste proposée par le service, avec, si vous le souhaitez, un lieu public et une échéance. Ce que vous y indiquez est déclaratif : ce n'est ni une demande, ni un dépôt, ni la preuve d'une démarche, et cela n'engage ni AccesDirectAide ni aucun organisme ; seul l'organisme compétent décide. Mon Parcours n'accepte aucun texte libre. Vous pouvez supprimer une étape à tout moment ; une étape terminée est effacée 24 mois après sa clôture.";
/** changes in the v9 change format; indexes = those of the base document (cgu-citoyen v7, notice v8 for v10, notice v9 for v11) */
export const LEGAL_DRAFTS_V10_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    purposes: { items: { insertAfter: { 9: [[LEGAL_DRAFTS_V10_P17, 'p17_v10']] } } },
    retention: { items: { insertAfter: { 12: [[LEGAL_DRAFTS_V10_PARCOURS_RETENTION, 'parcours_v10']] }, replace: { 13: [LEGAL_DRAFTS_V10_NOT_OPEN, 'i14_v10'] } } },
  } },
  'cgu-citoyen': { sections: {
    account: { items: { insertAfter: { 0: [[LEGAL_DRAFTS_V10_CGU_PARCOURS, 'parcours_v10']] } } },
  } },
});
export const LEGAL_DRAFTS_V11_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    purposes: { items: { insertAfter: { 10: [[LEGAL_DRAFTS_V10_P17, 'p17_v10']] } } },
    retention: { items: { insertAfter: { 15: [[LEGAL_DRAFTS_V10_PARCOURS_RETENTION, 'parcours_v10']] }, replace: { 16: [LEGAL_DRAFTS_V11_NOT_OPEN, 'i14_v11'] } } },
  } },
});
/** @param {any} changes @param {string} version @returns {(d: DraftDocument) => DraftDocument} */
const withChanges = (changes, version) => (d) => {
  const c = changes[d.id];
  return { ...d, version, sections: d.sections.map((s) => {
    const sc = c.sections[s.id];
    if (!sc) return s;
    const [paras, paraKeys] = applyV9(sc.paras, s.paras, s.paraKeys, 'p');
    const [items, itemKeys] = applyV9(sc.items, s.items, s.itemKeys, 'i');
    return { ...s, ...(paras ? { paras, paraKeys } : {}), ...(items ? { items, itemKeys } : {}) };
  }) };
};
/** @param {DraftDocument[]} set @param {string} id @returns {DraftDocument} */
const docOf = (set, id) => /** @type {DraftDocument} */ (set.find((d) => d.id === id));
/** @type {DraftDocument[]} the citizen terms (from v7) and the privacy notice (from v8, the version in force) — Mon Parcours opening */
export const LEGAL_DRAFT_DOCUMENTS_V10 = [
  withChanges(LEGAL_DRAFTS_V10_CHANGES, LEGAL_DRAFTS_V10)(docOf(LEGAL_DRAFT_DOCUMENTS_V7, 'cgu-citoyen')),
  withChanges(LEGAL_DRAFTS_V10_CHANGES, LEGAL_DRAFTS_V10)(docOf(LEGAL_DRAFT_DOCUMENTS_V8, 'notice-confidentialite')),
];
/** @type {DraftDocument[]} the privacy notice (from v9) — to be put in force at the ADA Pro (K8) opening only */
export const LEGAL_DRAFT_DOCUMENTS_V11 = [withChanges(LEGAL_DRAFTS_V11_CHANGES, LEGAL_DRAFTS_V11)(docOf(LEGAL_DRAFT_DOCUMENTS_V9, 'notice-confidentialite'))];

/*
 * v12-2026-11-23 / v13-2026-11-23 — G14 (23/11/2026): the expansion capabilities X04 (Académie, events), X02 (testimonials) and X01 (community stories),
 * with the « signalements et décisions » block (DSA notice and action, statement of reasons, internal complaint, repeated misuse), to open right after
 * Mon Parcours. Master: CONTROL/master/completion/G14_LEGAL_V12_V13_FR.md, from G14_EXPANSION_NOTICE_CGU_FR.md (written as a diff on notice v9; here
 * carried on the v10 / v11 bases) and the code of the expansion (api/_services/academy-events.js, testimonials.js, community-stories.js,
 * moderation-dsa.js, gdpr-purge-expansion-steps.js, retention-policy.js G14 durations). NOT X05 (job listings: needs the `pro` surface) and NOT X03
 * (entraide: closed until its dedicated AIPD). The owner is the sole named moderator (owner, 23/11/2026): the texts say « le responsable du traitement /
 * l'exploitant, qui assure lui-même la modération », without his name. APPROVED by the owner on 23/11/2026 (verbatim: CONTROL/master/
 * G14_OWNER_LEGAL_APPROVAL_2026-11-23.md; OWNER_VALIDATED — the controller's own approval, not a lawyer's or an expert's review): cgu-citoyen v12,
 * notice v12 and v13, cgu-professionnel v10, conditions-structures v9; the « à valider » points decided as proposed (P18 / P19 / P20: legitimate
 * interest, art. 6, 1, f; social referrals: 12 months after closure; Cloudflare DPA v6.4 accepted online).
 *  v12  cgu-citoyen            = v10 + § « 7 bis. Contenus que vous publiez » (new section `publishing`, ten items) + one paragraph in § 8.
 *       notice-confidentialite = v10 (Mon Parcours, from v8: no ADA Pro text) + § 2 one paragraph, new § « 3 ter » (`participation`), § 4 five items,
 *                                § 5 one paragraph, § 6 Mailjet item (moderation e-mails), § 8 one paragraph, new § « 13 » (`moderation`).
 *       → put in force at the X04 / X01 / X02 opening (with cgu-professionnel@v8 and conditions-structures@v8 unchanged).
 *  v13  notice-confidentialite = v11 (ADA Pro, from v9) + the SAME expansion texts (Mailjet item from the v9 wording) + the ADA Pro opening texts
 *       (owner decision 23/11/2026: no pilot structure, public sign-up verified by the operator, appointments, 8x8 JaaS video, Outlook free / busy):
 *       § 2 p1_v13, § 3 P4p_v13 + P4 / P5 / P7 moved word for word from § 3 bis + P11 without « (désactivé) », § 4 appointments / Outlook / not-open list,
 *       § 5 p2_v13, § 6 Microsoft / 8x8 items and video paragraph, § 7 video paragraph, § 9 booking (the structure receives neither name, e-mail nor
 *       phone: rdv.js), § 11 p3_v13 (sign-up). Approved for activation at the ADA Pro opening (LEGAL_DRAFTS_V13_ACTIVATION), with
 *       cgu-professionnel v10-2026-11-23 and conditions-structures v9-2026-11-23 (below).
 * Facts by text (code wins over the master; differences listed in the master file):
 *  participation  X04 adult account only (isAdultAccount), one need from a closed list with a separate never-pre-ticked agreement, proof in ConsentLog
 *                 (EVENT_ACCESSIBILITY_NEED, true / false), organizer counts only (registrationCounts), reminder in the notification centre from 48 h
 *                 before (REMINDER_WINDOW_HOURS). X02 / X01: consent per text (TESTIMONIAL_PUBLICATION / COMMUNITY_STORY_PUBLICATION), withdrawal erases
 *                 text and name, pseudonym member row with its own id, LEAVE deletes it with the stories.
 *  retention      EVENT_NEED_AFTER_END_DAYS 1, EVENT_REGISTRATION_AFTER_END_DAYS 30, ACADEMY_EVENT_ENDED_DAYS 365, *_PENDING_DAYS 60, *_REVIEW_DAYS 1095
 *                 (report only), *_SKELETON_DAYS 365, UGC_REPORT_DAYS 90, COMMUNITY_MEMBER_INACTIVE_DAYS 730, CONTENT_NOTICE_AFTER_DECISION_DAYS 365 (kept
 *                 while an appeal is open: contentNoticesDeleted). Owner decisions 23/11/2026: « retiré automatiquement » after 60 days (steps decided,
 *                 approved after their dry run; § 4 p0 already says the automatic deletion is not fully active); decisions / appeals / sanctions erased
 *                 1 year after the case is closed (MODERATION_CASE_CLOSED_DAYS, steps moderationDecisionsDeleted / moderationSanctionsDeleted, policy
 *                 g14-expansion-2-2026-11-23-a7-365d). Public charter /charte-de-moderation (src/pages/CharteModeration.jsx): one moderator, 24 hours /
 *                 7 days; § 13 p7, CGU § 7 bis i2 / i5 point to it. Conditions des structures v9 / notice v13 § 9: the essence of the art. 26 arrangement.
 *  moderation     moderation-dsa.js: public form (four elements of art. 16(2), identity optional for CHILD_SAFETY), acknowledgement + appeal code by
 *                 e-mail, statementText (art. 17(3) a–f, e-mail + /compte/moderation), six-month free appeal, sole moderator = same person after 24 h
 *                 (SOLE_REVIEW_DELAY_MS) and the answer says so, warnings then 1–180 days (WARNING_WINDOW_DAYS 365), notifier keyed by HMAC (notifierKey).
 *  video (v13)    api/lib/video-provider.js issueJaasJoin: room = HMAC (no name, date, structure), user id = HMAC per appointment, generic display name,
 *                 moderator flag, nbf / exp = 15 min before / after; recording, live streaming, transcription, calls, file upload off. 8x8 Global DPA
 *                 2025-02 (owner accepted 23/11/2026): processor, SCC 2021/914 module 2. Opens with ADA Pro (owner 23/11/2026).
 *  appointments   gdpr-purge.js: A7 = 365 (approvedChoices) confirmed, 90 unconfirmed / refused / expired after startAt, 90 cancelled after cancelledAt,
 *  (v13)          30 message (LEAST(startAt, cancelledAt)); Outlook tokens 30 days after expiry; busy read kept 2 min in memory (CALENDAR_FRESH_MS).
 * Every earlier version unchanged byte for byte. Translations: the « …_v12 » / « …_v13 » keys of src/i18n/locales/<lang>/legaldraft.json.
 */
export const LEGAL_DRAFTS_V12 = 'v12-2026-11-23';
export const LEGAL_DRAFTS_V12_DOCUMENT_IDS = Object.freeze(['cgu-citoyen', 'notice-confidentialite']);
export const LEGAL_DRAFTS_V13 = 'v13-2026-11-23';
export const LEGAL_DRAFTS_V13_DOCUMENT_IDS = Object.freeze(['notice-confidentialite']);
/** v12 and v13 are approved by the owner (23/11/2026, OWNER_VALIDATED); v13 carries the v9 / v11 texts on professional accounts and the video provider */
export const LEGAL_DRAFTS_V12_STATUS = 'APPROVED — approuvée le 23/11/2026 par le responsable, à mettre en vigueur à l’ouverture de X04, X01 et X02';
export const LEGAL_DRAFTS_V13_ACTIVATION = 'APPROVED_FOR_ACTIVATION — approuvée le 23/11/2026 par le responsable, à mettre en vigueur à l’ouverture d’ADA Pro, décidée le 23/11/2026 sans structure pilote (inscription vérifiée, rendez-vous, visioconférence, Outlook), avec cgu-professionnel v10-2026-11-23 et conditions-structures v9-2026-11-23';

export const LEGAL_DRAFTS_V12_STATUS_PARAGRAPH = "Elle décrit aussi, lorsqu'elles sont ouvertes, les fonctions de participation (section 3 ter) et la manière dont les contenus publiés sont signalés et modérés (section 13).";
export const LEGAL_DRAFTS_V12_EVENTS = "Événements de l'Académie : vous inscrire à un événement, annuler votre inscription et recevoir un rappel dans les notifications de Mon Espace à partir de 48 heures avant le début : exécution des conditions d'utilisation (art. 6, 1, b). Si vous le choisissez, un seul besoin d'accessibilité dans une liste (par exemple une interprétation en langue des signes) : votre consentement explicite (art. 9, 2, a), donné par une case distincte jamais cochée d'avance. Chaque accord et chaque retrait est enregistré comme preuve. Vous pouvez retirer ce besoin à tout moment depuis « Mes événements » ; l'annulation de l'inscription l'efface aussi. L'organisateur ne reçoit que des nombres (combien de personnes inscrites, combien de besoins de chaque sorte), jamais votre nom ni votre adresse.";
export const LEGAL_DRAFTS_V12_TESTIMONIALS = "Témoignages : publier votre témoignage après relecture, sous le prénom ou le pseudonyme que vous choisissez : votre consentement (art. 6, 1, a), donné pour chaque texte par une case jamais cochée d'avance, que vous pouvez retirer à tout moment ; le texte et le nom sont alors effacés. N'écrivez rien sur votre santé, un handicap ou une autre personne : un texte qui en parle n'est pas publié. Signalements et relecture : intérêt légitime (art. 6, 1, f).";
export const LEGAL_DRAFTS_V12_STORIES = "Histoires de la communauté : même règle, sous un pseudonyme que vous choisissez et qui n'est jamais relié publiquement à votre compte. Quitter la communauté supprime votre pseudonyme et vos histoires.";
export const LEGAL_DRAFTS_V12_PARTICIPATION_NOTE = "Ces fonctions sont réservées aux comptes de personnes qui ont déclaré avoir 18 ans ou plus. Leurs durées de conservation sont indiquées en section 4, leurs destinataires en section 5, les signalements et décisions de modération en section 13.";
export const LEGAL_DRAFTS_V12_EVENTS_RETENTION = "Événements : le besoin d'accessibilité est effacé dès que vous annulez, et au plus tard le lendemain de la fin de l'événement ; l'inscription est supprimée 30 jours après la fin de l'événement (ou après votre annulation si elle vient avant) ; la page d'un événement terminé est supprimée après 12 mois.";
export const LEGAL_DRAFTS_V12_CONTENT_RETENTION = "Témoignages et histoires : un texte qui n'a pas été relu dans les 60 jours est retiré automatiquement (texte effacé, retrait de votre accord enregistré) ; un texte publié reste en ligne tant que vous ne le retirez pas, et nous vous demanderons de le confirmer après 3 ans (rien n'est retiré sans votre réponse ou une décision) ; après un retrait ou un refus, le texte est effacé aussitôt et la ligne qui garde l'état et les dates, sans texte, est supprimée après 12 mois ; un signalement est supprimé à la décision, et au plus tard après 90 jours ; un pseudonyme sans histoire publiée ni en attente est supprimé après 24 mois sans activité.";
export const LEGAL_DRAFTS_V12_NOTICES_RETENTION = "Signalements envoyés sans compte (formulaire « Signaler un contenu ») : supprimés 12 mois après la décision, et gardés tant qu'une contestation est en cours.";
export const LEGAL_DRAFTS_V12_PROOFS_RETENTION = "Preuves d'accord (témoignages, histoires, besoin d'accessibilité) : selon la règle des décisions de consentement ci-dessus.";
export const LEGAL_DRAFTS_V12_DECISIONS_RETENTION = "Décisions de modération, contestations et mesures contre les abus : effacées 1 an après la clôture du dossier. Une décision est close lorsque le délai de contestation et la mesure ont pris fin et qu'aucune contestation n'est en cours (ses contestations sont effacées avec elle) ; un avertissement, 12 mois après avoir été donné ; une suspension, à sa fin ou à sa levée.";
export const LEGAL_DRAFTS_V12_RECIPIENTS = "Ce que vous choisissez de publier (témoignage, histoire, avec le nom ou le pseudonyme choisi) est visible de tous. La modération est assurée par le responsable du traitement lui-même, personne physique, seul modérateur nommé à la date de cette version, avec un compte d'administration à son nom protégé par une double authentification. Dans l'outil de modération, il voit le texte et le nom ou le pseudonyme choisi, jamais votre adresse électronique ni votre compte, ni qui a signalé un contenu ; l'auteur n'apprend pas non plus qui l'a signalé.";
export const LEGAL_DRAFTS_V12_RIGHTS = "Retirer un témoignage ou une histoire, retirer un besoin d'accessibilité, quitter la communauté : depuis votre espace, en un geste. Les décisions de modération qui vous concernent et vos contestations sont dans « Décisions de modération ». L'export de vos données comprend ces éléments.";
export const LEGAL_DRAFTS_V12_MAILJET = "Mailjet (groupe Sinch) : envoi des e-mails de service (vérification de l'adresse, mot de passe, avis du compte et, pour les contenus publiés, accusés de réception des signalements, décisions de modération et réponses aux contestations) ; données hébergées par Google Cloud à Francfort (Allemagne) et Saint-Ghislain (Belgique).";
export const LEGAL_DRAFTS_V13_MAILJET = "Mailjet (groupe Sinch) : envoi des e-mails de service (vérification de l'adresse, mot de passe, avis du compte, invitations et avis des comptes professionnels et, pour les contenus publiés, accusés de réception des signalements, décisions de modération et réponses aux contestations) ; données hébergées par Google Cloud à Francfort (Allemagne) et Saint-Ghislain (Belgique).";
/** § 13 — the DSA block (notice and action, statement of reasons, internal complaint, repeated misuse) */
export const LEGAL_DRAFTS_V12_MODERATION = Object.freeze([
  "AccesDirectAide stocke et publie, à votre demande, les contenus que vous écrivez (témoignages, histoires). Pour ces contenus, il fournit un service d'hébergement au sens du règlement (UE) 2022/2065 sur les services numériques.",
  "Signaler. Toute personne, avec ou sans compte, peut signaler un contenu qu'elle estime illicite ou contraire à la charte de modération (page « Charte de modération ») ou aux règles de la section 7 bis des conditions d'utilisation des particuliers, depuis la page « Signaler un contenu » ou en écrivant au point de contact indiqué dans les mentions légales. Le signalement indique pourquoi le contenu pose problème, où il se trouve (l'adresse de la page), votre nom et votre adresse électronique — sauf pour un contenu mettant en danger un enfant — et vous déclarez de bonne foi que ces informations sont exactes et complètes. Les titulaires d'un compte peuvent aussi signaler depuis la page du contenu. Si vous avez donné une adresse, vous recevez un accusé de réception, puis la décision et les recours possibles. Nom et adresse servent seulement à cela ; l'auteur du contenu ne les voit jamais. Base : intérêt légitime (art. 6, 1, f).",
  "Décider. Le responsable du traitement, qui assure lui-même la modération, examine chaque signalement ; aucun contenu n'est retiré automatiquement et aucune décision n'est automatisée. Un signalement qui laisse craindre une menace pour la vie ou la sécurité d'une personne est traité en priorité, dans les 24 heures ; les autres signalements, dans les 7 jours. S'il fait soupçonner une infraction de ce type, les autorités sont informées. En cas de danger immédiat, appelez le 112 (ou le 15, le 17) : AccesDirectAide n'est pas un service d'urgence.",
  "Motiver. Si votre contenu n'est pas publié ou est retiré, ou si votre participation est suspendue, vous recevez un exposé des motifs : la mesure et sa durée, les faits, si la décision fait suite à un signalement, la règle appliquée ou, pour un contenu jugé illicite, le texte de loi en cause, l'absence de moyen automatisé, et vos recours. Il vous est envoyé par e-mail et reste dans votre espace (« Décisions de modération »).",
  "Contester. Vous pouvez contester gratuitement une décision pendant six mois — que vous soyez l'auteur du contenu ou la personne qui l'a signalé — depuis votre espace, ou, sans compte, avec la référence et le code de votre accusé de réception. Lorsqu'une autre personne assure aussi la modération, c'est elle qui réexamine la décision. À la date de cette version, une seule personne assure la modération : elle réexamine elle-même la décision, au plus tôt 24 heures après votre contestation, et la réponse vous le dit. La réponse est motivée. Vous pouvez aussi saisir le juge.",
  "Abus répétés. Une personne qui publie à plusieurs reprises des contenus manifestement illicites, ou qui envoie à plusieurs reprises des signalements ou contestations manifestement infondés, reçoit d'abord un avertissement ; si cela se reproduit dans les 12 mois, la publication, ou le traitement de ses signalements, peut être suspendu pour une durée de 1 à 180 jours, fixée au cas par cas (nombre, proportion, gravité, intention). La personne en reçoit les motifs et peut contester. Pour une personne sans compte, la mesure est enregistrée avec une empreinte de son adresse calculée avec une clé secrète, jamais avec l'adresse elle-même.",
  "Règles appliquées. Les contenus refusés, les délais et les recours sont décrits dans la charte de modération, publiée sur la page « Charte de modération », et à la section 7 bis des conditions d'utilisation des particuliers. Aucun organe certifié de règlement extrajudiciaire des litiges n'est proposé.",
]);
/** cgu-citoyen § 7 bis (ten items) and § 8 (one paragraph) */
export const LEGAL_DRAFTS_V12_CGU_PUBLISHING = Object.freeze([
  "Certaines fonctions vous permettent de publier un texte (témoignage, histoire). Vous en êtes l'auteur et vous en répondez ; vous ne publiez que ce que vous êtes libre de publier.",
  "Avant toute publication, l'exploitant, qui assure lui-même la modération, relit le texte. Il refuse un texte contraire à la charte de modération (page « Charte de modération ») : information sur la santé ou un handicap, coordonnées ou détails qui permettent de reconnaître une personne, propos injurieux, menaçants ou discriminatoires, publicité, information trompeuse ou promesse de droit, texte hors sujet, et tout contenu illicite. En cas de doute sur la santé ou la reconnaissance d'un tiers, le texte est refusé et vous pouvez le réécrire.",
  "Vous pouvez retirer votre texte à tout moment ; il est alors effacé. Un texte qui n'a pas été relu dans les 60 jours est retiré automatiquement.",
  "En publiant, vous autorisez AccesDirectAide à afficher gratuitement votre texte sur le site, sous le nom ou le pseudonyme choisi, tant que vous ne le retirez pas. Cette autorisation n'est pas cédée à des tiers.",
  "Signaler. Toute personne, avec ou sans compte, peut signaler un contenu qu'elle estime illicite ou contraire à la charte de modération (notice de confidentialité, section 13). Un signalement ne retire jamais un texte à lui seul : une personne décide.",
  "Délais : accusé de réception d'un signalement envoyé par e-mail sous 2 jours ouvrés ; relecture d'un texte en attente sous 5 jours ouvrés ; signalement de sécurité (menace pour la vie ou la sécurité d'une personne, enfant en danger) dans les 24 heures, avec mesure conservatoire possible ; autres signalements dans les 7 jours ; réponse à une contestation sous 15 jours ouvrés.",
  "Motifs et recours. Si votre texte est refusé ou retiré, ou si votre participation est suspendue, vous recevez un exposé des motifs. Vous pouvez contester pendant six mois, gratuitement, depuis votre espace ; la décision est réexaminée et la réponse est motivée. Vous pouvez aussi saisir le juge.",
  "Abus répétés. Après un avertissement, la publication — ou le traitement de vos signalements — peut être suspendu de 1 à 180 jours en cas de contenus manifestement illicites, ou de signalements ou contestations manifestement infondés, répétés dans les 12 mois (notice de confidentialité, section 13).",
  "Danger pour une personne. Si un contenu laisse penser qu'une infraction menaçant la vie ou la sécurité d'une personne a été commise ou risque de l'être, AccesDirectAide en informe les autorités. En cas d'urgence, appelez le 112 (ou le 15, le 17).",
  "Âge. Ces fonctions sont réservées aux personnes qui déclarent avoir 18 ans ou plus.",
]);
export const LEGAL_DRAFTS_V12_CGU_SUSPENSION = "La participation à une fonction (communauté, témoignages) peut aussi être suspendue seule, sans toucher au reste du compte, avec les mêmes garanties (motifs et recours de la section 7 bis).";
/** v13 only — 8x8 JaaS (video stays closed, like the appointments) */
export const LEGAL_DRAFTS_V13_VIDEO_PROCESSOR = "8x8, Inc. (États-Unis) : visioconférence des rendez-vous (service « Jitsi as a Service »). 8x8 agit comme sous-traitant selon son accord de traitement des données (« Global Data Processing Addendum », version de février 2025), intégré à ses conditions de service.";
export const LEGAL_DRAFTS_V13_VIDEO_DATA = "Visioconférence : elle n'est proposée que pour un rendez-vous dont la structure a validé la visioconférence et pour lequel vous avez donné votre accord ; sa base est celle des rendez-vous (P5, section 3). AccesDirectAide transmet alors à 8x8 seulement un jeton d'accès valable de 15 minutes avant le début à 15 minutes après la fin du rendez-vous, qui contient un nom de salle calculé (une suite de caractères qui ne contient ni votre nom, ni la date, ni la structure), un identifiant technique propre au rendez-vous, un nom affiché générique (« Personne accompagnée » ou « Conseiller·e ») et le rôle dans la salle ; ni votre nom, ni votre adresse électronique, ni l'objet du rendez-vous. Pendant l'appel, votre navigateur se connecte directement aux serveurs de 8x8 : le son, l'image et les messages écrits dans la salle passent par eux, et 8x8 reçoit les données techniques de la connexion (notamment votre adresse IP). L'appel n'est pas enregistré : l'enregistrement, la diffusion en direct, la transcription, les appels téléphoniques et l'envoi de fichiers sont désactivés.";
export const LEGAL_DRAFTS_V13_VIDEO_TRANSFER = "Visioconférence : 8x8, Inc. est établie aux États-Unis ; les données de la visioconférence peuvent y être transférées. La garantie prévue est celle des clauses contractuelles types de la Commission européenne (décision d'exécution (UE) 2021/914, module 2 : de responsable du traitement à sous-traitant), prévues par l'accord de traitement des données de 8x8.";

/** v13 — the ADA Pro opening (owner 23/11/2026: no pilot structure, public sign-up verified by the operator, appointments, video and Outlook open) */
export const LEGAL_DRAFTS_V13_STATUS_PARAGRAPH = "Cette notice décrit les traitements des comptes personnels (section 3) et des comptes professionnels ADA Pro (section 3, P4p, et section 11). Dans ADA Pro sont ouvertes les fonctions de compte, d'équipe et de fiche de la structure (avec son journal et ses statistiques), les rendez-vous (demande, confirmation, report, annulation, affectation à un professionnel), la visioconférence des rendez-vous et la lecture des disponibilités Outlook (occupé ou libre) des professionnels qui connectent leur calendrier. Les orientations sociales entre structures (P23) et les notifications du navigateur (P10c) sont aussi ouvertes. Le message joint à une demande, le rappel la veille par e-mail, les orientations de dossiers entre professionnels et le partage de dossiers ne sont pas encore ouverts : leurs bases légales sont indiquées à titre de proposition (section 3 bis) et seront confirmées avant leur ouverture.";
export const LEGAL_DRAFTS_V13_P4P = "P4p — Comptes professionnels ADA Pro (création sur invitation ou sur demande d'inscription d'une structure avec son numéro SIRET, vérifiée par l'exploitant sur une source officielle, connexion avec double authentification obligatoire, gestion de l'équipe et des invitations par l'administrateur de la structure, propositions de mise à jour de la fiche de la structure, nom affiché et fonction facultatifs, notifications et e-mails de service, journal des actions) : exécution des conditions d'utilisation des professionnels acceptées à l'inscription (art. 6, 1, b) ; sécurité des comptes et journal des actions : intérêt légitime de l'exploitant et de la structure à protéger les accès (art. 6, 1, f).";
export const LEGAL_DRAFTS_V13_P11 = "P11 — Disponibilités Outlook d'un professionnel qui connecte son calendrier (occupé ou libre seulement) : base choisie par la structure ; l'exploitant agit pour elle.";
export const LEGAL_DRAFTS_V13_APPOINTMENTS_RETENTION = "Rendez-vous : un rendez-vous confirmé, tenu ou manqué est anonymisé 1 an après sa date ; une demande refusée, expirée ou restée sans réponse est anonymisée 90 jours après la date prévue du rendez-vous, et un rendez-vous annulé 90 jours après son annulation ; le message joint à une demande, lorsque cette fonction est ouverte, est effacé 30 jours après la date du rendez-vous (ou après l'annulation si elle vient avant).";
export const LEGAL_DRAFTS_V13_OUTLOOK_RETENTION = "Calendrier Outlook d'un professionnel : les jetons de connexion, chiffrés, sont gardés tant que la connexion est active ; un jeton expiré et non renouvelé est supprimé 30 jours après son expiration. Les plages occupées ou libres lues ne sont pas enregistrées dans la base de données : elles sont gardées 2 minutes au plus, en mémoire.";
export const LEGAL_DRAFTS_V13_NOT_OPEN = "Fonctions pas encore ouvertes (notamment message facultatif, rappel la veille par e-mail, orientations de dossiers entre professionnels, membres du foyer, historique de consultation, favoris) : leurs durées seront annoncées dans cette notice avant leur ouverture.";
export const LEGAL_DRAFTS_V13_RECIPIENTS = "La structure que vous choisissez pour un rendez-vous reçoit aussi ce qui lui est transmis (section 9). Lorsqu'un professionnel a connecté son calendrier Outlook, Microsoft reçoit les demandes de disponibilité (occupé ou libre) de ce calendrier ; aucune information sur vous ne lui est envoyée.";
export const LEGAL_DRAFTS_V13_MICROSOFT = "Microsoft : boîte de réception de l'adresse de contact ; pour les professionnels qui connectent leur calendrier Outlook, lecture des seules plages occupées ou libres de ce calendrier (autorisation « Calendars.ReadBasic »), sans l'objet, les participants ni le lieu des événements ; rien n'est écrit dans le calendrier. Selon les règles de l'organisation Microsoft du professionnel, l'accord de son administrateur peut être nécessaire.";
export const LEGAL_DRAFTS_V13_BOOKING = Object.freeze([
  "Une demande de rendez-vous se fait depuis votre compte. Selon le choix de la structure, le rendez-vous est confirmé aussitôt, ou la structure confirme, propose un autre créneau ou refuse.",
  "La structure choisie reçoit dans ADA Pro le service, le créneau et la modalité (sur place ou en visioconférence) que vous avez choisis et, lorsque cette fonction est ouverte et que vous l'avez accepté, votre message. La plateforme ne lui communique ni votre nom, ni votre adresse électronique, ni votre téléphone ; les avis sur le rendez-vous vous sont envoyés par la plateforme.",
  "Pour ce qu'elle reçoit, la structure est responsable de son propre traitement : elle décide de ce qu'elle en fait dans ses dossiers, selon ses obligations. Vous pouvez exercer vos droits auprès d'elle.",
  "Pour la gestion de la demande dans la plateforme, l'exploitant et la structure sont responsables conjoints (article 26 du RGPD). L'essentiel de leur accord : l'exploitant fait fonctionner la plateforme et traite les demandes d'exercice des droits faites par son intermédiaire ; la structure est responsable du rendez-vous lui-même et de ses suites en dehors de la plateforme. Vous pouvez exercer vos droits auprès de l'un ou de l'autre.",
]);
export const LEGAL_DRAFTS_V13_PRO_ACCOUNT_PARAGRAPH = "Si un compte professionnel vous est ouvert, c'est sur invitation envoyée à votre adresse électronique professionnelle par un administrateur de votre structure ou par l'exploitant, ou à la suite de la demande d'inscription de votre structure que vous avez faite vous-même (nom de la structure, numéro SIRET, votre adresse électronique professionnelle, un mot de passe et votre acceptation des conditions d'utilisation des professionnels). Dans ce cas, le compte ne donne accès à rien tant que l'exploitant n'a pas vérifié la structure sur une source officielle et activé votre espace ; vous recevez alors un e-mail pour activer votre accès avec la double authentification. Si la demande est refusée, le compte est désactivé et la preuve de votre acceptation des conditions est gardée. Ce compte contient votre adresse électronique professionnelle, votre rôle, votre structure, votre mot de passe sous forme hachée (irréversible), le secret de votre double authentification, le journal de vos actions et vos préférences de notification, ainsi que, si vous les indiquez, votre nom affiché et votre fonction. Votre acceptation des conditions d'utilisation des professionnels (et, pour un administrateur de structure, des conditions des structures) est enregistrée avec leur version dans le registre des consentements ; ce n'est pas un consentement au sens du RGPD. Les sections 3 à 8 s'appliquent aussi à vous, avec les règles propres aux comptes professionnels qu'elles indiquent : finalité et base en section 3 (P4p), durées en section 4, destinataires en section 5, exercice de vos droits en section 8.";
/*
 * G14 consolidation (23/11/2026) — the citizen and professional functions finished on other branches, integrated into v12 (citizen side, opens without
 * ADA Pro) and v13 (= the v12 citizen texts + the professional side). Branch facts (heads read 23/11/2026):
 *  situation  g14-rg cff79996   /situation works in the browser (like /droits, /orientation): typed words and the commune are neither sent nor stored;
 *                               « Ajouter à Mon Parcours » stores the closed-list code only; « Aider l'Observatoire » (opt-in) sends the situation id only.
 *  P18        g14-of cd9bc867   the questionnaire answers (and the optional Eurométropole commune) go to our own OpenFisca engine at Scaleway (fr-par);
 *                               nothing stored; indicative estimate. Basis: legitimate interest (owner, 23/11/2026).
 *  P19        g14-ai 31eb23f2   api/lib/workers-ai.js: Cloudflare Workers AI; question (identifiers masked, NIR / IBAN / card refused) + verified public
 *                               extracts, from our server, no account, no IP; no conversation stored, anonymous counters 90 days. Cloudflare DPA v6.4
 *                               (3 April 2026): processor (2.3), EU SCC 2021/914 module 2 (6.2(a)(i)), DPF (6.4); Workers AI data usage page (16/10/2026):
 *                               no training, no retention for standard inference. Basis: legitimate interest (owner, 23/11/2026); DPA v6.4 accepted online.
 *  P20        g14-obs 2fcab762  demand signals: closed-list codes, day, commune except sensitive subjects; daily counts deleted at the quarterly freeze;
 *                               quarterly tables, values < 5 masked, Licence Ouverte 2.0. Basis: legitimate interest (owner, 23/11/2026).
 *  P21        g14-aid 81e00197  assisted mode: person's consent + password, 30 / 60 / 120 minutes, never security / deletion / full export / new access,
 *                               Coffre only if ticked and never for a professional; remote trusted person; every action logged (AuditLog, 1 year).
 *  offline    g14-lite 0cb05297 opt-in local copy of Mon Parcours (IndexedDB), unencrypted, erased on untick / sign-out / account change; read-only offline.
 *  passeport  g14-ps 6e37ee65   the Passeport Social is encrypted on the device only: not a processing of AccesDirectAide.
 *  P23 (v13)  g14-ps 6e37ee65   social referrals (api/_services/social-referrals.js): consent with a one-time code, closed reasons, status, optional contact
 *                               seen by the receiving structure only while open; no document, no health data; retention 12 months after closure (owner, 23/11/2026).
 *  P10c (v13) g14-chan-a11y aea83e30  Web Push reminders (encrypted payload via the browser vendor's push service), .ics with date, time and public address
 *                               for non-sensitive services only; subscription kept until disabled / account erased (failing subscriptions: PUSH_FAILING_DAYS 30).
 * The Piper « siwis » credit (CC BY 4.0) belongs to the FALC audio page of g14-chan-a11y, not to the notice.
 */
export const LEGAL_DRAFTS_G14C_SITUATION = "La page « Ma situation » (/situation) fonctionne de la même façon : les mots que vous tapez et la commune que vous choisissez restent dans votre navigateur ; ils ne sont ni envoyés ni enregistrés. Si vous êtes connecté et choisissez « Ajouter à Mon Parcours », seul le code de la démarche, pris dans une liste fermée, est enregistré (P17). Si vous cochez « Aider l'Observatoire », seul l'identifiant de la situation choisie est envoyé, sans rien qui vous identifie (P20).";
export const LEGAL_DRAFTS_G14C_OFFLINE = "Mon Parcours hors ligne : si vous le cochez, une copie de vos étapes est gardée sur votre appareil, dans le stockage de votre navigateur, sans chiffrement ; ne l'activez pas sur un appareil partagé. Elle est effacée quand vous décochez la case, quand vous vous déconnectez ou quand vous changez de compte ; hors connexion, elle se consulte seulement. Le site garde aussi sur l'appareil des fichiers techniques publics. Ce stockage est strictement nécessaire au service que vous demandez (article 82 de la loi Informatique et Libertés) : il ne demande pas d'autre accord.";
// nosemgrep: node_password -- user-facing text, not a credential
export const LEGAL_DRAFTS_G14C_PASSEPORT = "Le Passeport Social est gardé chiffré sur votre appareil seulement : AccesDirectAide n'en reçoit rien et ne peut pas le récupérer ; si vous perdez l'appareil ou sa clé, il est perdu. Vous seul décidez de le montrer ou de le transmettre. Ce n'est pas un traitement d'AccesDirectAide.";
export const LEGAL_DRAFTS_G14C_P18 = "P18 — Calcul indicatif d'aides à partir du questionnaire : vos réponses (dont, si vous la choisissez, votre commune de l'Eurométropole) sont envoyées à notre propre moteur de calcul OpenFisca, hébergé par Scaleway SAS en France, qui agit comme sous-traitant ; elles n'y sont pas enregistrées. Le résultat est une estimation indicative : seul l'organisme compétent décide. Base : intérêt légitime de l'exploitant à informer le public (art. 6, 1, f).";
export const LEGAL_DRAFTS_G14C_P19 = "P19 — Assistant citoyen : votre question et des extraits de fiches publiques vérifiées sont envoyés depuis notre serveur à Cloudflare, Inc. (service Workers AI), qui agit comme sous-traitant (art. 28) ; ni votre adresse IP ni votre compte ne lui sont transmis. Les adresses électroniques et les numéros de téléphone sont masqués, et une question qui contient un numéro de sécurité sociale, un IBAN ou un numéro de carte bancaire est refusée. Nous n'enregistrons pas la conversation. L'assistant ne donne ni conseil médical ni conseil juridique, ne se prononce pas sur vos droits, cite ses sources et rappelle les numéros d'urgence. Base : intérêt légitime de l'exploitant à informer le public (art. 6, 1, f).";
export const LEGAL_DRAFTS_G14C_P20 = "P20 — Observatoire des droits et des services : lors de certaines recherches et consultations, le service compte, pour le jour, des codes pris dans des listes fermées et, sauf pour les sujets sensibles, la commune ; jamais votre identité, votre adresse IP, l'heure ni un texte. Sur « Ma situation », rien n'est compté si vous ne cochez pas « Aider l'Observatoire ». Les comptes du jour sont supprimés à la clôture de chaque trimestre ; les tableaux trimestriels, dans lesquels les valeurs inférieures à 5 sont masquées, sont publiés sous Licence Ouverte 2.0. Base : intérêt légitime (art. 6, 1, f).";
export const LEGAL_DRAFTS_G14C_P21 = "P21 — Mode accompagnant : à votre demande, une personne qui vous aide (un proche, un travailleur social, un conseiller France Services, un professionnel) utilise votre compte à côté de vous, pendant 2 heures au plus, avec votre accord, après que vous avez saisi votre mot de passe. Elle ne peut jamais modifier vos réglages de sécurité, supprimer le compte, faire l'export complet de vos données ni donner un nouvel accès ; Mon Coffre seulement si vous l'avez coché, et jamais pour un professionnel. Une personne de confiance à distance peut seulement demander des actions que vous confirmez, sauf si vous lui avez permis d'« agir pour moi » pour une partie de votre espace. Tout ce qui est fait est inscrit dans un journal que vous voyez. Ce mode ne remplace ni une tutelle, ni une curatelle, ni un mandat ; il est réservé aux comptes de personnes majeures. Base : votre consentement (art. 6, 1, a).";
export const LEGAL_DRAFTS_G14C_RETENTION = Object.freeze([
  ["Assistant citoyen : aucune conversation n'est enregistrée ; des compteurs techniques anonymes sont gardés 90 jours. Calcul indicatif (P18) : vos réponses ne sont pas enregistrées.", 'assistant_g14c'],
  ["Mode accompagnant : le journal de ce qui a été fait avec l'aide d'une autre personne est gardé 1 an ; votre accord suit la règle des décisions de consentement ci-dessus.", 'assisted_g14c'],
  ["Observatoire : les comptes du jour sont supprimés à la clôture du trimestre ; les tableaux trimestriels publiés ne contiennent aucune donnée personnelle.", 'observatory_g14c'],
]);
/** v12: the v10 list without « assistant » (now open) */
export const LEGAL_DRAFTS_G14C_NOT_OPEN_V12 = "Fonctions pas encore ouvertes (notamment rendez-vous, message facultatif, notifications des professionnels, membres du foyer, historique de consultation, favoris) : leurs durées seront annoncées dans cette notice avant leur ouverture. Pour les rendez-vous confirmés, tenus ou manqués, la durée envisagée est de 1 an après la date du rendez-vous, puis anonymisation.";
export const LEGAL_DRAFTS_G14C_CLOUDFLARE = "Cloudflare, Inc. (service Workers AI) : réponses de l'assistant citoyen, à partir de la question et d'extraits de fiches publiques envoyés par notre serveur. Cloudflare indique ne pas utiliser ces contenus pour entraîner des modèles et ne pas les conserver après la réponse pour une demande ordinaire.";
export const LEGAL_DRAFTS_G14C_SCALEWAY = "Scaleway SAS (France) : hébergement de notre moteur de calcul OpenFisca, à Paris ; les réponses au questionnaire n'y sont pas enregistrées.";
export const LEGAL_DRAFTS_G14C_TRANSFER = "Assistant citoyen : Cloudflare, Inc. est établie aux États-Unis. Son accord de traitement des données (version 6.4 du 3 avril 2026) prévoit les clauses contractuelles types de la Commission européenne (décision d'exécution (UE) 2021/914, module 2 : de responsable du traitement à sous-traitant), et Cloudflare déclare respecter le cadre de protection des données UE–États-Unis.";
export const LEGAL_DRAFTS_G14C_CGU_AI = Object.freeze([
  ["4. L'assistant automatique", 'title_g14c'],
  ["L'assistant automatique cherche dans les fiches vérifiées, explique et cite ses sources. Il peut se tromper. Il ne donne ni conseil médical ni conseil juridique et ne décide de rien sur vos droits ; en cas d'urgence, appelez le 112.", 'p1_g14c'],
  ["N'y écrivez pas d'information sur votre santé, un handicap, votre situation administrative ou celle d'une autre personne.", 'p2_g14c'],
]);
export const LEGAL_DRAFTS_G14C_CGU_ESTIMATE = "Les montants calculés à partir du questionnaire sont des estimations indicatives : seul l'organisme compétent décide.";
export const LEGAL_DRAFTS_G14C_CGU_ASSISTED = "Mode accompagnant : vous pouvez laisser une personne de votre choix vous aider dans votre compte, à côté de vous, pendant 2 heures au plus, après avoir saisi votre mot de passe ; elle ne peut jamais modifier votre sécurité, supprimer le compte ni donner un nouvel accès, et tout ce qu'elle fait est inscrit dans un journal que vous voyez. Ce mode ne remplace ni une tutelle, ni une curatelle, ni un mandat.";
/** v13 — professional side */
export const LEGAL_DRAFTS_G14C_P23 = "P23 — Orientation sociale vers une autre structure (hors santé) : un professionnel vous propose une orientation et vous la confirmez dans Mon Espace avec un code à usage unique. Sont traités les structures d'envoi et d'accueil, des motifs pris dans une liste fermée, l'état de l'orientation et, si vous le cochez, votre adresse électronique ou votre téléphone, que seule la structure d'accueil voit tant que l'orientation est en cours. Aucun document ni aucune information de santé. Vous pouvez retirer votre accord à tout moment. Pour la gestion de l'orientation dans la plateforme, l'exploitant et les structures sont responsables conjoints, selon l'accord décrit en section 9. Base : votre consentement (art. 6, 1, a).";
export const LEGAL_DRAFTS_G14C_P10C = "P10c — Notifications du navigateur (Web Push), si vous les activez : un court rappel chiffré passe par le service de notification de l'éditeur de votre navigateur (Apple, Google, Mozilla ou Microsoft), qui peut se trouver hors de l'Union européenne ; il ne contient ni votre nom, ni la structure, ni aucune information de santé. L'e-mail reste l'avis qui fait foi. Le fichier de calendrier (.ics) contient seulement la date, l'heure et l'adresse publique du lieu, et seulement pour un service qui n'est pas sensible. Base : votre consentement (art. 6, 1, a), retirable à tout moment.";
export const LEGAL_DRAFTS_G14C_P10B = "P10b — Rappel la veille par e-mail : consentement (art. 6, 1, a), retirable à tout moment.";
export const LEGAL_DRAFTS_G14C_PRO_RETENTION = Object.freeze([
  ["Orientations sociales : 12 mois après la clôture de l'orientation ; votre accord et son retrait suivent la règle des décisions de consentement ci-dessus.", 'socialReferrals_g14c'],
  ["Notifications du navigateur : l'abonnement est gardé jusqu'à ce que vous désactiviez les notifications ou que votre compte soit effacé ; un abonnement qui ne fonctionne plus est supprimé 30 jours après.", 'push_g14c'],
]);
export const LEGAL_DRAFTS_G14C_PUSH_TRANSFER = "Notifications du navigateur : le service de notification de l'éditeur de votre navigateur peut se trouver hors de l'Union européenne ; il ne transmet qu'un rappel chiffré, qu'il ne peut pas lire.";
/**
 * TG (owner decision 24/11/2026: notifications = Web Push → e-mail (Mailjet) → OPTIONAL Telegram, 0 €; WhatsApp rejected) — APPROVED by the controller on
 * 25/11/2026 (verbatim: CONTROL/master/completion/TG_OWNER_APPROVAL_2026-11-25.md; the controller's own approval, no lawyer or expert review): P10d, the
 * recipient, the transfer outside the EU, the retention line and the cookies note « accepted as proposed » and taken into the NEXT notice version
 * (notice-confidentialite v16-2026-11-25, below); register T38 and AIPD line TG-1 accepted. The only change from the proposed wording: each text names the
 * condition « lorsque cette fonction est ouverte », so that v16 stays true while the channel is closed. The opening of citizen.telegram is a SEPARATE step,
 * NOT approved. The cookies note is not part of the notice: the Cookies page (src/pages/Cookies.jsx) is not versioned through this file; it is added there
 * with the opening. Sources read on 25/11/2026 (nothing else is claimed):
 *  - https://telegram.org/privacy (change log: last entry 21 August 2026): for EEA users the controller is Telegram Messenger Inc. (§ 1); EU representative
 *    under art. 27: EDPO, Avenue Huart Hamoir 71, 1030 Brussels (§ 1.4); data of users who signed up from the EEA / UK stored in data centres in the
 *    Netherlands (§ 4.1); cloud-chat messages stored on Telegram's servers (§ 3.3.1), kept « as long as necessary » (§ 4.3) and until deleted; Telegram
 *    FZ-LLC is « a group member located in Dubai » and intra-group transfers rely on the standard contractual clauses (§ 8.2); bots receive the messages
 *    sent to them and the public account data (§ 6.3). No address of Telegram Messenger Inc. is given in the policy.
 *  - https://core.telegram.org/bots/api (Bot API 10.5, 22 November 2026): requests go to https://api.telegram.org/bot<token>/METHOD; setWebhook
 *    « secret_token » (1–256 characters A-Z a-z 0-9 _ -) sent back in the header « X-Telegram-Bot-Api-Secret-Token ».
 * NOT verified: whether Telegram offers a data-processing agreement (art. 28) for bots — none is signed; the texts below therefore do not call Telegram a
 * processor and say what happens in the person's own Telegram account (role of Telegram, transfer wording and retention line accepted as proposed by the
 * controller on 25/11/2026).
 */
export const LEGAL_DRAFTS_TG_STATUS = 'APPROVED — approuvés le 25/11/2026 par le responsable (TG_OWNER_APPROVAL_2026-11-25), repris dans notice-confidentialite v16-2026-11-25 ; capacité citizen.telegram fermée (ouverture : étape séparée, non approuvée)';
export const LEGAL_DRAFTS_TG_P10D = "P10d — Rappels sur Telegram (facultatif, lorsque cette fonction est ouverte), si vous les activez : après votre accord, vous reliez vous-même votre compte Telegram en appuyant sur « Démarrer » dans la conversation avec notre robot. Nous enregistrons l'identifiant de cette conversation (chiffré), la date du lien et le résultat des envois. Le message envoyé reste court et général (un rappel de rendez-vous ou d'étape de Mon Parcours, l'heure pour un rendez-vous non sensible, et un lien vers votre compte) : jamais votre santé, un handicap, votre situation familiale, le nom d'un document, d'une structure ou d'un service. L'e-mail reste l'avis qui fait foi. Base : votre consentement (art. 6, 1, a), retirable à tout moment depuis « Mon compte » ou en envoyant /stop au robot.";
export const LEGAL_DRAFTS_TG_RECIPIENT = "Telegram (Telegram Messenger Inc., groupe Telegram, dont la société Telegram FZ-LLC à Dubaï), lorsque cette fonction est ouverte : acheminement des rappels que vous avez demandés vers votre propre compte Telegram. Les messages reçus dans votre compte Telegram y sont traités selon la politique de confidentialité de Telegram (https://telegram.org/privacy) ; pour les utilisateurs inscrits depuis l'Espace économique européen, Telegram indique stocker les données dans des centres de données aux Pays-Bas.";
export const LEGAL_DRAFTS_TG_TRANSFER = "Rappels sur Telegram (lorsque cette fonction est ouverte) : le groupe Telegram est établi hors de l'Union européenne (Telegram FZ-LLC à Dubaï ; société mère aux îles Vierges britanniques). Telegram indique encadrer les transferts au sein de son groupe par les clauses contractuelles types de la Commission européenne. Vous seul choisissez d'utiliser ce canal ; sans lui, vos rappels restent disponibles par e-mail.";
export const LEGAL_DRAFTS_TG_RETENTION = "Rappels sur Telegram (lorsque cette fonction est ouverte) : le lien (identifiant de conversation chiffré) est gardé jusqu'à ce que vous l'arrêtiez (« Mon compte » ou /stop), que vous bloquiez le robot ou que votre compte soit effacé ; un code de liaison non utilisé n'est plus valable après 10 minutes. Les messages déjà reçus restent dans votre compte Telegram tant que vous ne les supprimez pas.";
export const LEGAL_DRAFTS_TG_COOKIES = "Rappels sur Telegram (lorsque cette fonction est ouverte) : aucun cookie ni traceur n'est ajouté sur le site ; le bouton « Ouvrir Telegram » est un simple lien vers t.me, ouvert seulement si vous cliquez.";
/** @type {DraftSection} the new § 3 ter of the notice (v12 and v13) */
const PARTICIPATION_SECTION = Object.freeze({ id: 'participation', title: '3 ter. Fonctions de participation', titleKey: 'title_v12',
  items: [LEGAL_DRAFTS_V12_EVENTS, LEGAL_DRAFTS_V12_TESTIMONIALS, LEGAL_DRAFTS_V12_STORIES], itemKeys: { 0: 'events_v12', 1: 'testimonials_v12', 2: 'stories_v12' },
  paras: [LEGAL_DRAFTS_V12_PARTICIPATION_NOTE], paraKeys: { 0: 'p1_v12' } });
/** @type {DraftSection} the new § 13 of the notice (v12 and v13) */
const MODERATION_SECTION = Object.freeze({ id: 'moderation', title: '13. Contenus publiés, signalements et décisions de modération', titleKey: 'title_v12',
  paras: [...LEGAL_DRAFTS_V12_MODERATION], paraKeys: Object.fromEntries(LEGAL_DRAFTS_V12_MODERATION.map((_, i) => [i, `p${i + 1}_v12`])) });
/** @type {DraftSection} the new § 7 bis of the citizen terms (v12) */
const PUBLISHING_SECTION = Object.freeze({ id: 'publishing', title: '7 bis. Contenus que vous publiez', titleKey: 'title_v12',
  items: [...LEGAL_DRAFTS_V12_CGU_PUBLISHING], itemKeys: Object.fromEntries(LEGAL_DRAFTS_V12_CGU_PUBLISHING.map((_, i) => [i, `i${i + 1}_v12`])) });
const RETENTION_V12 = [[LEGAL_DRAFTS_V12_EVENTS_RETENTION, 'events_v12'], [LEGAL_DRAFTS_V12_CONTENT_RETENTION, 'content_v12'], [LEGAL_DRAFTS_V12_NOTICES_RETENTION, 'notices_v12'],
  [LEGAL_DRAFTS_V12_PROOFS_RETENTION, 'proofs_v12'], [LEGAL_DRAFTS_V12_DECISIONS_RETENTION, 'decisions_v12']];
/**
 * changes in the v9 change format, plus `addSections: { <id of the section they follow>: [section, …] }` (new sections, v12+); indexes = those of the base
 * document (cgu-citoyen v10, notice v10 for v12, notice v11 for v13)
 */
const G14C_PURPOSE_PARAS = [[LEGAL_DRAFTS_G14C_SITUATION, 'situation_g14c'], [LEGAL_DRAFTS_G14C_OFFLINE, 'offline_g14c'], [LEGAL_DRAFTS_G14C_PASSEPORT, 'passeport_g14c']];
const G14C_PURPOSE_ITEMS = [[LEGAL_DRAFTS_G14C_P18, 'p18_g14c'], [LEGAL_DRAFTS_G14C_P19, 'p19_g14c'], [LEGAL_DRAFTS_G14C_P20, 'p20_g14c'], [LEGAL_DRAFTS_G14C_P21, 'p21_g14c']];
const G14C_PROCESSORS = [[LEGAL_DRAFTS_G14C_CLOUDFLARE, 'cloudflare_g14c'], [LEGAL_DRAFTS_G14C_SCALEWAY, 'scaleway_g14c']];
/** cgu-citoyen v12 (base v10): § 3 estimate, § 4 assistant open, § 5 assisted mode, § 8 participation suspension */
const G14C_CGU_SECTIONS = {
  noDecision: { paras: { insertAfter: { 1: [[LEGAL_DRAFTS_G14C_CGU_ESTIMATE, 'estimate_g14c']] } } },
  ai: { title: LEGAL_DRAFTS_G14C_CGU_AI[0], paras: { replace: { 0: LEGAL_DRAFTS_G14C_CGU_AI[1], 1: LEGAL_DRAFTS_G14C_CGU_AI[2] } } },
  account: { items: { insertAfter: { 1: [[LEGAL_DRAFTS_G14C_CGU_ASSISTED, 'assisted_g14c']] } } },
  deletion: { paras: { insertAfter: { 2: [[LEGAL_DRAFTS_V12_CGU_SUSPENSION, 'participation_v12']] } } },
};
export const LEGAL_DRAFTS_V12_CHANGES = Object.freeze({
  'notice-confidentialite': { addSections: { 'purposes-later': [PARTICIPATION_SECTION], language: [MODERATION_SECTION] }, sections: {
    status: { paras: { insertAfter: { 0: [[LEGAL_DRAFTS_V12_STATUS_PARAGRAPH, 'expansion_v12']] } } },
    purposes: { paras: { insertAfter: { 2: G14C_PURPOSE_PARAS } }, items: { insertAfter: { 10: G14C_PURPOSE_ITEMS } } },
    retention: { items: { insertAfter: { 13: [...RETENTION_V12, ...LEGAL_DRAFTS_G14C_RETENTION] }, replace: { 14: [LEGAL_DRAFTS_G14C_NOT_OPEN_V12, 'i14_v12'] } } },
    recipients: { paras: { insertAfter: { 0: [[LEGAL_DRAFTS_V12_RECIPIENTS, 'expansion_v12']] } } },
    processors: { items: { replace: { 3: [LEGAL_DRAFTS_V12_MAILJET, 'i4_v12'] }, insertAfter: { 5: G14C_PROCESSORS } } },
    transfers: { paras: { insertAfter: { 0: [[LEGAL_DRAFTS_G14C_TRANSFER, 'cloudflare_g14c']] } } },
    rights: { paras: { insertAfter: { 0: [[LEGAL_DRAFTS_V12_RIGHTS, 'expansion_v12']] } } },
  } },
  'cgu-citoyen': { addSections: { use: [PUBLISHING_SECTION] }, sections: G14C_CGU_SECTIONS },
});
/** the § 3 bis items of notice v11 (P4 … P11), some of which move to § 3 in v13 */
const V11_LATER = /** @type {string[]} */ (/** @type {any} */ (docOf(LEGAL_DRAFT_DOCUMENTS_V11, 'notice-confidentialite').sections.find((x) => x.id === 'purposes-later')).items);
export const LEGAL_DRAFTS_V13_CHANGES = Object.freeze({
  'notice-confidentialite': { addSections: { 'purposes-later': [PARTICIPATION_SECTION], language: [MODERATION_SECTION] }, sections: {
    status: { paras: { replace: { 0: [LEGAL_DRAFTS_V13_STATUS_PARAGRAPH, 'p1_v13'] }, insertAfter: { 0: [[LEGAL_DRAFTS_V12_STATUS_PARAGRAPH, 'expansion_v12']] } } },
    // P4, P5, P7 move from § 3 bis to § 3 word for word (their translations are copied under the new keys); P11 without « (désactivé) »
    purposes: { paras: { insertAfter: { 2: G14C_PURPOSE_PARAS } }, items: { replace: { 4: [LEGAL_DRAFTS_V13_P4P, 'p4p_v13'] },
      insertAfter: { 4: [[V11_LATER[0], 'p4_v13'], [V11_LATER[1], 'p5_v13'], [V11_LATER[4], 'p7_v13'], [LEGAL_DRAFTS_V13_P11, 'p11_v13'], [LEGAL_DRAFTS_G14C_P10C, 'p10c_g14c']],
        11: [...G14C_PURPOSE_ITEMS, [LEGAL_DRAFTS_G14C_P23, 'p23_g14c']] } } },
    // P10b/P10c (§ 3 bis) becomes P10b only: the browser notifications (P10c) open with ADA Pro
    'purposes-later': { items: { remove: [0, 1, 4, 8], replace: { 7: [LEGAL_DRAFTS_G14C_P10B, 'p10b_g14c'] } } },
    retention: { items: { insertAfter: { 16: [...RETENTION_V12, ...LEGAL_DRAFTS_G14C_RETENTION, [LEGAL_DRAFTS_V13_APPOINTMENTS_RETENTION, 'appointments_v13'],
      [LEGAL_DRAFTS_V13_OUTLOOK_RETENTION, 'outlook_v13'], ...LEGAL_DRAFTS_G14C_PRO_RETENTION] },
      replace: { 17: [LEGAL_DRAFTS_V13_NOT_OPEN, 'i14_v13'] } } },
    recipients: { paras: { insertAfter: { 0: [[LEGAL_DRAFTS_V12_RECIPIENTS, 'expansion_v12']] }, replace: { 2: [LEGAL_DRAFTS_V13_RECIPIENTS, 'p2_v13'] } } },
    processors: { paras: { insertAfter: { 0: [[LEGAL_DRAFTS_V13_VIDEO_DATA, 'video_v13']] } },
      items: { replace: { 3: [LEGAL_DRAFTS_V13_MAILJET, 'i4_v13'], 4: [LEGAL_DRAFTS_V13_MICROSOFT, 'i5_v13'] }, insertAfter: { 5: [[LEGAL_DRAFTS_V13_VIDEO_PROCESSOR, 'provider_v13'], ...G14C_PROCESSORS] } } },
    transfers: { paras: { insertAfter: { 0: [[LEGAL_DRAFTS_V13_VIDEO_TRANSFER, 'video_v13'], [LEGAL_DRAFTS_G14C_TRANSFER, 'cloudflare_g14c'], [LEGAL_DRAFTS_G14C_PUSH_TRANSFER, 'push_g14c']] } } },
    rights: { paras: { insertAfter: { 0: [[LEGAL_DRAFTS_V12_RIGHTS, 'expansion_v12']] } } },
    booking: { title: ['9. Quand vous demandez un rendez-vous', 'title_v13'],
      paras: { replace: Object.fromEntries(LEGAL_DRAFTS_V13_BOOKING.map((t, i) => [i, [t, `p${i + 1}_v13`]])) } },
    art14: { paras: { replace: { 2: [LEGAL_DRAFTS_V13_PRO_ACCOUNT_PARAGRAPH, 'p3_v13'] } } },
  } },
});
/** withChanges + new sections inserted after the section they follow @param {any} changes @param {string} version @returns {(d: DraftDocument) => DraftDocument} */
const withSections = (changes, version) => (d) => {
  const doc = withChanges(changes, version)(d);
  const c = changes[d.id]; const add = c.addSections || {};
  const titled = doc.sections.map((s) => (c.sections[s.id]?.title ? { ...s, title: c.sections[s.id].title[0], titleKey: c.sections[s.id].title[1] } : s));
  return { ...doc, ...(c.intro ? { intro: c.intro[0], introKey: c.intro[1] } : {}), sections: titled.flatMap((s) => [s, ...(add[s.id] || []).map((/** @type {any} */ x) => ({ ...x, ...(x.items ? { items: [...x.items], itemKeys: { ...x.itemKeys } } : {}),
    ...(x.paras ? { paras: [...x.paras], paraKeys: { ...x.paraKeys } } : {}) }))]) };
};
/** @type {DraftDocument[]} the citizen terms (from v10) and the privacy notice (from v10: no ADA Pro text) — X04 / X01 / X02 opening */
export const LEGAL_DRAFT_DOCUMENTS_V12 = [
  withSections(LEGAL_DRAFTS_V12_CHANGES, LEGAL_DRAFTS_V12)(docOf(LEGAL_DRAFT_DOCUMENTS_V10, 'cgu-citoyen')),
  withSections(LEGAL_DRAFTS_V12_CHANGES, LEGAL_DRAFTS_V12)(docOf(LEGAL_DRAFT_DOCUMENTS_V10, 'notice-confidentialite')),
];
/** @type {DraftDocument[]} the privacy notice (from v11) — approved (23/11/2026) for the ADA Pro opening */
export const LEGAL_DRAFT_DOCUMENTS_V13 = [withSections(LEGAL_DRAFTS_V13_CHANGES, LEGAL_DRAFTS_V13)(docOf(LEGAL_DRAFT_DOCUMENTS_V11, 'notice-confidentialite'))];

/*
 * cgu-professionnel v10-2026-11-23 and conditions-structures v9-2026-11-23 — G14 (owner decision 23/11/2026): ADA Pro opens WITHOUT a pilot structure, by
 * the public sign-up of a structure verified by the operator on an official source (api/_handlers/pro/auth/register.js; verification and MFA invitation:
 * branch g14-pro, api/_services/pro-mfa-invitation.js « Vérifier et activer »), with appointments, video (8x8 JaaS) and Outlook free / busy. Only the
 * statements that the opening makes false are removed or adjusted; no new obligation (owner condition). The signed-convention precondition of the
 * appointments is dropped by owner decision. Opened with notice-confidentialite v13-2026-11-23. APPROVED by the owner on 23/11/2026 (OWNER_VALIDATED).
 *  cgu-professionnel      intro_v10 / account.i1_v10: sign-up of the structure besides the invitation; appointments.title_v10 / p1_v10: no « pas encore
 *                         ouverte »; p3_v10: video offered by the structure (8x8, see the notice); p4_v10: Outlook free / busy only; data.p1_v10: + Outlook.
 *  conditions-structures  intro_v9: appointments open, « aucune structure ne les a signées » removed; agreement.title_v9 / p1_v9: no convention, no referent;
 *                         roles.p1_v9 / p2_v9: present tense, « coordonnées » removed (the structure receives no name, address or phone: rdv.js values,
 *                         pro appointments list without citizenEmailSnapshot); commitments.i1_v9; end.p1_v9: no notice period « fixé dans la convention ».
 */
export const LEGAL_DRAFTS_PRO_V10 = 'v10-2026-11-23';
export const LEGAL_DRAFTS_PRO_V10_DOCUMENT_IDS = Object.freeze(['cgu-professionnel']);
export const LEGAL_DRAFTS_STRUCTURES_V9 = 'v9-2026-11-23';
export const LEGAL_DRAFTS_STRUCTURES_V9_DOCUMENT_IDS = Object.freeze(['conditions-structures']);
export const LEGAL_DRAFTS_PRO_V10_CHANGES = Object.freeze({
  'cgu-professionnel': { intro: ["Ces conditions s'appliquent aux professionnels qui utilisent un compte ADA Pro, créé sur invitation d'un administrateur de leur structure ou de l'exploitant, ou ouvert par l'inscription de leur structure.", 'intro_v10'], sections: {
    account: { items: { replace: { 0: ["Le compte est créé sur invitation envoyée à votre adresse électronique professionnelle par un administrateur de votre structure ou par l'exploitant (par exemple pour le premier administrateur d'une structure), ou à la suite d'une demande d'inscription de votre structure faite par vous-même, avec son nom, son numéro SIRET, votre adresse électronique professionnelle, un mot de passe et votre acceptation des présentes conditions. Dans ce cas, le compte ne donne accès à rien tant que l'exploitant n'a pas vérifié la structure sur une source officielle et activé son espace ; vous recevez alors un e-mail pour activer votre accès avec la double authentification. Si la demande est refusée, le compte est désactivé et la preuve de votre acceptation est gardée. Le compte est personnel : ne le partagez pas.", 'i1_v10'] } } },
    appointments: { title: ['4. Rendez-vous', 'title_v10'], paras: {
      replace: {
        0: ["Lorsque la prise de rendez-vous est ouverte pour votre structure, vous confirmez, proposez un autre créneau ou refusez les demandes qui vous sont adressées, dans un délai raisonnable, et vous tenez vos créneaux à jour.", 'p1_v10'],
        2: ["Si votre structure propose la visioconférence pour un rendez-vous, son traitement et son prestataire (8x8) sont décrits dans la notice de confidentialité.", 'p3_v10'],
      },
      insertAfter: { 2: [["Si vous connectez votre calendrier Outlook, seules vos plages occupées ou libres sont lues, pour ne pas proposer un créneau où vous êtes occupé ; rien n'est écrit dans votre calendrier. Vous pouvez le déconnecter à tout moment.", 'p4_v10']] },
    } },
    data: { paras: { replace: { 0: ["Pour votre compte, la plateforme traite votre adresse électronique professionnelle, votre rôle, votre structure, votre mot de passe sous forme hachée (irréversible), le secret de votre double authentification, le journal de vos actions et vos préférences de notification, ainsi que, si vous les indiquez, votre nom affiché et votre fonction. Lorsque la prise de rendez-vous est ouverte pour votre structure, elle traite aussi vos créneaux et, si vous connectez votre calendrier Outlook, les jetons de connexion chiffrés et vos plages occupées ou libres. Ces traitements reposent sur l'exécution des présentes conditions (article 6, 1, b du RGPD) et, pour la sécurité des comptes et le journal des actions, sur l'intérêt légitime de l'exploitant et de votre structure à protéger les accès (article 6, 1, f). La notice de confidentialité les décrit (section 3, P4p et P11), avec leurs durées (section 4) et la façon d'exercer vos droits (section 8).", 'p1_v10'] } } },
  } },
});
export const LEGAL_DRAFTS_STRUCTURES_V9_CHANGES = Object.freeze({
  'conditions-structures': { intro: ["Ces conditions décrivent les règles proposées aux structures (associations, services publics, établissements) qui figurent dans l'annuaire, dont l'équipe utilise des comptes ADA Pro ou qui reçoivent des demandes de rendez-vous.", 'intro_v9'], sections: {
    agreement: { title: ['2. Raccordement aux rendez-vous', 'title_v9'], paras: { replace: { 0: ["Une structure reçoit des demandes de rendez-vous lorsqu'elle a ouvert la prise de rendez-vous dans son espace ADA Pro. Le raccordement est gratuit : aucune somme n'est versée par la structure ni à la structure.", 'p1_v9'] } } },
    roles: { paras: { replace: {
      0: ["La structure est responsable de son propre traitement pour ce qu'elle reçoit (demandes et, lorsque cette fonction est ouverte, message accepté par la personne), dans ses dossiers et selon ses obligations.", 'p1_v9'],
      1: ["Pour la gestion d'une demande de rendez-vous ou d'une orientation sociale dans la plateforme, l'exploitant et la structure sont responsables conjoints (RGPD, art. 26). Leur accord est le suivant : l'exploitant fait fonctionner la plateforme et traite les demandes d'exercice des droits qui lui sont adressées par son intermédiaire ; la structure est responsable du rendez-vous ou de l'accompagnement lui-même et de ses suites en dehors de la plateforme. Les personnes peuvent exercer leurs droits auprès de l'un ou de l'autre. L'essentiel de cet accord est mis à leur disposition dans la notice de confidentialité (section 9).", 'p2_v9'],
    } } },
    commitments: { items: { replace: { 0: ['Répondre aux demandes de rendez-vous dans un délai raisonnable et tenir ses créneaux à jour.', 'i1_v9'] } } },
    end: { paras: { replace: { 0: ["Chaque partie peut mettre fin au raccordement. Les données sont ensuite traitées selon les durées indiquées dans la notice de confidentialité.", 'p1_v9'] } } },
  } },
});
/** @type {DraftDocument[]} the professional terms (from v9-2026-11-22) — ADA Pro opening */
export const LEGAL_DRAFT_DOCUMENTS_PRO_V10 = [withSections(LEGAL_DRAFTS_PRO_V10_CHANGES, LEGAL_DRAFTS_PRO_V10)(docOf(LEGAL_DRAFT_DOCUMENTS_V9_PRO, 'cgu-professionnel'))];
/** @type {DraftDocument[]} the structure conditions (from v8) — ADA Pro opening */
export const LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V9 = [withSections(LEGAL_DRAFTS_STRUCTURES_V9_CHANGES, LEGAL_DRAFTS_STRUCTURES_V9)(docOf(LEGAL_DRAFT_DOCUMENTS_V8, 'conditions-structures'))];

/*
 * G14-R3 (24/11/2026, founder's yes to preparing the release-3 package) — notice-confidentialite v14-2026-11-24 and cgu-citoyen v13-2026-11-24, for the
 * opening of « Mon foyer » (C03, citizen.household), the trusted persons (C23, citizen.delegations), the minor ↔ legal guardian link in its guarded form
 * (C05, citizen.guardians: minors' own accounts stay closed, no NEW link can be declared — api/_services/guardianship.js MINOR_ACCOUNTS_CLOSED) and the
 * Académie / events (X04, community.events: its texts are already in notice v12 / v13, § 3 ter and § 4, approved on 23/11/2026 — nothing new here).
 * APPROVED by the owner on 24/11/2026 (verbatim: CONTROL/master/completion/R3_OWNER_APPROVAL_2026-11-24.md; OWNER_VALIDATED — the controller's own
 * approval, not a lawyer's or an expert's review). Still drafts in a build until VITE_LEGAL_DOCS_APPROVED_VERSION names them (draftVisibility). Master:
 * CONTROL/master/completion/R3_HANE_VEKALET_ETKINLIK_FR.md. Facts read in the code (branch g14-r3c, from f357f6d):
 *  C03  api/_services/citizen-account.js addHouseholdMember: relation in HOUSEHOLD_RELATIONS, optional age band (AGE_BAND_KEYS), optional label ≤ 30
 *       characters, MAX_HOUSEHOLD = 12; read only when citizen.household is open; shown on /compte/profil, in the export, deleted with the account.
 *  C23  api/_services/delegation.js: invitation by e-mail (Mailjet), INVITE_DAYS = 7, DELEGATION_DURATIONS 30 / 90 / 180 / 365, scopes limited to the
 *       parts open on the service (RDV_READ with citizen.booking; PARCOURS_READ needs ADA_PARCOURS_DELEGATE_READ=on; COFFRE_LIST needs the vault — HDS,
 *       closed), roles TUTEUR / CURATEUR / REPRESENTANT stay PROOF_REQUIRED (open nothing), every view logged (DelegationAccessEvent), either side ends it.
 *  C05  guardianship.js: links are declared from a minor's account only; no strong method configured (POLICY_PENDING): a link has no effect.
 *  Durations of C23 / C05: DECIDED by the owner on 24/11/2026 (retention-policy.js DELEGATION_* / GUARDIAN_LINK_REVOKED_DAYS, decidedOn).
 *  v14 notice  = notice v13 (in force since release 2) + § 3 P24 / P25 / P26, § 4 three items and the « not open » list without « membres du foyer »,
 *                § 5 one paragraph, § 6 Mailjet item (+ invitations of trusted persons), § 8 one paragraph.
 *  v13 cgu     = cgu-citoyen v12 + § 5 two items (Mon foyer; trusted persons — the trusted person's obligations are new) and the corrections of the
 *                statements that the release-2 opening of appointments made false (§ 5 item 1, § 6, § 7 item 3).
 */
export const LEGAL_DRAFTS_R3_NOTICE = 'v14-2026-11-24';
export const LEGAL_DRAFTS_R3_CGU = 'v13-2026-11-24';
export const LEGAL_DRAFTS_R3_NOTICE_DOCUMENT_IDS = Object.freeze(['notice-confidentialite']);
export const LEGAL_DRAFTS_R3_CGU_DOCUMENT_IDS = Object.freeze(['cgu-citoyen']);
export const LEGAL_DRAFTS_R3_STATUS = 'APPROVED — approuvée le 24/11/2026 par le responsable, à mettre en vigueur à l’ouverture de la release 3 (foyer, personnes de confiance, lien avec un représentant légal, protection juridique d’un majeur, événements, messagerie des rendez-vous, rendez-vous sur le site d’une structure, espace des institutions, Mon Coffre chez un hébergeur HDS), avec cgu-professionnel v11-2026-11-24 ; conditions-structures v9-2026-11-23 inchangées';
export const LEGAL_DRAFTS_R3_P24 = "P24 — Mon foyer (lorsque cette fonction est ouverte) : si vous le souhaitez, vous décrivez dans votre profil les personnes qui vivent avec vous, 12 au plus : pour chacune, le lien (conjoint ou partenaire, enfant, parent, frère ou sœur, autre), une tranche d'âge facultative et un nom court facultatif (30 caractères au plus). N'y indiquez ni nom complet ni information sur la santé. Ces informations ne servent qu'à vous les montrer, dans votre espace et dans la copie de vos données ; elles ne sont transmises à personne. Base : exécution des conditions d'utilisation (art. 6, 1, b) ; pour les personnes que vous décrivez, qui n'ont pas de compte, intérêt légitime (art. 6, 1, f) : vous permettre de garder la composition de votre foyer avec le minimum d'informations.";
export const LEGAL_DRAFTS_R3_P25 = "P25 — Personnes de confiance (lorsque cette fonction est ouverte) : vous pouvez inviter une personne, par son adresse électronique, à consulter en lecture seule les parties de votre espace que vous choisissez parmi celles qui sont ouvertes (à ce jour, vos rendez-vous à venir : date, heure, structure et état), pour 30, 90, 180 ou 365 jours. Sont traités : l'adresse de la personne invitée, le rôle que vous indiquez, les parties choisies, les dates et le journal de chaque consultation, que vous voyez. L'invitation lui est envoyée par e-mail avec votre adresse électronique ; elle est valable 7 jours et ne peut être acceptée que depuis un compte dont l'adresse vérifiée est celle invitée. Chacun de vous deux voit l'adresse électronique de l'autre et peut mettre fin à la délégation à tout moment. Un rôle de tuteur, de curateur ou de représentant indiqué ici n'ouvre aucun accès : une mesure de protection juridique se déclare à part (P27). Base : votre consentement (art. 6, 1, a) ; pour la personne invitée, intérêt légitime (art. 6, 1, f) à recevoir votre invitation et à y répondre.";
export const LEGAL_DRAFTS_R3_P26 = "P26 — Lien avec un représentant légal (lorsque cette fonction est ouverte) : il relie le compte d'une personne mineure au compte d'un parent ou d'un autre représentant légal. Les comptes de personnes mineures ne sont pas ouverts : aucun nouveau lien ne peut être créé. Pour un lien qui existerait déjà, sont traités les deux comptes reliés, l'état du lien et la preuve de chaque étape ; chacune des deux personnes peut le retirer à tout moment. Une confirmation par e-mail ne prouve pas l'autorité parentale ; aucune vérification renforcée n'est en place et le lien n'a aucun effet sur le compte. Base : intérêt légitime (art. 6, 1, f) : permettre à chacun de voir et de retirer un lien existant.";
/*
 * G14-R3G (24/11/2026, same release-3 package, SAME draft versions v14 / v13 — extended, not a new version): the representative of a protected adult
 * (tutelle, curatelle, habilitation familiale, mandat spécial; a relative or an MJPM), capability citizen.legal_protection. Facts read in the code (branch
 * g14-r3g): api/_services/legal-protection.js (declaration with password, verification by an administrator who examines the decision OUTSIDE the platform,
 * facts only + HMAC of the case number, powers ACT / CONFIRM by measure, areas RDV / PARCOURS, sensitive steps hidden, contest = suspension, expiry at
 * validUntil, SPECIAL_REVIEW_DAYS 365), durations DECIDED (retention-policy.js LEGAL_PROTECTION_*, decidedOn 2026-11-24). Sources and analysis:
 * CONTROL/master/completion/R3_KORUMA_TEMSIL_FR.md. APPROVED by the owner on 24/11/2026 (OWNER_VALIDATED; no lawyer or expert review is claimed): basis
 * art. 6, 1, f; the existence of a measure is treated as data concerning health (art. 9), condition art. 9, 2, f (owner decision, not a legal opinion).
 */
export const LEGAL_DRAFTS_R3_P27 = "P27 — Protection juridique d'un majeur (lorsque cette fonction est ouverte) : la personne qu'un juge a désignée pour protéger un adulte (tuteur, curateur, personne habilitée dans le cadre d'une habilitation familiale, mandataire spécial d'une sauvegarde de justice), qu'elle soit un proche ou un mandataire judiciaire à la protection des majeurs, peut déclarer cette décision depuis son propre compte. Sont traités : les deux comptes reliés ; la qualité du représentant (proche ou mandataire, sa forme d'exercice et, s'il les indique, le SIRET et la structure) ; les informations tirées de la décision : la mesure, représentation ou assistance, protection de la personne ou des biens, le tribunal, la date de la décision et sa date de fin ; le numéro du dossier au tribunal, s'il est donné, sous une forme chiffrée qui ne permet pas de le relire ; l'état du lien et l'enregistrement de sa vérification (date, administrateur, méthode, courte note) ; le journal de ce que le représentant consulte, demande ou fait. La décision elle-même n'est ni envoyée ni conservée par le service : un administrateur l'examine en dehors de la plateforme (original, copie délivrée par le tribunal ou confirmation du greffe) ; aucun document du tribunal n'est traité par un outil d'intelligence artificielle et aucun certificat médical n'est demandé. Avant cette vérification, la déclaration n'ouvre aucun accès ; la personne protégée la voit dans son espace et peut signaler qu'elle ne reconnaît pas le déclarant. Après vérification, et seulement jusqu'à la date de fin de la mesure, le représentant consulte les parties couvertes par la décision parmi celles qui sont ouvertes (rendez-vous à venir ; Mon Parcours, sans les étapes sensibles) ; selon la mesure, il agit dans ces parties (tutelle, habilitation familiale générale avec représentation) ou demande à la personne de confirmer chaque action (curatelle, habilitation avec assistance ou spéciale, mandat spécial). Il ne se connecte jamais à votre compte et n'accède jamais à Mon Coffre ni à la sécurité du compte. La personne protégée garde l'accès à son compte, voit tout ce qui est consulté ou fait et peut signaler à tout moment un désaccord : le lien est alors suspendu jusqu'à son examen. L'existence d'une mesure peut révéler indirectement l'état de santé d'une personne : elle n'est visible que de la personne, de son représentant et de l'administrateur. Base : intérêt légitime (art. 6, 1, f) : permettre à la personne désignée par le juge d'exercer sa mission dans le service et protéger la personne protégée contre une déclaration fausse. L'existence de la mesure étant traitée comme une donnée concernant la santé, son enregistrement repose aussi sur l'art. 9, 2, f (constatation, exercice ou défense d'un droit en justice).";
export const LEGAL_DRAFTS_R3_LP_RETENTION = Object.freeze(["Protection juridique : une déclaration jamais vérifiée est supprimée 90 jours après avoir été faite ; une déclaration refusée, 90 jours après le refus ; un lien terminé ou expiré, 12 mois après sa fin ; tout est effacé avec le compte de l'une des deux personnes. Le journal de ce que le représentant a consulté, demandé ou fait est gardé 1 an.", 'legal_protection_v14']);
export const LEGAL_DRAFTS_R3_LP_RECIPIENTS = "Si votre représentant désigné par un juge a déclaré sa mission, l'administrateur du service voit cette déclaration et vos deux adresses électroniques pour la vérifier ; une fois la décision vérifiée, votre représentant voit les parties de votre espace qu'elle couvre (section 3, P27).";
export const LEGAL_DRAFTS_R3_LP_RIGHTS = "Signaler que vous ne reconnaissez pas une personne déclarée comme votre représentant, ou que vous n'êtes pas d'accord avec ce qu'elle fait : depuis « Protection juridique », à tout moment ; le lien est suspendu jusqu'à son examen par l'administrateur.";
/** cgu-citoyen v13: § 5, the obligations of the declared representative */
export const LEGAL_DRAFTS_R3_CGU_LEGAL_PROTECTION = "Protection juridique (lorsque cette fonction est ouverte) : si un juge vous a désigné pour protéger un adulte (tutelle, curatelle, habilitation familiale, mandat spécial), vous pouvez le déclarer depuis votre propre compte. Vous ne déclarez qu'une décision qui existe, qui vous désigne et qui est en cours ; vous la montrez à l'administrateur quand il vous le demande ; vous n'utilisez l'accès que dans les limites de votre mission et dans l'intérêt de la personne, en l'informant de ce que vous faites ; vous mettez fin au lien quand votre mission se termine. Une fausse déclaration met fin au lien et peut entraîner la suspension de votre compte. Le service vérifie seulement l'existence de la décision ; il ne contrôle pas la façon dont la mesure est exercée, qui relève du juge.";
export const LEGAL_DRAFTS_R3_RETENTION = Object.freeze([
  ["Mon foyer : gardé tant que vous le gardez ; vous pouvez retirer une personne à tout moment ; effacé avec votre compte.", 'household_v14'],
  ["Personnes de confiance : une invitation restée sans réponse est supprimée, avec l'adresse invitée, 30 jours après son expiration ; une délégation terminée, refusée ou expirée est supprimée, avec le journal des consultations, 12 mois après sa fin ; tout est effacé avec votre compte.", 'delegations_v14'],
  ["Lien avec un représentant légal : un lien retiré est supprimé 30 jours après son retrait ; la preuve de chaque étape suit la règle des décisions de consentement ci-dessus.", 'guardians_v14'],
]);
export const LEGAL_DRAFTS_R3_NOT_OPEN = "Fonctions pas encore ouvertes (notamment message facultatif, rappel la veille par e-mail, orientations de dossiers entre professionnels, historique de consultation, favoris) : leurs durées seront annoncées dans cette notice avant leur ouverture.";
export const LEGAL_DRAFTS_R3_RECIPIENTS = "Une personne de confiance que vous avez invitée voit, en lecture seule et pendant la durée choisie, les parties de votre espace que vous lui avez ouvertes et votre adresse électronique (section 3, P25).";
export const LEGAL_DRAFTS_R3_MAILJET = "Mailjet (groupe Sinch) : envoi des e-mails de service (vérification de l'adresse, mot de passe, avis du compte, invitations des personnes de confiance, invitations et avis des comptes professionnels et, pour les contenus publiés, accusés de réception des signalements, décisions de modération et réponses aux contestations) ; données hébergées par Google Cloud à Francfort (Allemagne) et Saint-Ghislain (Belgique).";
export const LEGAL_DRAFTS_R3_RIGHTS = "Retirer une personne de votre foyer, mettre fin à une délégation (donnée ou reçue) ou retirer un lien avec un représentant légal : depuis votre espace, à tout moment. Le journal des consultations de chaque délégation que vous avez donnée y est visible.";
/** cgu-citoyen v13: § 5 */
export const LEGAL_DRAFTS_R3_CGU_ACCOUNT_I1 = "Un compte vous donne accès à votre espace personnel (Mon Espace). Il est nécessaire pour demander un rendez-vous.";
export const LEGAL_DRAFTS_R3_CGU_HOUSEHOLD = "Mon foyer (lorsque cette fonction est ouverte) : vous pouvez y décrire les personnes qui vivent avec vous (lien, tranche d'âge, nom court facultatif). N'indiquez que ce qui vous est utile, ni nom complet ni information sur la santé ; ces informations ne sont visibles que par vous.";
export const LEGAL_DRAFTS_R3_CGU_TRUSTED = "Personnes de confiance (lorsque cette fonction est ouverte) : vous choisissez qui vous invitez, ce que la personne peut consulter, en lecture seule, et pour combien de temps ; vous pouvez y mettre fin à tout moment. Si vous êtes la personne de confiance, vous utilisez cet accès seulement pour aider la personne qui vous l'a donné, vous ne transmettez pas ce que vous voyez sans son accord et vous y mettez fin si elle vous le demande. Une délégation ne remplace ni une tutelle, ni une curatelle, ni un mandat.";
/** cgu-citoyen v13: § 6 and § 7, the statements made false by the release-2 opening of appointments (notice v13 § 9) */
export const LEGAL_DRAFTS_R3_CGU_APPOINTMENTS = Object.freeze([
  ['6. Les rendez-vous', 'title_v13'],
  ["La demande de rendez-vous se fait depuis votre compte, auprès des structures qui l'ont ouverte.", 'p1_v13'],
  ["Selon le choix de la structure, le rendez-vous est confirmé aussitôt, ou la structure confirme, propose un autre créneau ou refuse. Elle peut aussi modifier ou annuler un rendez-vous ; vous en êtes informé dans votre espace.", 'p2_v13'],
  ["Vous pouvez annuler votre demande ou votre rendez-vous depuis votre espace. Prévenez le plus tôt possible.", 'p3_v13'],
  ["Le message joint à une demande n'est pas encore ouvert. Lorsqu'il le sera, il sera facultatif et ne sera transmis qu'avec votre accord, que vous pourrez retirer à tout moment depuis votre espace.", 'p5_v13'],
]);
export const LEGAL_DRAFTS_R3_CGU_USE_I3 = "N'utilisez pas de programme pour extraire le contenu en masse ou pour utiliser une fonction du service de façon automatisée, y compris la réservation de créneaux.";
/*
 * G14-R3 follow-up (24/11/2026, SAME draft versions notice-confidentialite v14-2026-11-24 and cgu-citoyen v13-2026-11-24 — extended, not new versions; a
 * NEW draft cgu-professionnel v11-2026-11-24 because the professional obligations change): what the release-3 agents found missing in the texts —
 * appointment messaging (capability messaging.conversations, api/_services/messaging-policy.js; server-side encryption api/lib/crypto.js, not end to end;
 * retention E9 RDV_CONVERSATION_DAYS 730; attachments closed without HDS; in-thread « Signaler », api/_services/message-report.js), the places' own booking
 * pages (api/lib/external-booking.js, src/components/ExternalBookingBlock.jsx: no personal data in the link, no referrer, admin review), the partner
 * referral bridge (api/lib/partner-adapter: state, reason code, due date, opaque id; no partner connected), the institution space (InstitutionAccount,
 * AuditLog A18; durations DECIDED 24/11/2026 in retention-policy.js), Mon Coffre at Scalingo HDS (services/hds, branch g14-r3f; drafts of
 * CONTROL/master/completion/R3_HDS_AIPD_CONSENTEMENT_PROJET_FR.md). APPROVED by the owner on 24/11/2026 (OWNER_VALIDATED; no lawyer or expert review is
 * claimed), with cgu-professionnel v11-2026-11-24; conditions-structures v9-2026-11-23 unchanged.
 */
export const LEGAL_DRAFTS_R3_P28 = "P28 — Mon Coffre (lorsqu'il est ouvert) : vous pouvez y conserver vos propres documents pour vos démarches. Ils sont chiffrés dans votre navigateur, avec une phrase secrète que vous seul connaissez, avant tout envoi : ni AccesDirectAide ni l'hébergeur ne peuvent les lire (chiffrement de bout en bout). Ils sont conservés en France par Scalingo SAS, hébergeur certifié pour les données de santé (certificat HDS n° 38436), dans un service séparé du reste du site. Si vous perdez votre phrase secrète, vos documents ne peuvent pas être récupérés. L'hébergeur voit seulement un identifiant de votre compte qui ne vous nomme pas, la taille des fichiers chiffrés, leurs dates et un journal des accès sans contenu. Base : exécution des conditions d'utilisation (art. 6, 1, b). Documents qui contiennent des informations sur votre santé : seulement si vous l'acceptez en cochant une case distincte, jamais pré-cochée — consentement explicite (art. 9, 2, a), que vous pouvez retirer à tout moment dans Mon Coffre ; sans ce consentement, vous pouvez utiliser Mon Coffre pour vos autres documents.";
export const LEGAL_DRAFTS_R3_P29 = "P29 — Messagerie d'un rendez-vous (lorsque cette fonction est ouverte) : lorsque la structure de votre rendez-vous la propose, vous et cette structure pouvez échanger des messages écrits au sujet de ce rendez-vous. Sont traités : le texte des messages (2 000 caractères au plus), leur date, l'expéditeur (vous ou la structure) et l'état de lecture. Les messages sont lus par les membres de cette structure qui ont un compte ADA Pro. Ils sont chiffrés sur nos serveurs avec une clé que détient le service : ce n'est pas un chiffrement de bout en bout ; l'exploitant ne lit pas les conversations. Un nouveau message vous est signalé dans votre espace et, selon vos préférences, par e-mail, sans son contenu. Les pièces jointes ne sont pas ouvertes tant que les fichiers ne peuvent pas être conservés chez un hébergeur certifié pour les données de santé. N'écrivez pas d'information sur votre santé ni de numéro de document d'identité. Vous pouvez signaler un message depuis la conversation : l'exploitant reçoit la catégorie choisie et les références de la conversation, jamais le texte. Base : exécution des conditions d'utilisation (art. 6, 1, b).";
export const LEGAL_DRAFTS_R3_MESSAGING_RETENTION = Object.freeze(["Messagerie d'un rendez-vous : une conversation est supprimée 2 ans après son dernier message, ou plus tôt, lorsque le rendez-vous est anonymisé ; elle est effacée avec votre compte. Signalement d'un message : supprimé 12 mois après son traitement.", 'messaging_v14']);
export const LEGAL_DRAFTS_R3_VAULT_RETENTION = Object.freeze(["Mon Coffre : vos documents sont gardés jusqu'à ce que vous les supprimiez ou que votre compte soit effacé (Mon Coffre est effacé en premier). Les copies de sauvegarde de l'hébergeur suivent sa durée de rotation (à confirmer par écrit par Scalingo) ; un document supprimé ne peut pas réapparaître après une restauration.", 'vault_v14']);
export const LEGAL_DRAFTS_R3_SCALINGO = "Scalingo SAS (France) : hébergement de Mon Coffre, lorsqu'il est ouvert, dans un service séparé, en France (région osc-fr1), sous son certificat d'hébergeur de données de santé n° 38436 ; il ne conserve que des documents chiffrés qu'il ne peut pas lire.";
export const LEGAL_DRAFTS_R3_MESSAGING_RECIPIENTS = "Si vous échangez des messages au sujet d'un rendez-vous, les membres de la structure de ce rendez-vous qui ont un compte ADA Pro les lisent (section 3, P29).";
export const LEGAL_DRAFTS_R3_PARTNERS = "Outil d'un partenaire : lorsque les orientations entre professionnels seront ouvertes (section 3 bis, P8), une structure partenaire pourra recevoir dans son propre outil l'état d'une orientation qui lui est adressée (état, code de motif, échéance, avec un identifiant qui ne vous nomme pas), sans votre identité, ni dossier, ni document. Partenaires connectés de cette façon : aucun à ce jour ; leur liste sera publiée ici avant toute connexion.";
export const LEGAL_DRAFTS_R3_VAULT_RIGHTS = "Mon Coffre : télécharger vos documents (déchiffrés dans votre navigateur), supprimer un document ou retirer votre consentement pour les documents de santé, depuis Mon Coffre, à tout moment. Une conversation de rendez-vous : signaler un message depuis la conversation.";
export const LEGAL_DRAFTS_R3_EXTERNAL_BOOKING = "Rendez-vous sur le site d'une structure : certaines structures prennent leurs rendez-vous sur leur propre système ou sur une plateforme de rendez-vous de l'administration (par exemple RDV Solidarités). Leur fiche peut alors afficher un lien « Rendez-vous sur leur site », vérifié au préalable par un administrateur. En le suivant, vous quittez AccesDirectAide : aucune donnée vous concernant ne lui est transmise par AccesDirectAide, le lien ne contient aucune donnée personnelle et n'indique pas la page d'où vous venez. Ce n'est pas un rendez-vous pris sur AccesDirectAide et ce lien ne signifie aucun partenariat : le site ouvert traite vos données selon ses propres conditions et sa propre politique de confidentialité.";
export const LEGAL_DRAFTS_R3_INSTITUTIONS = Object.freeze([
  ['14. Utilisateurs de l’espace des institutions', 'title_v14'],
  ["L'espace des institutions permet à une collectivité ou à un organisme public qui a signé une convention avec l'exploitant de consulter des statistiques agrégées sur son territoire, sans aucune donnée sur une personne (petits nombres masqués, trimestres clos seulement). Aucune convention n'est signée à ce jour. Cette section s'applique à cet espace lorsqu'il est ouvert.", 'p1_v14'],
  ["Pour chaque utilisateur désigné par l'institution, sont traités : son adresse électronique professionnelle, le nom de l'organisation et son territoire, l'état du compte et la convention, le mot de passe sous forme hachée (irréversible), les échecs de connexion et le verrouillage temporaire, le lien de réinitialisation du mot de passe (sous forme d'empreinte), la date de la dernière connexion, ainsi que le journal des connexions et des statistiques consultées.", 'p2_v14'],
  ["Finalité : donner l'accès prévu par la convention et le sécuriser. Base : intérêt légitime (art. 6, 1, f) de l'exploitant et de l'institution à exécuter la convention et à protéger l'accès. Destinataires : l'exploitant ; Vercel et Neon comme prestataires (section 6). Aucun transfert de ces données n'est fait par l'exploitant hors de l'Union européenne, en dehors de ce que la section 7 indique pour ces prestataires.", 'p3_v14'],
  ["Durées : le compte est gardé tant que la convention est en vigueur ; un compte suspendu (convention terminée, ou suspension par un administrateur) est examiné en vue de sa suppression 12 mois après la dernière connexion ; une convention terminée est gardée 5 ans après sa fin, comme preuve de ce qui a été convenu ; le journal des connexions et des statistiques consultées est gardé 12 mois.", 'p4_v14'],
  ["Vos droits (accès, rectification, effacement, limitation, opposition) : écrivez à {{contact}}. Vous pouvez aussi adresser une réclamation à la CNIL (www.cnil.fr).", 'p5_v14'],
]);
/** cgu-citoyen v13 */
export const LEGAL_DRAFTS_R3_CGU_VAULT = "Mon Coffre (lorsqu'il est ouvert) : vous seul connaissez la phrase secrète qui chiffre vos documents. AccesDirectAide ne peut ni la retrouver ni la réinitialiser : si vous la perdez, vos documents sont perdus. Ne conservez que vos propres documents, ou des documents qu'il vous est permis de garder.";
export const LEGAL_DRAFTS_R3_CGU_MESSAGING = "Messagerie d'un rendez-vous (lorsque cette fonction est ouverte) : lorsque la structure la propose, vous pouvez lui écrire au sujet de votre rendez-vous. Écrivez seulement ce qui est utile au rendez-vous, sans information sur votre santé ni numéro de document d'identité, et restez courtois. Vous pouvez signaler un message depuis la conversation. Les pièces jointes ne sont pas ouvertes.";
export const LEGAL_DRAFTS_R3_CGU_EXTERNAL = "Rendez-vous sur le site d'une structure (lorsque cette fonction est ouverte) : un lien « Rendez-vous sur leur site » vous emmène vers le système de rendez-vous de la structure elle-même ou d'une plateforme de rendez-vous de l'administration. Ce n'est pas un rendez-vous pris sur AccesDirectAide, ce lien ne signifie aucun partenariat, et ce sont les conditions de ce site qui s'appliquent.";
/** cgu-professionnel v11-2026-11-24 (from v10-2026-11-23): new obligations — messaging, delegate member of a partner, own booking page */
export const LEGAL_DRAFTS_PRO_V11 = 'v11-2026-11-24';
export const LEGAL_DRAFTS_PRO_V11_DOCUMENT_IDS = Object.freeze(['cgu-professionnel']);
export const LEGAL_DRAFTS_PRO_V11_MESSAGING = "Messagerie d'un rendez-vous : n'écrivez à la personne que ce qui est utile au rendez-vous (organisation, horaires, pièces à apporter) ; pas de donnée de santé, de diagnostic ni d'évaluation sociale : la messagerie n'est pas un dossier de suivi. Restez courtois ; répondez dans un délai raisonnable ou indiquez à la personne vers qui se tourner. Vous pouvez signaler un message abusif depuis la conversation.";
export const LEGAL_DRAFTS_PRO_V11_DELEGATE = "Membre délégué d'un partenaire : si votre structure relie son propre outil d'orientation à AccesDirectAide et vous désigne comme membre délégué, les réponses que cet outil envoie sont enregistrées sous votre nom, comme si vous les aviez faites dans ADA Pro. Vous veillez à ce que l'outil n'envoie que les informations prévues (état, motif, échéance), vous gardez secrète la clé de signature et vous signalez sans délai à {{contact}} toute fuite de cette clé ou tout envoi erroné. Cette connexion ne s'ouvre qu'après une convention signée.";
export const LEGAL_DRAFTS_PRO_V11_EXTERNAL = "Page de rendez-vous de votre structure : si votre structure prend ses rendez-vous sur son propre système, vous pouvez en indiquer l'adresse. Elle doit être exacte, appartenir à votre structure ou à une plateforme de rendez-vous de l'administration, commencer par https:// et ne contenir aucune donnée personnelle (ni nom, ni adresse électronique, ni numéro de téléphone, ni jeton). AccesDirectAide la vérifie avant de l'afficher et peut la refuser ou en retirer l'affichage à tout moment ; mettez-la à jour ou retirez-la quand elle ne sert plus. Ce lien ne fait pas de votre structure un partenaire d'AccesDirectAide.";
/** @type {DraftSection} the new § 14 of the notice (v14): users of the institution space */
const INSTITUTIONS_SECTION = Object.freeze({ id: 'institutions', title: LEGAL_DRAFTS_R3_INSTITUTIONS[0][0], titleKey: LEGAL_DRAFTS_R3_INSTITUTIONS[0][1],
  paras: LEGAL_DRAFTS_R3_INSTITUTIONS.slice(1).map((x) => x[0]), paraKeys: Object.fromEntries(LEGAL_DRAFTS_R3_INSTITUTIONS.slice(1).map((x, i) => [i, x[1]])) });
/*
 * Editorial adjustment of 24/11/2026 (same draft versions v14 / v13, owner instruction; CONTROL/master/completion/R3_OWNER_APPROVAL_2026-11-24.md, appended
 * note « ajustement rédactionnel du 24/11 : formulation conditionnelle, sans changement de fond »): the live audit (R3H_CANLI_UYUM_DENETIMI_TR.md § 3)
 * found the v12 texts on events (X04), testimonials (X02), community stories (X01) and the « Signaler un contenu » page described as available while
 * those surfaces are closed. Same pattern as the other release-3 passages: « (lorsque cette fonction est ouverte) » added, word for word otherwise —
 * no basis, duration or right changes.
 */
export const LEGAL_DRAFTS_R3_CONDITIONAL = Object.freeze({
  "participation.events_v14": "Événements de l'Académie (lorsque cette fonction est ouverte) : vous inscrire à un événement, annuler votre inscription et recevoir un rappel dans les notifications de Mon Espace à partir de 48 heures avant le début : exécution des conditions d'utilisation (art. 6, 1, b). Si vous le choisissez, un seul besoin d'accessibilité dans une liste (par exemple une interprétation en langue des signes) : votre consentement explicite (art. 9, 2, a), donné par une case distincte jamais cochée d'avance. Chaque accord et chaque retrait est enregistré comme preuve. Vous pouvez retirer ce besoin à tout moment depuis « Mes événements » ; l'annulation de l'inscription l'efface aussi. L'organisateur ne reçoit que des nombres (combien de personnes inscrites, combien de besoins de chaque sorte), jamais votre nom ni votre adresse.",
  "participation.testimonials_v14": "Témoignages (lorsque cette fonction est ouverte) : publier votre témoignage après relecture, sous le prénom ou le pseudonyme que vous choisissez : votre consentement (art. 6, 1, a), donné pour chaque texte par une case jamais cochée d'avance, que vous pouvez retirer à tout moment ; le texte et le nom sont alors effacés. N'écrivez rien sur votre santé, un handicap ou une autre personne : un texte qui en parle n'est pas publié. Signalements et relecture : intérêt légitime (art. 6, 1, f).",
  "participation.stories_v14": "Histoires de la communauté (lorsque cette fonction est ouverte) : même règle, sous un pseudonyme que vous choisissez et qui n'est jamais relié publiquement à votre compte. Quitter la communauté supprime votre pseudonyme et vos histoires.",
  "retention.events_v14": "Événements (lorsque cette fonction est ouverte) : le besoin d'accessibilité est effacé dès que vous annulez, et au plus tard le lendemain de la fin de l'événement ; l'inscription est supprimée 30 jours après la fin de l'événement (ou après votre annulation si elle vient avant) ; la page d'un événement terminé est supprimée après 12 mois.",
  "retention.content_v14": "Témoignages et histoires (lorsque ces fonctions sont ouvertes) : un texte qui n'a pas été relu dans les 60 jours est retiré automatiquement (texte effacé, retrait de votre accord enregistré) ; un texte publié reste en ligne tant que vous ne le retirez pas, et nous vous demanderons de le confirmer après 3 ans (rien n'est retiré sans votre réponse ou une décision) ; après un retrait ou un refus, le texte est effacé aussitôt et la ligne qui garde l'état et les dates, sans texte, est supprimée après 12 mois ; un signalement est supprimé à la décision, et au plus tard après 90 jours ; un pseudonyme sans histoire publiée ni en attente est supprimé après 24 mois sans activité.",
  "retention.notices_v14": "Signalements envoyés sans compte (formulaire « Signaler un contenu », lorsque cette fonction est ouverte) : supprimés 12 mois après la décision, et gardés tant qu'une contestation est en cours.",
  "moderation.p1_v14": "AccesDirectAide stocke et publie, à votre demande, les contenus que vous écrivez (témoignages, histoires, lorsque ces fonctions sont ouvertes). Pour ces contenus, il fournit un service d'hébergement au sens du règlement (UE) 2022/2065 sur les services numériques.",
  "moderation.p2_v14": "Signaler (lorsque cette fonction est ouverte). Toute personne, avec ou sans compte, peut signaler un contenu qu'elle estime illicite ou contraire à la charte de modération (page « Charte de modération ») ou aux règles de la section 7 bis des conditions d'utilisation des particuliers, depuis la page « Signaler un contenu » ou en écrivant au point de contact indiqué dans les mentions légales. Le signalement indique pourquoi le contenu pose problème, où il se trouve (l'adresse de la page), votre nom et votre adresse électronique — sauf pour un contenu mettant en danger un enfant — et vous déclarez de bonne foi que ces informations sont exactes et complètes. Les titulaires d'un compte peuvent aussi signaler depuis la page du contenu. Si vous avez donné une adresse, vous recevez un accusé de réception, puis la décision et les recours possibles. Nom et adresse servent seulement à cela ; l'auteur du contenu ne les voit jamais. Base : intérêt légitime (art. 6, 1, f).",
  "publishing.i1_v13": "Certaines fonctions vous permettent de publier un texte (témoignage, histoire, lorsque ces fonctions sont ouvertes). Vous en êtes l'auteur et vous en répondez ; vous ne publiez que ce que vous êtes libre de publier.",
  "publishing.i5_v13": "Signaler (lorsque cette fonction est ouverte). Toute personne, avec ou sans compte, peut signaler un contenu qu'elle estime illicite ou contraire à la charte de modération (notice de confidentialité, section 13). Un signalement ne retire jamais un texte à lui seul : une personne décide.",
});
/** indexes = those of the base documents (notice v13, cgu-citoyen v12) */
export const LEGAL_DRAFTS_R3_CHANGES = Object.freeze({
  'notice-confidentialite': { addSections: { moderation: [INSTITUTIONS_SECTION] }, sections: {
    purposes: { items: { insertAfter: { 21: [[LEGAL_DRAFTS_R3_P24, 'p24_v14'], [LEGAL_DRAFTS_R3_P25, 'p25_v14'], [LEGAL_DRAFTS_R3_P26, 'p26_v14'], [LEGAL_DRAFTS_R3_P27, 'p27_v14'],
      [LEGAL_DRAFTS_R3_P28, 'p28_v14'], [LEGAL_DRAFTS_R3_P29, 'p29_v14']] } } },
    retention: { items: { insertAfter: { 28: [...LEGAL_DRAFTS_R3_RETENTION, LEGAL_DRAFTS_R3_LP_RETENTION, LEGAL_DRAFTS_R3_MESSAGING_RETENTION, LEGAL_DRAFTS_R3_VAULT_RETENTION] }, replace: { 17: [LEGAL_DRAFTS_R3_CONDITIONAL['retention.events_v14'], 'events_v14'], 18: [LEGAL_DRAFTS_R3_CONDITIONAL['retention.content_v14'], 'content_v14'], 19: [LEGAL_DRAFTS_R3_CONDITIONAL['retention.notices_v14'], 'notices_v14'],
      29: [LEGAL_DRAFTS_R3_NOT_OPEN, 'i14_v14'] } } },
    participation: { items: { replace: { 0: [LEGAL_DRAFTS_R3_CONDITIONAL['participation.events_v14'], 'events_v14'], 1: [LEGAL_DRAFTS_R3_CONDITIONAL['participation.testimonials_v14'], 'testimonials_v14'], 2: [LEGAL_DRAFTS_R3_CONDITIONAL['participation.stories_v14'], 'stories_v14'] } } },
    moderation: { paras: { replace: { 0: [LEGAL_DRAFTS_R3_CONDITIONAL['moderation.p1_v14'], 'p1_v14'], 1: [LEGAL_DRAFTS_R3_CONDITIONAL['moderation.p2_v14'], 'p2_v14'] } } },
    recipients: { paras: { insertAfter: { 3: [[LEGAL_DRAFTS_R3_RECIPIENTS, 'trusted_v14'], [LEGAL_DRAFTS_R3_LP_RECIPIENTS, 'legal_protection_v14'],
      [LEGAL_DRAFTS_R3_MESSAGING_RECIPIENTS, 'messaging_v14'], [LEGAL_DRAFTS_R3_PARTNERS, 'partners_v14']] } } },
    processors: { items: { replace: { 3: [LEGAL_DRAFTS_R3_MAILJET, 'i4_v14'] }, insertAfter: { 8: [[LEGAL_DRAFTS_R3_SCALINGO, 'scalingo_v14']] } } },
    rights: { paras: { insertAfter: { 1: [[LEGAL_DRAFTS_R3_RIGHTS, 'r3_v14'], [LEGAL_DRAFTS_R3_LP_RIGHTS, 'legal_protection_v14'], [LEGAL_DRAFTS_R3_VAULT_RIGHTS, 'vault_v14']] } } },
    booking: { paras: { insertAfter: { 3: [[LEGAL_DRAFTS_R3_EXTERNAL_BOOKING, 'external_v14']] } } },
  } },
  'cgu-citoyen': { sections: {
    account: { items: { replace: { 0: [LEGAL_DRAFTS_R3_CGU_ACCOUNT_I1, 'i1_v13'] }, insertAfter: { 2: [[LEGAL_DRAFTS_R3_CGU_HOUSEHOLD, 'household_v13'], [LEGAL_DRAFTS_R3_CGU_TRUSTED, 'trusted_v13'], [LEGAL_DRAFTS_R3_CGU_LEGAL_PROTECTION, 'legal_protection_v13'],
      [LEGAL_DRAFTS_R3_CGU_VAULT, 'vault_v13']] } } },
    appointments: { title: LEGAL_DRAFTS_R3_CGU_APPOINTMENTS[0], paras: { replace: { 0: LEGAL_DRAFTS_R3_CGU_APPOINTMENTS[1], 1: LEGAL_DRAFTS_R3_CGU_APPOINTMENTS[2], 2: LEGAL_DRAFTS_R3_CGU_APPOINTMENTS[3], 4: LEGAL_DRAFTS_R3_CGU_APPOINTMENTS[4] },
      insertAfter: { 4: [[LEGAL_DRAFTS_R3_CGU_MESSAGING, 'messaging_v13'], [LEGAL_DRAFTS_R3_CGU_EXTERNAL, 'external_v13']] } } },
    use: { items: { replace: { 2: [LEGAL_DRAFTS_R3_CGU_USE_I3, 'i3_v13'] } } },
    publishing: { items: { replace: { 0: [LEGAL_DRAFTS_R3_CONDITIONAL['publishing.i1_v13'], 'i1_v13'], 4: [LEGAL_DRAFTS_R3_CONDITIONAL['publishing.i5_v13'], 'i5_v13'] } } },
  } },
});
/** @type {DraftDocument[]} the privacy notice (from v13, in force since release 2) — release-3 opening (approved 24/11/2026) */
export const LEGAL_DRAFT_DOCUMENTS_R3_NOTICE = [withSections(LEGAL_DRAFTS_R3_CHANGES, LEGAL_DRAFTS_R3_NOTICE)(docOf(LEGAL_DRAFT_DOCUMENTS_V13, 'notice-confidentialite'))];
/** @type {DraftDocument[]} the citizen terms (from v12, in force since release 1 / 2) — release-3 opening (approved 24/11/2026) */
export const LEGAL_DRAFT_DOCUMENTS_R3_CGU = [withSections(LEGAL_DRAFTS_R3_CHANGES, LEGAL_DRAFTS_R3_CGU)(docOf(LEGAL_DRAFT_DOCUMENTS_V12, 'cgu-citoyen'))];
/** indexes = those of cgu-professionnel v10 (§ 3 « use » items i1–i5, § 4 « appointments » paras p1–p4) */
export const LEGAL_DRAFTS_PRO_V11_CHANGES = Object.freeze({
  'cgu-professionnel': { sections: {
    use: { items: { insertAfter: { 4: [[LEGAL_DRAFTS_PRO_V11_MESSAGING, 'messaging_v11'], [LEGAL_DRAFTS_PRO_V11_DELEGATE, 'delegate_v11']] } } },
    appointments: { paras: { insertAfter: { 3: [[LEGAL_DRAFTS_PRO_V11_EXTERNAL, 'external_v11']] } } },
  } },
});
/** @type {DraftDocument[]} the professional terms (from v10, approved 23/11/2026) — release-3 opening of messaging, partner bridge, own booking pages (approved 24/11/2026) */
export const LEGAL_DRAFT_DOCUMENTS_PRO_V11 = [withSections(LEGAL_DRAFTS_PRO_V11_CHANGES, LEGAL_DRAFTS_PRO_V11)(docOf(LEGAL_DRAFT_DOCUMENTS_PRO_V10, 'cgu-professionnel'))];

/*
 * G14-R4 (24/11/2026, Release 4 engineering) — notice-confidentialite v15-2026-11-24 and cgu-citoyen v14-2026-11-24: NEW draft versions on top of the
 * release-3 texts (notice v14 / cgu v13, approved by the owner on 24/11/2026, including the conditional wording of the 24/11 editorial adjustment), for what Release 4 makes possible behind closed switches. Every new or changed passage is
 * conditioned on its function being open (« lorsque cette fonction est ouverte » / « lorsqu'il est ouvert »): the texts stay true while everything is closed.
 * PROPOSED, NOT APPROVED: drafts until VITE_LEGAL_DOCS_APPROVED_VERSION names them; no lawyer or expert review is claimed. Facts read in the code (branch g14-r4):
 *  shared dossiers  services/hds/src/sharing.js: end-to-end encryption in the browser (dossier key wrapped by the vault key and, per organisation, to its
 *                   public key), explicit consent per organisation to an approved text version (HDS_SHARE_CONSENT_VERSION), optional end date, withdrawal =
 *                   re-encryption with a new key, per-organisation thread, files both ways, content-free access log (export, attestation, SIAO sheet logged),
 *                   a referral = a proposal the person accepts or refuses; purge of an ended dossier 30 days after its end date (PROPOSED, maintenance.js).
 *  attachments      messaging.attachments: encrypted in the browser for the person and the organisation, kept at the HDS host, bound to one conversation.
 *  recovery         src/lib/vaultCrypto.js: one-time recovery code drawn in the browser (≈ 124 bits), shown once, never sent; passphrase change; recovery =
 *                   new passphrase + new code; the host keeps only a one-way proof (SHA-256) allowing it to refuse a silent replacement.
 *  job board (X05)  api/_services/job-board.js: listings of organisations ADA verified (E01), written by their administrator, moderated before publication;
 *                   NOTHING stored about applicants (the person applies through the employer's own channel); the channel is erased 30 days after the end,
 *                   an ended listing after 365 days, a draft after 180 days (decided 22/11/2026, G14 q23 / q25); notices and appeals as § 13.
 */
export const LEGAL_DRAFTS_R4_NOTICE = 'v15-2026-11-24';
export const LEGAL_DRAFTS_R4_CGU = 'v14-2026-11-24';
export const LEGAL_DRAFTS_R4_NOTICE_DOCUMENT_IDS = Object.freeze(['notice-confidentialite']);
export const LEGAL_DRAFTS_R4_CGU_DOCUMENT_IDS = Object.freeze(['cgu-citoyen']);
export const LEGAL_DRAFTS_R4_STATUS = 'APPROVED — approuvée le 24/11/2026 par le responsable (R4_OWNER_APPROVAL_2026-11-24) ; à mettre en vigueur à l’ouverture des dossiers partagés chez l’hébergeur certifié, des pièces jointes chiffrées, du code de secours de Mon Coffre ou des offres d’emploi (X05)';
/** the approved-text version the HDS service must carry in HDS_SHARE_CONSENT_VERSION once the owner approves the consent sentence below */
export const SHARE_CONSENT_VERSION_PROPOSED = 'partage-dossier@v1-2026-11-24';
export const SHARE_CONSENT_TEXT_PROPOSED = "J'accepte que cette structure lise ce dossier et ses documents, y compris les informations sur ma santé que j'ai choisi d'y mettre, pour m'accompagner dans mes démarches. Je peux retirer cet accès à tout moment depuis « Mes dossiers partagés ».";
/**
 * G14-R4b — Mon Coffre, health documents (owner approval of 24/11/2026: « sağlık belgeleri için hiçbir zaman önceden işaretlenmemiş kutuyla açık rıza
 * (md. 9/2/a) », R3_OWNER_APPROVAL_2026-11-24.md). The versioned consent text (from CONTROL/master/completion/R3_HDS_AIPD_CONSENTEMENT_PROJET_FR.md § 2),
 * PROPOSED until the owner approves THIS wording: the HDS service must carry HDS_HEALTH_CATEGORY_ENABLED=true and HDS_HEALTH_CONSENT_VERSION = this version;
 * the browser (src/components/hds/VaultHealthConsent.jsx) shows the box only when the service announces exactly this version (fail closed otherwise).
 * The same text in six languages: compte.json « coffre_sante.* » (French is the reference; translations are for understanding).
 */
export const HEALTH_CONSENT_VERSION_PROPOSED = 'coffre-sante@v1-2026-11-24';
export const HEALTH_CONSENT_TEXT_PROPOSED = Object.freeze({
  title: 'Conserver des documents de santé dans Mon Coffre',
  intro: 'Vous pouvez choisir de conserver dans Mon Coffre des documents qui contiennent des informations sur votre santé (par exemple un certificat médical ou un dossier MDPH).',
  points: Object.freeze([
    'Ces documents sont chiffrés dans votre navigateur avec votre phrase secrète : ni AccèsDirectAide ni l’hébergeur ne peuvent les lire.',
    'Ils sont conservés en France chez Scalingo, hébergeur certifié pour les données de santé (HDS).',
    'Ils ne sont transmis à personne sans une action de votre part.',
    'Vous pouvez retirer ce consentement à tout moment dans Mon Coffre ; vous pouvez aussi supprimer chaque document.',
    'Ce choix est facultatif : sans lui, vous pouvez utiliser Mon Coffre pour vos autres documents.',
  ]),
  checkbox: 'J’accepte que mes documents de santé soient conservés dans Mon Coffre dans ces conditions.',
});
export const LEGAL_DRAFTS_R4_P28 = "P28 — Mon Coffre (lorsqu'il est ouvert) : vous pouvez y conserver vos propres documents pour vos démarches. Ils sont chiffrés dans votre navigateur, avec une phrase secrète que vous seul connaissez, avant tout envoi : ni AccesDirectAide ni l'hébergeur ne peuvent les lire (chiffrement de bout en bout). Ils sont conservés en France par Scalingo SAS, hébergeur certifié pour les données de santé (certificat HDS n° 38436), dans un service séparé du reste du site. À la création de Mon Coffre, votre navigateur crée aussi un code de secours, affiché une seule fois, que vous imprimez ou enregistrez : il permet d'ouvrir Mon Coffre si vous oubliez votre phrase secrète ; il n'est jamais envoyé, et l'hébergeur ne garde qu'une empreinte à sens unique qui lui permet de refuser un remplacement de votre protection fait sans votre clé. Si vous perdez à la fois votre phrase secrète et votre code de secours, vos documents ne peuvent pas être récupérés. L'hébergeur voit seulement un identifiant de votre compte qui ne vous nomme pas, la taille des fichiers chiffrés, leurs dates et un journal des accès sans contenu. Base : exécution des conditions d'utilisation (art. 6, 1, b). Documents qui contiennent des informations sur votre santé : seulement si vous l'acceptez en cochant une case distincte, jamais pré-cochée — consentement explicite (art. 9, 2, a), que vous pouvez retirer à tout moment dans Mon Coffre ; sans ce consentement, vous pouvez utiliser Mon Coffre pour vos autres documents.";
export const LEGAL_DRAFTS_R4_P29 = "P29 — Messagerie d'un rendez-vous (lorsque cette fonction est ouverte) : lorsque la structure de votre rendez-vous la propose, vous et cette structure pouvez échanger des messages écrits au sujet de ce rendez-vous. Sont traités : le texte des messages (2 000 caractères au plus), leur date, l'expéditeur (vous ou la structure) et l'état de lecture. Les messages sont lus par les membres de cette structure qui ont un compte ADA Pro. Ils sont chiffrés sur nos serveurs avec une clé que détient le service : ce n'est pas un chiffrement de bout en bout ; l'exploitant ne lit pas les conversations. Un nouveau message vous est signalé dans votre espace et, selon vos préférences, par e-mail, sans son contenu. Les pièces jointes ne passent que par l'hébergeur certifié pour les données de santé (P31). N'écrivez pas d'information sur votre santé ni de numéro de document d'identité. Vous pouvez signaler un message depuis la conversation : l'exploitant reçoit la catégorie choisie et les références de la conversation, jamais le texte. Base : exécution des conditions d'utilisation (art. 6, 1, b).";
export const LEGAL_DRAFTS_R4_P30 = "P30 — Dossiers partagés avec une structure (lorsque cette fonction est ouverte) : vous pouvez réunir dans un dossier un texte et des documents et le partager avec les structures que vous choisissez. Le dossier est chiffré dans votre navigateur avec une clé propre à ce dossier, elle-même protégée par la clé de Mon Coffre ; pour chaque structure choisie, votre navigateur chiffre cette clé pour la clé de la structure. Il est conservé en France par Scalingo SAS, hébergeur certifié pour les données de santé (certificat HDS n° 38436) : ni AccesDirectAide ni l'hébergeur ne peuvent le lire. Dans la structure, seuls les membres à qui son administrateur a confié la clé de la structure peuvent l'ouvrir, dans leur navigateur. Le partage demande votre accord explicite, pour chaque structure, en cochant une case jamais pré-cochée (consentement, art. 6, 1, a, et, pour les informations sur votre santé que vous choisissez d'y mettre, art. 9, 2, a) ; vous pouvez fixer une date de fin. Vous pouvez retirer un accès à tout moment : le dossier est alors chiffré à nouveau avec une nouvelle clé, que reçoivent seulement les structures qui gardent l'accès ; ce que la structure a pu enregistrer avant reste de sa responsabilité. Vous et chaque structure pouvez échanger des messages et des documents dans le dossier. Une structure peut vous proposer de transmettre le dossier à une autre structure (orientation) : rien n'est transmis sans votre accord. Un journal sans contenu vous montre chaque consultation, téléchargement, export, impression d'attestation ou préparation d'une fiche de transmission au SIAO faits par une structure. L'hébergeur voit seulement des identifiants qui ne vous nomment pas, les identifiants des structures, les dates, les tailles et ce journal.";
export const LEGAL_DRAFTS_R4_P31 = "P31 — Pièces jointes d'une conversation de rendez-vous (lorsque cette fonction est ouverte) : un fichier (PDF, PNG ou JPEG, 3 Mo au plus) joint à un message est chiffré dans le navigateur de son expéditeur pour vous et pour la structure du rendez-vous, puis conservé chez Scalingo SAS, hébergeur certifié pour les données de santé ; il n'est lisible que dans cette conversation, par vous (avec la clé de Mon Coffre) et par les membres de la structure qui détiennent sa clé. AccesDirectAide ne reçoit que sa référence, sa taille et une empreinte. Base : exécution des conditions d'utilisation (art. 6, 1, b) ; un document qui contient des informations sur votre santé : votre consentement explicite (art. 9, 2, a), que vous exprimez en l'envoyant vous-même.";
export const LEGAL_DRAFTS_R4_P32 = "P32 — Offres d'emploi inclusives (lorsque cette fonction est ouverte) : des employeurs que AccesDirectAide a vérifiés publient des offres, relues avant publication. Les lire ne demande pas de compte. AccesDirectAide n'enregistre rien sur les personnes qui consultent une offre ou qui postulent : vous postulez directement par le moyen indiqué par l'employeur (son site ou son adresse électronique), et vous n'avez jamais à donner une information sur votre santé ou un handicap. Pour l'employeur, sont traités : le contenu de l'offre, le moyen de candidature (qui peut être une adresse électronique professionnelle) et le compte ADA Pro de la personne qui l'a écrite. Toute personne peut signaler une offre (section 13). Base : intérêt légitime (art. 6, 1, f) : publier des offres accessibles et les modérer.";
export const LEGAL_DRAFTS_R4_RETENTION = Object.freeze([
  ["Dossiers partagés : gardés jusqu'à ce que vous les supprimiez, ou effacés 30 jours après la date de fin que vous avez fixée (durée proposée, à approuver) ; un accès s'arrête à sa date de fin ; messages, documents et journal partent avec le dossier ; tout est effacé avec votre compte (chez l'hébergeur certifié en premier). Les preuves de vos accords suivent la règle des décisions de consentement ci-dessus.", 'dossiers_v15'],
  ["Pièces jointes chiffrées : gardées avec la conversation et effacées avec votre compte.", 'attachments_v15'],
  ["Offres d'emploi : le moyen de candidature est effacé 30 jours après la fin de l'offre ; une offre terminée est supprimée après 12 mois, un brouillon ou une offre refusée après 6 mois.", 'jobs_v15'],
]);
export const LEGAL_DRAFTS_R4_RECIPIENTS = "Si vous partagez un dossier, les membres des structures choisies qui détiennent la clé de leur structure le lisent (section 3, P30) ; une structure à laquelle une orientation est proposée ne le lit qu'après votre accord.";
export const LEGAL_DRAFTS_R4_SCALINGO = "Scalingo SAS (France) : hébergement de Mon Coffre, des dossiers partagés et des pièces jointes des conversations, lorsqu'ils sont ouverts, dans un service séparé, en France (région osc-fr1), sous son certificat d'hébergeur de données de santé n° 38436 ; il ne conserve que des données chiffrées qu'il ne peut pas lire.";
export const LEGAL_DRAFTS_R4_RIGHTS = "Dossiers partagés : retirer un accès, accepter ou refuser une proposition d'orientation, supprimer un dossier, voir qui l'a consulté et exporter tout ce que vous gardez chez l'hébergeur certifié (déchiffré dans votre navigateur), depuis « Mes dossiers partagés », à tout moment. Mon Coffre : changer votre phrase secrète ou créer un nouveau code de secours, depuis Mon Coffre.";
export const LEGAL_DRAFTS_R4_MODERATION_P1 = "AccesDirectAide stocke et publie, à votre demande, les contenus que vous écrivez (témoignages, histoires, lorsque ces fonctions sont ouvertes) et, lorsque cette fonction est ouverte, les offres d'emploi des employeurs vérifiés. Pour ces contenus, il fournit un service d'hébergement au sens du règlement (UE) 2022/2065 sur les services numériques.";
/** cgu-citoyen v14 */
export const LEGAL_DRAFTS_R4_CGU_VAULT = "Mon Coffre (lorsqu'il est ouvert) : vous seul connaissez la phrase secrète qui chiffre vos documents. AccesDirectAide ne peut ni la retrouver ni la réinitialiser. Gardez le code de secours affiché à la création de Mon Coffre dans un endroit sûr et ne le donnez à personne : il permet d'ouvrir Mon Coffre si vous oubliez votre phrase secrète, une seule fois. Si vous perdez à la fois la phrase secrète et le code de secours, vos documents sont perdus. Ne conservez que vos propres documents, ou des documents qu'il vous est permis de garder.";
export const LEGAL_DRAFTS_R4_CGU_DOSSIERS = "Dossiers partagés (lorsque cette fonction est ouverte) : vous choisissez ce que vous mettez dans un dossier et avec quelle structure vous le partagez. N'y mettez pas d'informations sur une autre personne sans son accord. Vous pouvez retirer un accès ou supprimer le dossier à tout moment ; une structure qui a déjà consulté le dossier reste responsable de ce qu'elle a enregistré.";
export const LEGAL_DRAFTS_R4_CGU_MESSAGING = "Messagerie d'un rendez-vous (lorsque cette fonction est ouverte) : lorsque la structure la propose, vous pouvez lui écrire au sujet de votre rendez-vous. Écrivez seulement ce qui est utile au rendez-vous, sans information sur votre santé ni numéro de document d'identité, et restez courtois. Vous pouvez signaler un message depuis la conversation. Une pièce jointe (lorsque cette fonction est ouverte) est chiffrée pour vous et la structure et ne se lit qu'avec Mon Coffre.";
export const LEGAL_DRAFTS_R4_CGU_JOBS = "Offres d'emploi (lorsque cette fonction est ouverte) : les offres sont publiées par des employeurs vérifiés, sous leur responsabilité ; AccesDirectAide les relit mais n'intervient pas dans le recrutement. Vous postulez directement auprès de l'employeur. Un employeur ne peut pas vous demander d'information sur votre santé, un handicap, votre âge ou votre origine pour choisir un candidat : signalez une offre qui le fait.";
/** indexes = those of the base documents (notice v14, cgu-citoyen v13, both release-3 drafts) */
export const LEGAL_DRAFTS_R4_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    purposes: { items: { replace: { 26: [LEGAL_DRAFTS_R4_P28, 'p28_v15'], 27: [LEGAL_DRAFTS_R4_P29, 'p29_v15'] },
      insertAfter: { 27: [[LEGAL_DRAFTS_R4_P30, 'p30_v15'], [LEGAL_DRAFTS_R4_P31, 'p31_v15'], [LEGAL_DRAFTS_R4_P32, 'p32_v15']] } } },
    retention: { items: { insertAfter: { 34: LEGAL_DRAFTS_R4_RETENTION } } },
    recipients: { paras: { insertAfter: { 7: [[LEGAL_DRAFTS_R4_RECIPIENTS, 'dossiers_v15']] } } },
    processors: { items: { replace: { 9: [LEGAL_DRAFTS_R4_SCALINGO, 'scalingo_v15'] } } },
    rights: { paras: { insertAfter: { 4: [[LEGAL_DRAFTS_R4_RIGHTS, 'r4_v15']] } } },
    moderation: { paras: { replace: { 0: [LEGAL_DRAFTS_R4_MODERATION_P1, 'p1_v15'] } } },
  } },
  'cgu-citoyen': { sections: {
    account: { items: { replace: { 6: [LEGAL_DRAFTS_R4_CGU_VAULT, 'vault_v14'] }, insertAfter: { 6: [[LEGAL_DRAFTS_R4_CGU_DOSSIERS, 'dossiers_v14'], [LEGAL_DRAFTS_R4_CGU_JOBS, 'jobs_v14']] } } },
    appointments: { paras: { replace: { 5: [LEGAL_DRAFTS_R4_CGU_MESSAGING, 'messaging_v14'] } } },
  } },
});
/** @type {DraftDocument[]} the privacy notice (from the release-3 draft v14) — Release 4 (PROPOSED) */
export const LEGAL_DRAFT_DOCUMENTS_R4_NOTICE = [withSections(LEGAL_DRAFTS_R4_CHANGES, LEGAL_DRAFTS_R4_NOTICE)(docOf(LEGAL_DRAFT_DOCUMENTS_R3_NOTICE, 'notice-confidentialite'))];
/** @type {DraftDocument[]} the citizen terms (from the release-3 draft v13) — Release 4 (PROPOSED) */
export const LEGAL_DRAFT_DOCUMENTS_R4_CGU = [withSections(LEGAL_DRAFTS_R4_CHANGES, LEGAL_DRAFTS_R4_CGU)(docOf(LEGAL_DRAFT_DOCUMENTS_R3_CGU, 'cgu-citoyen'))];

/*
 * cgu-professionnel v12-2026-11-25 (NEW draft, PROPOSED 25/11/2026 — from v11-2026-11-24, approved by the owner on 24/11/2026 and unchanged byte for byte):
 * EXACTLY two additions to § 3 « use », decided earlier with the owner, both conditional on their function being open. NOT approved: drafts until
 * VITE_LEGAL_DOCS_APPROVED_VERSION names cgu-professionnel@v12-2026-11-25; no lawyer or expert review is claimed. Facts read in the code:
 *  encryption keys  src/pages/pro/PartagesChiffres.jsx, src/lib/hdsSharing.js, src/components/hds/HdsUnlock.jsx, services/hds/src/sharing.js: each member
 *                   creates a PERSONAL passphrase that protects their own key (« Personne ne peut la retrouver pour vous ») ; only a STRUCTURE_ADMIN creates
 *                   or changes the organisation key and gives a member access to it (org-keys/members); a member who replaces a lost key loses access until
 *                   an administrator gives it again (memberKeySet deletes their wraps); « Changer la clé de la structure (après le départ d'un membre) »
 *                   re-issues every wrap; a deactivated ProUser gets no HDS ticket (api/_handlers/pro/hds-ticket.js); the service stores only opaque boxes.
 *  job offers       api/_services/job-board.js (X05, P32 of the notice v15): only a STRUCTURE_ADMIN of an organisation ADA verified (E01) manages its listings;
 *                   fields naming a criterion of Code du travail art. L1132-1 are refused (FORBIDDEN_CRITERION); every listing is read by a moderator before
 *                   publication; rejection with a reason (the employer can correct) and takedown of a published listing; nothing stored about applicants.
 *                   Articles read on Légifrance on 25/11/2026 (« En vigueur au 24/11/2026 »): L1132-1 (LEGIARTI000045391841, en vigueur depuis le
 *                   01/09/2022), L1142-1 (LEGIARTI000006900801), L5331-2 (LEGIARTI000006903793), L5331-3 (LEGIARTI000006903794), L5331-4
 *                   (LEGIARTI000006903796) — the last four en vigueur depuis le 01/05/2008.
 */
export const LEGAL_DRAFTS_PRO_V12 = 'v12-2026-11-25';
export const LEGAL_DRAFTS_PRO_V12_DOCUMENT_IDS = Object.freeze(['cgu-professionnel']);
export const LEGAL_DRAFTS_PRO_V12_STATUS = 'APPROVED — approuvée le 25/11/2026 par le responsable (R5_OWNER_APPROVAL_2026-11-25) ; à mettre en vigueur à l’ouverture des dossiers chiffrés partagés ou des offres d’emploi';   // CR-01 audit: the « DRAFT » label was stale since 25/11/2026
export const LEGAL_DRAFTS_PRO_V12_ENCRYPTION = "Dossiers chiffrés partagés avec votre structure (lorsque cette fonction est ouverte) : chaque membre les ouvre avec sa phrase secrète personnelle, qui protège sa propre clé ; l'administrateur de la structure crée la clé de la structure et en donne l'accès aux membres. Gardez votre phrase secrète confidentielle : ne la communiquez à personne, pas même à un collègue, et ne l'écrivez pas dans un dossier ou un message. L'administrateur ne donne l'accès qu'aux membres qui en ont besoin pour accompagner les personnes ; lorsqu'un membre quitte la structure, son compte est désactivé et l'administrateur change la clé de la structure. AccesDirectAide ne peut ni retrouver ni réinitialiser une phrase secrète ou la clé de la structure : un membre qui perd sa phrase secrète en crée une nouvelle et un administrateur doit lui redonner l'accès ; si plus aucun administrateur ne peut ouvrir la clé de la structure, la structure ne peut plus lire les dossiers qui lui ont été partagés avec cette clé.";
export const LEGAL_DRAFTS_PRO_V12_JOBS = "Offres d'emploi (lorsque cette fonction est ouverte) : seul un administrateur d'une structure vérifiée par AccesDirectAide publie les offres de sa structure, sous la responsabilité de celle-ci. Une offre ne contient aucune discrimination : aucun critère interdit par l'article L1132-1 du Code du travail (par exemple l'origine, le sexe, l'âge, la situation de famille, la grossesse, le handicap ou l'état de santé), ni le sexe ou la situation de famille recherchés (article L1142-1), ni limite d'âge supérieure (article L5331-2) ; elle est exacte et non trompeuse (article L5331-3) et rédigée en français (article L5331-4). Chaque offre est relue avant sa publication : AccesDirectAide peut la refuser, en indiquant le motif, et retirer à tout moment une offre publiée. Les personnes postulent directement auprès de votre structure, par le moyen indiqué dans l'offre ; ne leur demandez aucune information sur leur santé ou un handicap pour postuler.";
/** indexes = those of cgu-professionnel v11 (§ 3 « use » items i1–i5, messaging_v11, delegate_v11) */
export const LEGAL_DRAFTS_PRO_V12_CHANGES = Object.freeze({
  'cgu-professionnel': { sections: {
    use: { items: { insertAfter: { 6: [[LEGAL_DRAFTS_PRO_V12_ENCRYPTION, 'encryption_v12'], [LEGAL_DRAFTS_PRO_V12_JOBS, 'jobs_v12']] } } },
  } },
});
/** @type {DraftDocument[]} the professional terms (from v11, approved 24/11/2026) — encryption keys of shared dossiers and job offers (PROPOSED 25/11/2026) */
export const LEGAL_DRAFT_DOCUMENTS_PRO_V12 = [withSections(LEGAL_DRAFTS_PRO_V12_CHANGES, LEGAL_DRAFTS_PRO_V12)(docOf(LEGAL_DRAFT_DOCUMENTS_PRO_V11, 'cgu-professionnel'))];

/*
 * notice-confidentialite v16-2026-11-25 (TG, APPROVED by the controller on 25/11/2026 — TG_OWNER_APPROVAL_2026-11-25: the LEGAL_DRAFTS_TG_* texts « accepted as
 * proposed and taken into the next notice version »): the notice v15-2026-11-24 (approved by the owner on 24/11/2026, R4_OWNER_APPROVAL_2026-11-24, and
 * unchanged byte for byte) plus EXACTLY four passages on the optional Telegram reminders, each conditioned on the function being open (« lorsque cette fonction
 * est ouverte »), so the text is true while citizen.telegram is closed: § 3 P10d (after P10c, the browser notifications), § 4 retention (after the browser
 * notifications), § 5 recipients (Telegram is a recipient, not called a processor: no art. 28 agreement), § 7 transfer outside the EU. cgu-citoyen, cgu-
 * professionnel and conditions-structures are unchanged. In force only once VITE_LEGAL_DOCS_APPROVED_VERSION names notice-confidentialite@v16-2026-11-25; the
 * opening of citizen.telegram is a separate step (NOT approved) and the release preflight (legal.tg_texts) refuses it under an older notice.
 */
export const LEGAL_DRAFTS_TG_NOTICE = 'v16-2026-11-25';
export const LEGAL_DRAFTS_TG_NOTICE_DOCUMENT_IDS = Object.freeze(['notice-confidentialite']);
export const LEGAL_DRAFTS_TG_NOTICE_STATUS = 'APPROVED — approuvée le 25/11/2026 par le responsable (TG_OWNER_APPROVAL_2026-11-25) : notice v15-2026-11-24 et rappels facultatifs sur Telegram (P10d, destinataire, transfert hors de l’Union européenne, conservation), chacun « lorsque cette fonction est ouverte » ; ouverture de citizen.telegram : étape séparée, non approuvée';
/** indexes = those of notice v15 (§ 3 item 9 = p10c_g14c, § 4 item 28 = push_g14c, § 5 para 8 = dossiers_v15, § 7 para 3 = push_g14c) */
export const LEGAL_DRAFTS_TG_NOTICE_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    purposes: { items: { insertAfter: { 9: [[LEGAL_DRAFTS_TG_P10D, 'p10d_v16']] } } },
    retention: { items: { insertAfter: { 28: [[LEGAL_DRAFTS_TG_RETENTION, 'telegram_v16']] } } },
    recipients: { paras: { insertAfter: { 8: [[LEGAL_DRAFTS_TG_RECIPIENT, 'telegram_v16']] } } },
    transfers: { paras: { insertAfter: { 3: [[LEGAL_DRAFTS_TG_TRANSFER, 'telegram_v16']] } } },
  } },
});
/** @type {DraftDocument[]} the privacy notice (from v15, approved 24/11/2026) — optional Telegram reminders (approved 25/11/2026) */
export const LEGAL_DRAFT_DOCUMENTS_TG_NOTICE = [withSections(LEGAL_DRAFTS_TG_NOTICE_CHANGES, LEGAL_DRAFTS_TG_NOTICE)(docOf(LEGAL_DRAFT_DOCUMENTS_R4_NOTICE, 'notice-confidentialite'))];

/**
 * B21 + B4 (proposed 30/11/2026, NOT approved): notice-confidentialite v17-2026-12-01 = v16-2026-11-25 (approved 25/11/2026) with these changes only:
 *  - § 4, the shared-file retention line no longer says « (durée proposée, à approuver) »: the 30 days were approved by the controller on 24/11/2026
 *    (R4_OWNER_APPROVAL_2026-11-24: « bitiş tarihi geçen paylaşılan dosya 30 gün sonra silinir »);
 *  - B4 (owner decision 30/11/2026: finish and open the referrals between professionals): P8 moves from « later » (« fonction fermée ») to section 3, described
 *    as the code does it (api/_services/referrals.js) and conditioned like every other passage (« lorsque cette fonction est ouverte »), with the SAME legal basis
 *    as the approved v16 line (consent, art. 6, 1, a; art. 9, 2, a); its retention line replaces « orientations de dossiers entre professionnels » in the list
 *    of functions not yet open; the partner-tool paragraph is conditioned the same way. No other word changes.
 * In force only once the owner approves it and VITE_LEGAL_DOCS_APPROVED_VERSION names notice-confidentialite@v17-2026-12-01.
 */
export const LEGAL_DRAFTS_V17_NOTICE = 'v17-2026-12-01';
export const LEGAL_DRAFTS_V17_NOTICE_STATUS = 'APPROVED — approuvée le 01/12/2026 par le responsable (OWNER_DECISIONS_2026-12-01), à mettre en vigueur avec R10 : notice v16-2026-11-25 sans la mention « durée proposée, à approuver » (30 jours approuvés le 24/11/2026) et P8 (orientations entre professionnels) décrit, « lorsque cette fonction est ouverte »';
export const LEGAL_DRAFTS_V17_DOSSIERS_RETENTION = LEGAL_DRAFTS_R4_RETENTION[0][0].replace(' (durée proposée, à approuver)', '');
export const LEGAL_DRAFTS_V17_P8 = "P8 — Orientations de dossiers entre professionnels (lorsque cette fonction est ouverte) : un professionnel qui suit votre dossier peut vous proposer de le transmettre à une autre structure vérifiée par AccesDirectAide. Rien n'est transmis avant votre accord, donné dans Mon Espace pour cette structure-là : si vous acceptez, elle peut consulter le dossier ; si vous refusez ou ne répondez pas dans les 30 jours, rien ne lui est transmis. Sont traités les structures d'envoi et d'accueil, le professionnel qui propose, un motif pris dans une liste fermée, l'état et les dates de l'orientation (accusé de réception attendu dans les 5 jours), votre décision et, lorsqu'un message accompagne la proposition, ce message, que vous pouvez lire. Vous pouvez retirer l'accès à tout moment depuis la page du dossier. Base légale : votre consentement à chaque partage (art. 6, 1, a ; art. 9, 2, a, pour une information de santé).";
export const LEGAL_DRAFTS_V17_P8_RETENTION = "Orientations de dossiers entre professionnels (lorsque cette fonction est ouverte) : gardées avec le dossier concerné et effacées avec lui ; une proposition sans réponse de votre part expire au bout de 30 jours et la structure n'a alors reçu aucun accès.";
export const LEGAL_DRAFTS_V17_NOT_OPEN = "Fonctions pas encore ouvertes (notamment message facultatif, rappel la veille par e-mail, historique de consultation, favoris) : leurs durées seront annoncées dans cette notice avant leur ouverture.";
export const LEGAL_DRAFTS_V17_PARTNER = "Outil d'un partenaire : lorsque les orientations entre professionnels sont ouvertes (section 3, P8), une structure partenaire peut recevoir dans son propre outil l'état d'une orientation qui lui est adressée (état, code de motif, échéance, avec un identifiant qui ne vous nomme pas), sans votre identité, ni dossier, ni document. Partenaires connectés de cette façon : aucun à ce jour ; leur liste sera publiée ici avant toute connexion.";
/** indexes = those of notice v16: retention 36 = dossiers_v15, 39 = i14_v14 (not open); purposes 31 = P32 (last); purposes-later 2 = P8; recipients para 7 = partner tool */
export const LEGAL_DRAFTS_V17_NOTICE_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    purposes: { items: { insertAfter: { 31: [[LEGAL_DRAFTS_V17_P8, 'p8_v17']] } } },
    'purposes-later': { items: { remove: [2] } },
    retention: { items: { replace: { 36: [LEGAL_DRAFTS_V17_DOSSIERS_RETENTION, 'dossiers_v17'], 39: [LEGAL_DRAFTS_V17_NOT_OPEN, 'not_open_v17'] },
      insertAfter: { 38: [[LEGAL_DRAFTS_V17_P8_RETENTION, 'p8_v17']] } } },
    recipients: { paras: { replace: { 7: [LEGAL_DRAFTS_V17_PARTNER, 'partner_v17'] } } },
  } },
});
/** @type {DraftDocument[]} */
export const LEGAL_DRAFT_DOCUMENTS_V17_NOTICE = [withSections(LEGAL_DRAFTS_V17_NOTICE_CHANGES, LEGAL_DRAFTS_V17_NOTICE)(docOf(LEGAL_DRAFT_DOCUMENTS_TG_NOTICE, 'notice-confidentialite'))];


/*
 * CR-01 (01/12/2026) — notice-confidentialite v18-2026-12-01, cgu-professionnel v13-2026-12-01, conditions-structures v10-2026-12-01 and the other texts of
 * CR-01 file 06. APPROVED by the controller on 01/12/2026 (OWNER_DECISIONS_2026-12-01.md, D-2026-12-01-09 / D-2026-12-01-10: « revised French legal texts approved
 * for technical integration »; Production activation follows the release procedure and the CR-01 conditions). Source: CONTROL/master/completion/CR01_2026-12-01/
 * _source/03–06 (French canonical). Each version is the previous one (notice v17, approved 01/12/2026; cgu-professionnel v12, approved 25/11/2026,
 * R5_OWNER_APPROVAL_2026-11-25; conditions-structures v9, approved 23/11/2026) with ONLY the passages that differ in CR-01, as CR-01 wrote them, except the
 * discrepancies resolved against the product (CR01_DISCREPANCIES.md, each « text adjusted to the product »):
 *   D-01 § 4 Neon: the template variable {{NEON_FENETRE_RESTAURATION_VERIFIEE}} becomes the verified criterion — Launch plan since 24/11/2026 (owner upgrade),
 *        history window « Up to 7 days » (https://neon.com/docs/introduction/plans, read 01/12/2026; default 1 day): « 7 jours au plus » (the configured value is an
 *        owner read, CR01 register);
 *   D-02 § 4 Mon Parcours: CR-01 says every erasure AND withdrawal since a backup is re-applied before a restore re-opens; the product re-applies account erasures only
 *        (scripts/db-erasure-replay.mjs) — the v17 sentence (a step you deleted may reappear, you are told) is kept unchanged;
 *   D-03 § 3 P31: the product refuses health documents in attachments (src/components/HealthDocumentNotice.jsx) — the text says so before the conditional consent rule;
 *   D-04 § 3 P41 / P42: pro.collective_actions and pro.resource_centre are closed — « (lorsque cette fonction est ouverte) » added;
 *   D-05 § 6 Scalingo: « lorsque ces fonctions sont ouvertes » added (the HDS functions and case follow-up are closed capabilities);
 *   D-06 § 7: no « tableau des prestataires » is published with the notice — the mechanisms are given on request at the contact address;
 *   D-07 § 4: « Liste d'attente » names the appointment waiting list (an event waiting place is an event registration, deleted 30 days after the event);
 *   D-08 cgu-professionnel § 5: the adaptive functions (pro.workspace_v2) are closed — « Lorsqu'elles sont ouvertes » added.
 * Template variables: {{controller}}, {{operator}}, {{contact}} are the existing build values (LEGAL_PLACEHOLDERS); no new private address or telephone is published.
 * In force only once VITE_LEGAL_DOCS_APPROVED_VERSION names « notice-confidentialite@v18-2026-12-01 » (etc.) — a release step, not done here.
 */
export const LEGAL_DRAFTS_CR01_DATE = '2026-12-01';
export const LEGAL_DRAFTS_CR01_STATUS = 'APPROVED — approuvée le 01/12/2026 par le responsable (CR-01, D-2026-12-01-10), en vigueur à l’activation';
export const LEGAL_DRAFTS_V18_NOTICE = 'v18-2026-12-01';
export const LEGAL_DRAFTS_PRO_V13 = 'v13-2026-12-01';
export const LEGAL_DRAFTS_STRUCTURES_V10 = 'v10-2026-12-01';
/** the conditions CR-01 attaches to the activation of these texts (each must be evidenced before the related activation: D-2026-12-01-09) */
export const LEGAL_DRAFTS_CR01_CONDITIONS = Object.freeze({
  'notice-confidentialite': Object.freeze([
    'exact SHA passed CI, the complete native QA and release-preflight (release procedure, D-2026-12-01-03 scope never covers a legal text: separate owner step)',
    'B6 / 08 § 5: provider matrix verified per provider (Vercel, Neon window, Upstash, Scaleway, Cloudflare R2 / Workers AI, Sentry, Microsoft, Mailjet, Scalingo, 8x8, Telegram) before the matching passage is relied on',
    'R-01 (B1): the 12-month recovery retention goes live with the retention policy version that decides it (cr01-2026-12-01-a7-365d) — GDPR_PURGE_POLICY_VERSION re-pinned in the same release',
    'R-02…R-06 (B2): each new processing (P33–P43) is used only once its capability is opened by its own mechanism (AIPD line C1–C10 signed, HDS where required)',
    'rendered text hashed and the exact version accepted (CR-01 02)',
  ]),
  'cgu-professionnel': Object.freeze(['exact SHA release procedure', 'the R11 functions it describes stay « lorsque … ouvert » until their capability opens', 'rendered text hashed']),
  'conditions-structures': Object.freeze(['annexes 2A / 2B / 2C signed by each real structure before its processing (B3)', 'HDS contract scope verified (C10)', 'rendered text hashed']),
});

export const LEGAL_DRAFTS_V18_CTRL = "Le responsable du traitement est {{controller}}, personne physique, qui exploite AccesDirectAide à titre personnel et bénévole. Aucune association n'a été créée à ce jour. À la date de cette version, aucun délégué à la protection des données n'est désigné. Cette situation est réévaluée avant toute extension significative des traitements; le contact ci-dessous permet d'exercer vos droits.";
export const LEGAL_DRAFTS_V18_STATUS = "Cette notice décrit les traitements du site, des comptes personnels et d'ADA Pro. Certaines fonctions sont accessibles seulement dans les structures qui les ont ouvertes. Les traitements décrits comme conditionnels ne sont réalisés que lorsque les conditions juridiques, contractuelles et techniques correspondantes sont réunies. Votre espace indique les fonctions effectivement disponibles. La consultation publique des informations sociales reste accessible sans compte; toute demande de rendez-vous effectuée dans AccesDirectAide nécessite un compte. Une orientation ou une proposition n'est pas une admission ni une aide obtenue. Les parties concernant les comptes, les structures et les services de participation s'appliquent selon les fonctions que vous utilisez.";
export const LEGAL_DRAFTS_V18_P18 = "P18 — Calcul indicatif et questionnaire : lorsque le questionnaire fonctionne entièrement sur votre appareil, vos réponses ne sont ni transmises ni conservées par AccesDirectAide. Le moteur de calcul OpenFisca, hébergé par Scaleway en France, reçoit seulement les paramètres nécessaires au calcul autorisé, sans conservation des réponses, pour informer le public (art. 6, 1, f). Les réponses sensibles ne sont pas envoyées à ce moteur dans le circuit ordinaire. Le résultat est indicatif : seul l'organisme compétent décide. Si vous choisissez une sauvegarde ou un partage de réponses sensibles dans une fonction autorisée, une information spécifique, un consentement explicite distinct et librement retirable (art. 6, 1, a et 9, 2, a) ainsi que les conditions d'hébergement applicables sont nécessaires. Vous pouvez obtenir des informations et utiliser le questionnaire local sans ce choix.";
export const LEGAL_DRAFTS_V18_P19 = "P19 — Assistant citoyen : le service répond à partir des sources publiques vérifiées. Les questions admissibles et les extraits nécessaires peuvent être transmis au moteur Workers AI de Cloudflare par notre serveur, sans identifiant de compte ni adresse IP de l'utilisateur dans la requête applicative. N'y inscrivez pas d'identité, de coordonnées, de dossier individuel ni de donnée de santé. Les filtres de protection bloquent les données détectées mais ne garantissent pas la détection de toute donnée sensible. Les demandes individuelles sensibles restent dans le circuit local ou professionnel autorisé; aucune note protégée n'est envoyée à cet assistant. Le service ordinaire ne conserve pas les conversations; les journaux techniques ne contiennent pas le texte de la question. Base : intérêt légitime à informer le public (art. 6, 1, f). Les réponses peuvent être incomplètes ou erronées; elles ne décident pas de vos droits. Vous pouvez consulter les sources et demander une correction.";
export const LEGAL_DRAFTS_V18_P26 = "P26 — Mineurs et représentants légaux : la consultation publique est libre. Les fonctions de compte pour les mineurs, lorsqu'elles sont disponibles, sont adaptées à leur âge et à leur capacité juridique, avec vérification proportionnée de l'autorité du représentant lorsque nécessaire. Pour un service en ligne fondé sur le consentement, le mineur de 15 ans ou plus peut consentir seul dans les conditions de l'article 45 de la loi Informatique et Libertés; avant 15 ans, le consentement est donné conjointement par le mineur et le titulaire de l'autorité parentale. Cette règle ne dispense pas de vérifier la capacité à conclure un contrat ou les règles sectorielles. Les liens ne donnent pas accès à l'ensemble des données du mineur; les confidences protégées et les situations de danger suivent un circuit professionnel adapté. Les comptes, liens, périmètres, échéances et vérifications nécessaires sont traités sur la base propre à chaque service, et effacés lorsque leur finalité cesse. Une confirmation d'adresse électronique ne prouve pas l'autorité parentale.";
export const LEGAL_DRAFTS_V18_P27 = "P27 — Représentation d'une personne majeure : sur demande et après vérification humaine auprès d'une source habilitée, nous enregistrons uniquement les comptes concernés, les actes autorisés, la nécessité éventuelle d'une assistance, les dates de validité, le statut de la vérification et les traces des actes. Nous ne conservons pas le motif médical ni la décision intégrale dans la plateforme générale. Un lien déclaré ne donne aucun droit. La personne concernée est informée par un canal sûr et peut signaler une erreur; un conflit suspend l'accès contesté pendant sa vérification, sans priver la personne de ses propres droits. Le mandat volontaire repose sur le consentement (art. 6, 1, a). Pour une représentation prévue par la loi, le responsable compétent documente la disposition nationale et la base applicable (art. 6, 1, c, e ou f selon son rôle). Si la nature des informations révèle des données sensibles, une condition de l'article 9 doit être établie séparément : consentement explicite lorsqu'il est valable, ou disposition légale précise et garanties adaptées pour le professionnel habilité. Une mesure de protection ne constitue pas à elle seule une nécessité de défendre un droit en justice. À défaut, la vérification et l'accompagnement se font auprès de la structure compétente, sans conserver ces données dans ADA.";
export const LEGAL_DRAFTS_V18_P28 = "P28 — Mon Coffre (lorsqu'il est ouvert) : vous pouvez y conserver vos propres documents pour vos démarches. Ils sont chiffrés dans votre navigateur, avec une phrase secrète que vous seul connaissez, avant tout envoi : ni AccesDirectAide ni l'hébergeur ne peuvent les lire (chiffrement de bout en bout). Ils sont conservés en France par Scalingo SAS, hébergeur certifié pour les données de santé (certificat HDS n° 38436), dans un service séparé du reste du site. À la création de Mon Coffre, votre navigateur crée aussi un code de secours, affiché une seule fois, que vous imprimez ou enregistrez : il permet d'ouvrir Mon Coffre si vous oubliez votre phrase secrète ; il n'est jamais envoyé, et l'hébergeur ne garde qu'une empreinte à sens unique qui lui permet de refuser un remplacement de votre protection fait sans votre clé. Si vous perdez à la fois votre phrase secrète et votre code de secours, vos documents ne peuvent pas être récupérés. L'hébergeur voit seulement un identifiant de votre compte qui ne vous nomme pas, la taille des fichiers chiffrés, leurs dates et un journal des accès sans contenu. Base pour les documents ordinaires : exécution des conditions d'utilisation (art. 6, 1, b). Documents qui contiennent des informations sur votre santé : seulement si vous l'acceptez en cochant une case distincte, jamais pré-cochée — consentement explicite (art. 6, 1, a et art. 9, 2, a), que vous pouvez retirer dans Mon Coffre. Avant confirmation du retrait, vous êtes invité à télécharger vos documents si vous souhaitez les garder. Le retrait met fin à leur traitement fondé sur ce consentement; l'effacement suit la procédure annoncée, sauf obligation légale précise de conservation. Sans ce choix, vous pouvez utiliser Mon Coffre pour vos autres documents.";
export const LEGAL_DRAFTS_V18_P33 = "P33 — Accompagnement par une structure (lorsque cette fonction est ouverte) : le professionnel habilité peut suivre votre situation, les objectifs, étapes, rendez-vous, interventions, notes et résultats. La structure est responsable de ce traitement; elle indique la base légale adaptée à sa mission et la durée de conservation. ADA agit sur ses instructions documentées (art. 28). Les personnes habilitées n'accèdent qu'aux éléments nécessaires à leurs missions. Les notes ne sont pas consultées pour les besoins propres d'ADA; les interventions techniques exceptionnelles nécessaires sont strictement habilitées, tracées et limitées. Vous voyez l'état de votre accompagnement et les éléments que la structure vous adresse. Vos droits peuvent être exercés auprès de la structure; nous lui transmettons de façon sécurisée une demande reçue par erreur.";
export const LEGAL_DRAFTS_V18_P34 = "P34 — Comptes rendus, documents et confirmation de réception (lorsque cette fonction est ouverte) : la structure peut préparer un compte rendu, le faire vérifier et vous le communiquer. Une confirmation de réception atteste que vous avez reçu ou consulté la version désignée; elle ne signifie pas que vous acceptez son contenu. Un accord sur le contenu fait l'objet d'une action distincte, facultative lorsque la loi le permet, précédée de la lecture du document. La preuve comprend le compte vérifié, la qualité du signataire lorsqu'elle est nécessaire, la version, l'empreinte, la date et l'heure, l'intention exprimée et les événements de la procédure. Il ne s'agit pas d'une signature électronique avancée ou qualifiée ni d'un horodatage qualifié; le dispositif ne remplace pas les formalités imposées par la loi. Une procédure papier ou une signature adaptée peut être proposée sans perte injustifiée d'accès au service. Les bases et durées suivent le traitement du document et l'obligation probatoire réellement applicable (section 4).";
export const LEGAL_DRAFTS_V18_P35 = "P35 — Attribution d'une demande de rendez-vous, liste d'attente et organisation de l'équipe (lorsque ces fonctions sont ouvertes) : vos choix, le créneau, l'état de la demande et les motifs codés nécessaires servent à traiter votre demande (art. 6, 1, b). Pour l'attribution sans préférence, l'intérêt légitime de la structure à organiser le service (art. 6, 1, f) est apprécié en tenant compte de vos droits. L'attribution tient compte des compétences, du service, des disponibilités et de la capacité; elle ne note pas votre situation personnelle. Un professionnel peut accepter, réorienter, proposer un autre créneau, demander une précision ou expliquer un refus. Aucun refus de droit ou d'accès n'est décidé automatiquement. La structure est responsable de l'organisation interne de ses équipes; ADA intervient comme sous-traitant pour cette organisation. Les noms sont affichés au public seulement si cette présentation est autorisée; aucune adresse personnelle ou professionnelle de connexion n'est substituée à un nom d'affichage manquant. Les personnes peuvent demander une intervention humaine.";
export const LEGAL_DRAFTS_V18_P36 = "P36 — Assistance, corrections, réclamations et sécurité (lorsque le formulaire correspondant est disponible) : coordonnées nécessaires, référence de la demande, échanges, catégorie, état, dates et personne chargée du traitement. L'intérêt légitime à résoudre les difficultés et protéger le service (art. 6, 1, f) est la base ordinaire; l'exécution du contrat (art. 6, 1, b) ne couvre que l'assistance nécessaire au service, et une obligation légale (art. 6, 1, c) couvre notamment les demandes de droits et signalements soumis à une obligation légale. Ne communiquez pas de dossier social, de donnée de santé ou de document d'identité dans le support ordinaire. Une plainte confidentielle est traitée par une personne habilitée indépendante de la personne mise en cause; aucune transmission automatique à celle-ci. Si une information sensible est nécessaire, un canal approprié et une base légale spécifique sont déterminés avant sa conservation. Les tiers concernés reçoivent l'information prévue par l'article 14 du RGPD, sauf exception légale documentée et dans le respect des droits d'autrui. Les échanges ne sont pas utilisés pour entraîner une intelligence artificielle.";
export const LEGAL_DRAFTS_V18_P37 = "P37 — Mon plan d'action personnel (lorsque cette fonction est ouverte) : vous pouvez suivre des étapes ordinaires au moyen de choix et de dates limités, sans texte libre ni information sensible. Base : exécution du service demandé (art. 6, 1, b). Les rappels ou re-vérifications facultatifs reposent sur votre choix spécifique (art. 6, 1, a, lorsque le traitement en cause est fondé sur le consentement). Vous pouvez consulter, corriger, exporter et effacer vos étapes. Un partenaire ne les reçoit pas automatiquement.";
export const LEGAL_DRAFTS_V18_P38 = "P38 — Mesure des résultats au sein d'une structure (lorsque cette fonction est ouverte) : la structure utilise les événements nécessaires à son pilotage, sur sa base légale documentée; ADA agit sur ses instructions. Aucun classement individuel des professionnels n'est établi. Les résultats publiés hors de la structure sont seulement des statistiques effectivement anonymisées, après contrôle du risque de réidentification. Un rendez-vous, une orientation ou un dossier clôturé ne prouve pas que l'aide a été obtenue.";
export const LEGAL_DRAFTS_V18_P39 = "P39 — Proches, aidants et représentants (lorsque cette fonction est ouverte) : chaque personne dispose de son propre compte. Un lien de proximité ou un mandat volontaire ne donne pas de pouvoir légal de représentation; tout partage est spécifique, limité, révocable et fondé sur l'accord libre des personnes concernées. Les vérifications d'une autorité prévue par la loi suivent P26 et P27. L'accès cesse à la fin du mandat ou après révocation.";
export const LEGAL_DRAFTS_V18_P40 = "P40 — Accueil sur place et permanences (lorsque cette fonction est ouverte) : l'accueil peut être compté sans enregistrer l'identité. Un contact nominatif dans un accompagnement n'est enregistré que si une personne autorisée présente le code à usage unique prévu pour la structure choisie et si le suivi correspondant est autorisé. La structure documente sa base légale; ADA agit comme sous-traitant pour le suivi. L'accueil sans rendez-vous n'est pas une réservation en ligne sans compte.";
export const LEGAL_DRAFTS_V18_P41 = "P41 — Actions collectives (lorsque cette fonction est ouverte) : l'inscription demandée repose sur l'exécution du service (art. 6, 1, b). Le besoin d'accessibilité facultatif fait l'objet d'un choix explicite distinct (art. 6, 1, a et art. 9, 2, a lorsqu'il révèle une donnée sensible), sans obligation de déclarer un diagnostic. L'organisateur reçoit les seuls éléments nécessaires à l'organisation autorisée; dans le circuit anonyme, uniquement des comptes agrégés protégés. Les listes nominatives éventuelles relèvent d'un traitement distinct de la structure, expliqué avant inscription. Les listes d'attente suivent P35.";
export const LEGAL_DRAFTS_V18_P42 = "P42 — Ressources professionnelles (lorsque cette fonction est ouverte) : les contenus publics vérifiés et modèles ne comportent pas de données de dossier ni de coordonnées individuelles non autorisées. Les traitements du compte professionnel restent ceux de P4p.";
export const LEGAL_DRAFTS_V18_P43 = "P43 — Surveillance des erreurs techniques (lorsqu'elle est activée) : l'intérêt légitime à assurer la sécurité et le fonctionnement du service (art. 6, 1, f) justifie la transmission de données techniques minimisées au prestataire décrit en section 6. Aucun contenu de dossier, identifiant de session, jeton, message, corps de requête ou donnée sensible ne doit lui être transmis. Pas d'enregistrement de session ni de suivi publicitaire.";
export const LEGAL_DRAFTS_V18_P31 = "P31 — Pièces jointes d'une conversation de rendez-vous (lorsque cette fonction est ouverte) : un fichier (PDF, PNG ou JPEG, 3 Mo au plus) joint à un message est chiffré dans le navigateur de son expéditeur pour vous et pour la structure du rendez-vous, puis conservé chez Scalingo SAS, hébergeur certifié pour les données de santé ; il n'est lisible que dans cette conversation, par vous (avec la clé de Mon Coffre) et par les membres de la structure qui détiennent sa clé. AccesDirectAide ne reçoit que sa référence, sa taille et une empreinte. Base : exécution des conditions d'utilisation (art. 6, 1, b). N'y joignez pas de document qui contient des informations sur votre santé : cette possibilité n'est pas proposée à ce jour. Si elle l'est, elle demandera votre consentement explicite, recueilli par une action distincte et éclairée avant l'envoi (art. 9, 2, a); le simple dépôt d'un fichier ne vaut pas consentement explicite.";
export const LEGAL_DRAFTS_V18_PUBLIC_INTEREST = "AccesDirectAide, en sa qualité actuelle d'exploitant privé, ne revendique pas de mission d'intérêt public comme base propre. Une structure publique ou habilitée peut disposer d'une telle base pour son traitement, si elle identifie la disposition applicable. Aucune décision produisant des effets juridiques n'est prise de façon automatisée : le service ne décide d'aucun droit.";
export const LEGAL_DRAFTS_V18_P5S = "Réservation sensible (P5s) : conditions de la section 10.";
export const LEGAL_DRAFTS_V18_P6 = "Message facultatif joint à une demande (P6) : consentement à la transmission du message choisi (art. 6, 1, a); aucune donnée sensible dans le circuit ordinaire. Le partage d'une donnée sensible requiert un circuit approprié et une condition de l'article 9.";
export const LEGAL_DRAFTS_V18_P9 = "Dossiers partagés et suivi : les règles distinctes P30, P8, P33 et P34 s'appliquent, selon le responsable et la finalité.";
export const LEGAL_DRAFTS_V18_P10B = "Rappel facultatif la veille par e-mail (P10b) : consentement (art. 6, 1, a), retirable; contenu minimal non sensible.";
export const LEGAL_DRAFTS_V18_LATER_NOTE = "Ces fonctions ne sont traitées que lorsqu'elles sont effectivement disponibles selon les conditions décrites. Le refus d'un choix facultatif n'empêche pas l'utilisation du service de base.";
export const LEGAL_DRAFTS_V18_R_SUPPORT = "Demandes d'aide adressées au support par le formulaire d'aide (lorsqu'il est ouvert), y compris pour retrouver l'accès à un compte : 12 mois après la clôture de la demande.";
export const LEGAL_DRAFTS_V18_R_HISTORY = "Historique de restauration : copies de sauvegarde chiffrées, 35 jours au plus ; historique de la base de données chez Neon, pendant la fenêtre de restauration effectivement configurée, 7 jours au plus avec la formule de Neon que nous utilisons. Cette fenêtre est vérifiée à chaque changement de formule ou de configuration. Une donnée effacée peut subsister dans ces copies pendant ces durées ; elle n'est utilisée que pour réparer un incident. Pour qu'une restauration ne fasse pas revenir une personne effacée, une trace de chaque effacement (identifiant technique du compte et de la demande, date ; ni adresse ni nom) est gardée 40 jours hors de la base, chez Upstash (Francfort). Une seconde copie chiffrée de cette trace, que Cloudflare ne peut pas lire, est gardée 40 jours chez Cloudflare dans l'Union européenne.";
export const LEGAL_DRAFTS_V18_R_RECOVERY = "Demandes de récupération d'un compte (lorsqu'une personne a perdu l'accès à son adresse électronique) : la demande, la méthode de vérification utilisée et la décision sont conservées 12 mois après la décision, puis effacées. Aucune copie de pièce d'identité n'est conservée.";
export const LEGAL_DRAFTS_V18_R_WAITLIST = "Liste d'attente d'un service de rendez-vous : une demande close est effacée 90 jours après sa clôture; une demande ouverte sans suite expire au plus tard après 60 jours. Les preuves nécessaires d'une réservation acceptée suivent la durée de cette réservation.";
export const LEGAL_DRAFTS_V18_R_ALLOCATION = "Affectation et décisions relatives à une demande : les éléments personnels suivent la durée de la demande ou du rendez-vous, soit 365 jours pour les rendez-vous confirmés et 90 jours pour les demandes closes sans rendez-vous, selon les dates de référence de la politique de conservation.";
export const LEGAL_DRAFTS_V18_R_ORG = "Organisation interne : droits supprimés dès la fin de leur validité; historique des fonctions et appartenances nécessaire à la sécurité et à la preuve conservé 12 mois après leur fin. Les vues personnelles sont supprimées lorsque l'utilisateur les réinitialise ou lorsque son compte est effacé.";
export const LEGAL_DRAFTS_V18_R_TICKETS = "Support ordinaire et réclamations : 12 mois après la clôture définitive; les obligations légales, les demandes de droits et un litige identifié suivent leurs règles propres et une conservation restreinte documentée. Les dossiers en cours ne sont pas effacés prématurément.";
export const LEGAL_DRAFTS_V18_R_CASEWORK = "Accompagnement et documents : la structure indique la durée justifiée applicable à son suivi et à ses obligations; aucune durée uniforme ne remplace une règle sectorielle. Une preuve simple de réception est conservée avec le document. Pour un accord ayant une portée juridique, seules les preuves nécessaires sont archivées séparément pendant la durée justifiée prévue par la convention et la règle applicable, au maximum cinq ans après l'événement pertinent dans le cas ordinaire où ce délai est justifié, sauf obligation particulière ou litige. Le document probant doit rester vérifiable pendant cette durée. Il n'y a pas de prolongation systématique de cinq ans pour tous les documents.";
export const LEGAL_DRAFTS_V18_R_PLAN = "Plan d'action : 24 mois après la clôture d'une étape, avec possibilité d'effacement anticipé; les réglages facultatifs restent modifiables.";
export const LEGAL_DRAFTS_V18_R_RECEPTION = "Accueil : compteurs de fréquentation 400 jours; code à usage unique 15 minutes; contact nominatif éventuel selon le dossier de suivi. Actions collectives : besoin d'accessibilité supprimé à l'annulation ou au plus tard le lendemain de la fin; inscription 30 jours; page et éléments de gestion nécessaires 12 mois. Agrégats véritablement anonymes : conservation de référence de trois ans.";
export const LEGAL_DRAFTS_V18_R_RECOVERY_OPEN = "Récupération du compte : demande ouverte sans suite expirant après 30 jours à compter du moment où elle peut être examinée; demande décidée, 12 mois à compter de la décision. Les traces de preuve ne contiennent pas de copie d'identité.";
export const LEGAL_DRAFTS_V18_R_SENTRY = "Surveillance d'erreurs : événements techniques de Sentry au maximum 30 jours, sous réserve de la configuration effectivement vérifiée avant activation.";
export const LEGAL_DRAFTS_V18_MICROSOFT = "Microsoft : boîte de réception de contact, selon le contrat applicable au compte utilisé. Pour un professionnel qui choisit de relier Outlook, la plateforme interroge le calendrier via Microsoft Graph (autorisation Calendars.ReadBasic) afin d'utiliser exclusivement les plages occupées ou libres. La réponse technique de Microsoft peut contenir d'autres champs; ils sont écartés, sans conservation, journalisation ni affichage. Rien n'est écrit dans le calendrier. Les jetons sont chiffrés; la déconnexion retire l'accès. Les conditions du compte et de l'organisation Microsoft peuvent imposer un accord de son administrateur.";
export const LEGAL_DRAFTS_V18_SCALINGO = "Scalingo SAS (France) : service séparé dans la région française autorisée pour Mon Coffre, les dossiers partagés et pièces jointes, ainsi que les traitements de suivi qui relèvent du périmètre HDS, lorsque ces fonctions sont ouvertes. Certificat HDS n° 38436, sous réserve de son périmètre, de sa validité et du contrat effectivement applicable. Les documents chiffrés de bout en bout ne sont pas lisibles par l'hébergeur; d'autres données professionnelles peuvent être traitées côté serveur sous contrôle d'accès et chiffrement, sans être pour autant chiffrées de bout en bout.";
export const LEGAL_DRAFTS_V18_HDS_PARA = "Lorsqu'un hébergement pour le compte d'un tiers concerne des données de santé recueillies à l'occasion d'activités de prévention, de diagnostic, de soins ou de suivi social et médico-social, les exigences de l'article L1111-8 du code de la santé publique s'appliquent. La structure vous informe au préalable, notamment du prestataire, des finalités et de votre possibilité de vous opposer à l'hébergement pour un motif légitime. Elle examine avec vous une solution adaptée. Les données, sauvegardes, traitements et accès qui relèvent de ce périmètre ne sont pas placés dans un service non autorisé. La certification d'un hébergeur ne constitue pas une certification générale de la plateforme.";
export const LEGAL_DRAFTS_V18_SENTRY = "Sentry (Functional Software, Inc., lorsqu'il est activé) : remontée d'erreurs techniques minimisées, dans le projet de région européenne configuré pour ADA, selon l'accord de traitement applicable. Aucune session de navigation enregistrée, aucun dossier ni contenu de demande n'est transmis. Les événements sont conservés au maximum 30 jours selon la formule vérifiée. Le prestataire ne doit pas recevoir de données de santé dans ce circuit.";
export const LEGAL_DRAFTS_V18_T_HDS = "Pour le périmètre HDS, les conditions d'hébergement dans l'Espace économique européen, d'accès distant et de protection contre les accès non autorisés sont vérifiées dans le contrat et la configuration applicables; une implantation européenne ne suffit pas à elle seule à établir l'absence de tout transfert.";
export const LEGAL_DRAFTS_V18_T_PROVIDERS = "Microsoft, Sentry et Cloudflare (y compris les sauvegardes) : les transferts éventuellement nécessaires sont encadrés par le mécanisme applicable au destinataire effectif, soit une décision d'adéquation lorsque l'entité et le traitement relèvent réellement de son champ, soit des clauses contractuelles types et les mesures complémentaires nécessaires. Les mécanismes vérifiés et les pays de traitement de chacun de ces prestataires vous sont communiqués sur demande à {{contact}}. Une région de stockage européenne n'exclut pas, par elle-même, l'accès depuis un pays tiers. Aucun flux personnel nouveau ne sera activé sans cette vérification.";
export const LEGAL_DRAFTS_V18_SENSITIVE = "Une demande concernant un service dont la nature révèle une donnée de santé ou de handicap suit un circuit distinct. Avant de traiter la demande, la structure précise sa base légale, les informations strictement nécessaires et les conditions d'hébergement. Pour la réservation facultative proposée par ADA, la donnée sensible repose sur un consentement explicite, libre, distinct et retirable, lorsque cette base est appropriée (art. 6, 1, a et 9, 2, a). Un autre canal de contact est indiqué si vous ne souhaitez pas consentir. Le retrait met fin au traitement fondé sur ce consentement; la structure examine ses obligations propres. Les services qui ne peuvent pas respecter ces conditions restent accessibles par un canal externe vérifié, sans transfert du dossier par ADA. L'information préalable et l'opposition pour motif légitime prévues par le code de la santé publique sont distinctes du consentement RGPD. Aucun accès aux droits n'est subordonné à un accord général pour traiter des données de santé.";
export const LEGAL_DRAFTS_V18_MOD_REPORT = "Signaler (lorsque cette fonction est ouverte). Toute personne, avec ou sans compte, peut signaler un contenu qu'elle estime illicite ou contraire à la charte de modération (page « Charte de modération ») ou aux règles de la section 7 bis des conditions d'utilisation des particuliers, depuis la page « Signaler un contenu » ou en écrivant au point de contact indiqué dans les mentions légales. Le signalement indique pourquoi le contenu pose problème, où il se trouve (l'adresse de la page), votre nom et votre adresse électronique — sauf pour un contenu mettant en danger un enfant — et vous déclarez de bonne foi que ces informations sont exactes et complètes. Les titulaires d'un compte peuvent aussi signaler depuis la page du contenu. Si vous avez donné une adresse, vous recevez un accusé de réception, puis la décision et les recours possibles. Nom et adresse servent seulement à cela ; l'auteur du contenu ne les voit jamais. Base : obligation légale (art. 6, 1, c) pour les obligations applicables de notification et de traitement des signalements prévues par le règlement (UE) 2022/2065; intérêt légitime (art. 6, 1, f) pour les mesures volontaires proportionnées.";
export const LEGAL_DRAFTS_V18_MOD_DECIDE = "Décider. Le responsable du traitement, qui assure lui-même la modération, examine chaque signalement ; aucun contenu n'est retiré automatiquement et aucune décision n'est automatisée. Un signalement qui laisse craindre une menace pour la vie ou la sécurité d'une personne est prioritaire. Les objectifs internes de traitement sont de 24 heures pour ces signalements et de 7 jours pour les autres; il ne s'agit pas d'un service d'urgence. Les obligations légales de traitement diligent et de notification demeurent applicables. S'il fait soupçonner une infraction de ce type, les autorités sont informées. En cas de danger immédiat, appelez le 112 (ou le 15, le 17) : AccesDirectAide n'est pas un service d'urgence.";
export const LEGAL_DRAFTS_CR01_PRO_CASEWORK = "Lorsque votre structure ouvre le suivi professionnel, vous utilisez uniquement les fonctions et dossiers autorisés pour votre mission. Les notes, objectifs, comptes rendus, pièces, décisions et actions collectives sont limités à ce qui est nécessaire. Vous respectez la charte de confidentialité, le secret professionnel applicable et les instructions de votre structure; le consentement d'une personne au partage n'autorise pas toute utilisation ni tout partage ultérieur. Vous ne partagez pas un compte, ne demandez pas la phrase secrète d'autrui et ne contournez pas les droits. Vous ne copiez aucun dossier protégé dans un assistant externe, un outil non autorisé, un courriel ordinaire ou un appareil non approuvé.";
export const LEGAL_DRAFTS_CR01_PRO_FACTS = "Vous distinguez les faits observés, les déclarations, les appréciations professionnelles, les objectifs et les résultats effectivement établis. Avant de finaliser un document ou une traduction, vous vérifiez son contenu, les sources et les destinataires. Un brouillon produit par une intelligence artificielle ne vaut ni avis validé ni décision. Le professionnel conserve la responsabilité de sa validation.";
export const LEGAL_DRAFTS_CR01_PRO_ACK = "Une confirmation de lecture, un accord explicite et une signature répondent à des fonctions différentes. Ne présentez pas un accusé de réception comme une signature ni un accord comme une preuve de l'obtention d'une aide. Si une formalité impose une signature adaptée, utilisez le circuit prévu par votre structure. La personne doit pouvoir lire la version exacte, corriger une erreur et refuser un accord facultatif.";
export const LEGAL_DRAFTS_CR01_PRO_ACCESS = "L'accès d'un collègue ou d'un représentant se limite à l'autorisation vérifiée. Un changement de fonction, un départ ou une révocation entraîne le retrait des droits. Une réclamation visant un professionnel ne lui est pas adressée automatiquement. Vous informez la personne des voies indépendantes de réclamation et ne prenez aucune mesure de rétorsion.";
export const LEGAL_DRAFTS_CR01_PRO_OUTLOOK = "Si vous connectez votre calendrier Outlook, seules vos plages occupées ou libres sont utilisées; les éventuels autres champs de la réponse Microsoft Graph sont écartés, pour ne pas proposer un créneau où vous êtes occupé ; rien n'est écrit dans votre calendrier. Vous pouvez le déconnecter à tout moment.";
export const LEGAL_DRAFTS_CR01_PRO_ALLOCATION = "Lorsque l'attribution v2 est ouverte, vous pouvez accepter, demander une précision, proposer un autre créneau, réaffecter ou réorienter une demande dans vos limites de compétence. Tout refus comporte un motif compréhensible et approprié, sans divulguer une donnée de tiers. L'outil d'attribution ne décide pas d'un droit et une personne peut demander un réexamen humain. Les professionnels ne sont pas classés selon la situation des personnes accompagnées. La liste d'attente suit les règles d'équité, d'expiration et de confidentialité prévues.";
export const LEGAL_DRAFTS_CR01_PRO_ADAPTIVE = "Lorsqu’elles sont ouvertes, les fonctions adaptatives peuvent enregistrer des appartenances et responsabilités, leur validité et vos vues personnelles. La structure est responsable de la gestion de ses membres, ADA agissant pour son compte lorsque cette gestion est réalisée sur instruction. Vous pouvez demander accès et rectification; les durées sont celles de la notice. Une adresse de connexion n'est jamais utilisée comme substitut d'un nom public. Les indicateurs ne servent pas à un classement individuel automatisé.";
export const LEGAL_DRAFTS_CR01_STR_ROLE1 = "La structure est responsable de son traitement pour les informations qu'elle recueille et reçoit, pour son accompagnement et pour ses obligations propres. Elle définit et documente les finalités, la base légale, les destinataires, les durées et les mesures de protection, informe les personnes et répond à leurs demandes.";
export const LEGAL_DRAFTS_CR01_STR_ROLE2 = "Pour la gestion commune des demandes de rendez-vous et des orientations dans la plateforme, la structure et ADA sont responsables conjoints dans la mesure où ils déterminent conjointement ces finalités et moyens. L'annexe 2A précise l'accord de l'article 26 : ADA assure les fonctions communes, la sécurité et le point de contact; la structure organise l'accueil, la décision humaine et les suites de l'accompagnement. Les personnes peuvent exercer leurs droits auprès de l'un ou l'autre. L'essentiel de cet accord est mis à leur disposition.";
export const LEGAL_DRAFTS_CR01_STR_ROLE3 = "Pour l'agenda interne, la gestion interne d'équipe et l'accompagnement sous instruction de la structure, ADA intervient en qualité de sous-traitant. Une convention conforme à l'article 28 est conclue avant tout traitement. L'annexe 2B couvre les fonctions internes concernées et l'annexe 2C le suivi, les notes, les documents et les preuves. Les services ouverts, les catégories de personnes et données, les instructions, les sous-traitants autorisés, la localisation, la durée et les procédures de sortie sont déterminés pour chaque structure. La qualification des rôles résulte des opérations effectives, non de la seule dénomination contractuelle. La structure ne peut déléguer à ADA une responsabilité légale qui lui appartient. ADA demeure responsable de ses traitements propres de compte, sécurité, support et gestion de la plateforme.";
export const LEGAL_DRAFTS_CR01_STR_ROLE4 = "Les conventions définissent l'assistance pour les droits, la sécurité, l'AIPD et les violations, les restrictions de transfert, la confidentialité, l'audit, le retour ou la suppression des données et la notification de tout changement de sous-traitant. La structure vérifie ses propres pouvoirs et autorisations. Aucun accès aux dossiers n'est accordé à une structure non vérifiée.";
export const LEGAL_DRAFTS_CR01_STR_C6 = "Vérifier l'identité et les pouvoirs de son représentant contractuel, les métiers, missions, habilitations, remplacements et départs de ses membres. Ne pas imposer la publication nominative des professionnels.";
export const LEGAL_DRAFTS_CR01_STR_C7 = "Respecter le secret professionnel applicable, limiter les accès au besoin de connaître et obtenir le choix de la personne pour tout partage facultatif. Une orientation ne vaut ni transfert automatique de dossier ni autorisation de réutilisation.";
export const LEGAL_DRAFTS_CR01_STR_C8 = "Indiquer la base de chaque traitement, la durée et le canal des droits; assurer les demandes adressées par ADA et les informations relatives aux représentants et mineurs. Le secret et les droits des tiers sont examinés au cas par cas.";
export const LEGAL_DRAFTS_CR01_STR_C9 = "Traiter les refus et réorientations par une personne compétente; fournir des motifs compréhensibles. Aucune discrimination, notation des personnes ou décision défavorable automatique.";
export const LEGAL_DRAFTS_CR01_STR_C10 = "Avant partage d'un document, vérifier sa version, sa finalité et son destinataire. Prévoir un canal alternatif et la formalité de signature effectivement requise; distinguer réception, accord et signature.";
export const LEGAL_DRAFTS_CR01_STR_C11 = "Mettre en place une procédure de réclamation indépendante, une continuité de service, un responsable des incidents et la révocation immédiate des habilitations devenues inutiles.";
export const LEGAL_DRAFTS_CR01_STR_SENS1 = "Lorsque les données hébergées pour le compte de la structure relèvent de l'article L1111-8 du code de la santé publique, les traitements concernés, y compris les fichiers, journaux contenant des données sensibles, sauvegardes et accès distants, sont couverts par un service et un contrat HDS appropriés. Les ESSMS sont évalués avec une présomption de prudence pour le suivi social ou médico-social; une autre structure peut également entrer dans ce périmètre. La structure informe la personne préalablement et traite son opposition pour motif légitime, en proposant une solution adaptée. Elle détermine en outre les bases des articles 6 et 9 du RGPD, indépendamment de la certification de l'hébergeur. Un consentement ne dispense pas des exigences HDS ou du secret professionnel.";
export const LEGAL_DRAFTS_CR01_STR_SENS2 = "Une réservation sensible, un message, une pièce, un suivi ou une fonction d'intelligence artificielle ne peut être activé que pour le circuit et les catégories autorisés. Les données sensibles ne sont pas déplacées vers des prestataires ordinaires, des services de journalisation, des systèmes de notification ou des outils d'IA non autorisés. Les structures disposent de voies de contact et d'accompagnement alternatives. Les parties documentent ces conditions dans les annexes signées, vérifient les mesures et mettent à jour l'AIPD avant le traitement concerné.";
export const LEGAL_DRAFTS_CR01_STR_OPERATOR = "ADA ne revend pas les données et ne les utilise pas pour entraîner un modèle. ADA met à disposition les informations nécessaires aux obligations des parties, les preuves d'habilitation, les mesures de sécurité et le suivi des sous-traitants. En cas de fin ou de changement de prestataire, ADA assure sur instruction la restitution dans un format convenu, la révocation des accès, puis l'effacement selon la convention, sauf obligation légale. Les incidents affectant les données sont notifiés sans retard injustifié à la structure et font l'objet d'une coopération documentée. ADA et la structure assurent chacun les obligations dont ils sont effectivement responsables.";
const V18_P = Object.freeze({ P33: LEGAL_DRAFTS_V18_P33, P34: LEGAL_DRAFTS_V18_P34, P35: LEGAL_DRAFTS_V18_P35, P36: LEGAL_DRAFTS_V18_P36, P37: LEGAL_DRAFTS_V18_P37, P38: LEGAL_DRAFTS_V18_P38, P39: LEGAL_DRAFTS_V18_P39, P40: LEGAL_DRAFTS_V18_P40, P41: LEGAL_DRAFTS_V18_P41, P42: LEGAL_DRAFTS_V18_P42, P43: LEGAL_DRAFTS_V18_P43 });
/** indexes = those of notice v17 (§ 1 para 0; § 2 paras 0–1; § 3 items 18 P18, 19 P19, 25 P26, 26 P27, 27 P28, 30 P31, 32 P8 (last), para 0; § 3 bis items 0–3, para 0;
 *  § 4 items 11 support, 15 history, 40 not open (last); § 6 items 4 Microsoft, 9 Scalingo, para 1 video; § 7 para 4 Telegram (last); § 10 paras 0–1; § 13 paras 1–2) */
export const LEGAL_DRAFTS_V18_NOTICE_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    controller: { paras: { replace: { 0: [LEGAL_DRAFTS_V18_CTRL, 'p1_v18'] } } },
    status: { paras: { replace: { 0: [LEGAL_DRAFTS_V18_STATUS, 'p1_v18'] }, remove: [1] } },
    purposes: { items: { replace: { 18: [LEGAL_DRAFTS_V18_P18, 'p18_v18'], 19: [LEGAL_DRAFTS_V18_P19, 'p19_v18'], 25: [LEGAL_DRAFTS_V18_P26, 'p26_v18'], 26: [LEGAL_DRAFTS_V18_P27, 'p27_v18'],
      27: [LEGAL_DRAFTS_V18_P28, 'p28_v18'], 30: [LEGAL_DRAFTS_V18_P31, 'p31_v18'] },
      insertAfter: { 32: ['P33', 'P34', 'P35', 'P36', 'P37', 'P38', 'P39', 'P40', 'P41', 'P42', 'P43'].map((p) => [/** @type {any} */ (V18_P)[p], `${p.toLowerCase()}_v18`]) } },
      paras: { replace: { 0: [LEGAL_DRAFTS_V18_PUBLIC_INTEREST, 'p1_v18'] } } },
    'purposes-later': { title: ['3 bis. Fonctions soumises à des conditions particulières', 'title_v18'],
      items: { replace: { 0: [LEGAL_DRAFTS_V18_P5S, 'p5s_v18'], 1: [LEGAL_DRAFTS_V18_P6, 'p6_v18'], 2: [LEGAL_DRAFTS_V18_P9, 'p9_v18'], 3: [LEGAL_DRAFTS_V18_P10B, 'p10b_v18'] } },
      paras: { replace: { 0: [LEGAL_DRAFTS_V18_LATER_NOTE, 'p1_v18'] } } },
    retention: { items: { replace: { 11: [LEGAL_DRAFTS_V18_R_SUPPORT, 'support_v18'], 15: [LEGAL_DRAFTS_V18_R_HISTORY, 'history_v18'] },
      insertAfter: { 40: [[LEGAL_DRAFTS_V18_R_RECOVERY, 'recovery_v18'], [LEGAL_DRAFTS_V18_R_WAITLIST, 'waitlist_v18'], [LEGAL_DRAFTS_V18_R_ALLOCATION, 'allocation_v18'],
        [LEGAL_DRAFTS_V18_R_ORG, 'organisation_v18'], [LEGAL_DRAFTS_V18_R_TICKETS, 'tickets_v18'], [LEGAL_DRAFTS_V18_R_CASEWORK, 'casework_v18'], [LEGAL_DRAFTS_V18_R_PLAN, 'action_plan_v18'],
        [LEGAL_DRAFTS_V18_R_RECEPTION, 'reception_v18'], [LEGAL_DRAFTS_V18_R_RECOVERY_OPEN, 'recovery_open_v18'], [LEGAL_DRAFTS_V18_R_SENTRY, 'sentry_v18']] } } },
    processors: { items: { replace: { 4: [LEGAL_DRAFTS_V18_MICROSOFT, 'microsoft_v18'], 9: [LEGAL_DRAFTS_V18_SCALINGO, 'scalingo_v18'] } },
      paras: { insertAfter: { 1: [[LEGAL_DRAFTS_V18_HDS_PARA, 'hds_v18'], [LEGAL_DRAFTS_V18_SENTRY, 'sentry_v18']] } } },
    transfers: { paras: { insertAfter: { 4: [[LEGAL_DRAFTS_V18_T_HDS, 'hds_v18'], [LEGAL_DRAFTS_V18_T_PROVIDERS, 'providers_v18']] } } },
    sensitive: { title: ['10. Services sensibles', 'title_v18'], paras: { replace: { 0: [LEGAL_DRAFTS_V18_SENSITIVE, 'p1_v18'] }, remove: [1] } },
    moderation: { paras: { replace: { 1: [LEGAL_DRAFTS_V18_MOD_REPORT, 'p2_v18'], 2: [LEGAL_DRAFTS_V18_MOD_DECIDE, 'p3_v18'] } } },
  } },
});
/** a section's paragraphs appended (sections without paragraphs in the base) @param {Record<string, Array<[string, string]>>} add @returns {(d: DraftDocument) => DraftDocument} */
const appendParas = (add) => (d) => ({ ...d, sections: d.sections.map((s) => {
  const extra = add[s.id];
  if (!extra) return s;
  const base = s.paras || []; const keys = { ...(s.paraKeys || {}) };
  extra.forEach(([, k], i) => { keys[base.length + i] = k; });
  return { ...s, paras: [...base, ...extra.map(([t]) => t)], paraKeys: keys };
}) });
/** @type {DraftDocument[]} the privacy notice (from v17, approved 01/12/2026) — CR-01 (approved 01/12/2026, in force at activation); § 3 bis is no longer « proposed » */
export const LEGAL_DRAFT_DOCUMENTS_V18_NOTICE = [((d) => ({ ...d, sections: d.sections.map((s) => (s.id === 'purposes-later' ? { ...s, proposed: false } : s)) }))(
  withSections(LEGAL_DRAFTS_V18_NOTICE_CHANGES, LEGAL_DRAFTS_V18_NOTICE)(docOf(LEGAL_DRAFT_DOCUMENTS_V17_NOTICE, 'notice-confidentialite')))];
/** indexes = those of cgu-professionnel v12 (§ 4 para 3 = Outlook p4_v10) */
export const LEGAL_DRAFTS_PRO_V13_CHANGES = Object.freeze({
  'cgu-professionnel': { sections: {
    appointments: { paras: { replace: { 3: [LEGAL_DRAFTS_CR01_PRO_OUTLOOK, 'outlook_v13'] }, insertAfter: { 4: [[LEGAL_DRAFTS_CR01_PRO_ALLOCATION, 'allocation_v13']] } } },
    data: { paras: { insertAfter: { 1: [[LEGAL_DRAFTS_CR01_PRO_ADAPTIVE, 'adaptive_v13']] } } },
  } },
});
/** @type {DraftDocument[]} the professional terms (from v12, approved 25/11/2026) — CR-01: § 3 four paragraphs (case follow-up, facts / drafts, acknowledgement, access), § 4, § 5 */
export const LEGAL_DRAFT_DOCUMENTS_PRO_V13 = [appendParas({ use: [[LEGAL_DRAFTS_CR01_PRO_CASEWORK, 'p1_v13'], [LEGAL_DRAFTS_CR01_PRO_FACTS, 'p2_v13'], [LEGAL_DRAFTS_CR01_PRO_ACK, 'p3_v13'], [LEGAL_DRAFTS_CR01_PRO_ACCESS, 'p4_v13']] })(
  withSections(LEGAL_DRAFTS_PRO_V13_CHANGES, LEGAL_DRAFTS_PRO_V13)(docOf(LEGAL_DRAFT_DOCUMENTS_PRO_V12, 'cgu-professionnel')))];
/** indexes = those of conditions-structures v9 (§ 3 paras 0–2, § 4 items 0–4, § 5 para 0) */
export const LEGAL_DRAFTS_STRUCTURES_V10_CHANGES = Object.freeze({
  'conditions-structures': { sections: {
    roles: { paras: { replace: { 0: [LEGAL_DRAFTS_CR01_STR_ROLE1, 'p1_v10'], 1: [LEGAL_DRAFTS_CR01_STR_ROLE2, 'p2_v10'], 2: [LEGAL_DRAFTS_CR01_STR_ROLE3, 'p3_v10'] },
      insertAfter: { 2: [[LEGAL_DRAFTS_CR01_STR_ROLE4, 'p4_v10']] } } },
    commitments: { items: { insertAfter: { 4: [[LEGAL_DRAFTS_CR01_STR_C6, 'i6_v10'], [LEGAL_DRAFTS_CR01_STR_C7, 'i7_v10'], [LEGAL_DRAFTS_CR01_STR_C8, 'i8_v10'], [LEGAL_DRAFTS_CR01_STR_C9, 'i9_v10'],
      [LEGAL_DRAFTS_CR01_STR_C10, 'i10_v10'], [LEGAL_DRAFTS_CR01_STR_C11, 'i11_v10']] } } },
    sensitive: { paras: { replace: { 0: [LEGAL_DRAFTS_CR01_STR_SENS1, 'p1_v10'] }, insertAfter: { 0: [[LEGAL_DRAFTS_CR01_STR_SENS2, 'p2_v10']] } } },
  } },
});
/** @type {DraftDocument[]} the structure conditions (from v9, approved 23/11/2026) — CR-01 roles 2A / 2B / 2C, commitments, HDS, operator commitments */
export const LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V10 = [appendParas({ operatorCommitments: [[LEGAL_DRAFTS_CR01_STR_OPERATOR, 'p1_v10']] })(
  withSections(LEGAL_DRAFTS_STRUCTURES_V10_CHANGES, LEGAL_DRAFTS_STRUCTURES_V10)(docOf(LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V9, 'conditions-structures')))];

/*
 * D-2026-12-02-01 (owner decision 02/12/2026, CONTROL/master/completion/OWNER_DECISION_2026-12-02_PILOTAGE_SELECTIONS.md) — notice-confidentialite v19-2026-12-02,
 * cgu-professionnel v14-2026-12-02, conditions-structures v11-2026-12-02: the French clauses the owner approved as DRAFTING decisions for Pilotage
 * (pro.outcome_measurement, P38) and Sélections d'orientation (pro.orientation_selections, new P44), reconciled with the CR-01 versions they extend.
 * Signed by the owner on 03/12/2026 WITH RESERVATIONS (OWNER_SIGNATURE_D0212_2026-12-03.md); the audit of 03/12/2026 found passages to correct, carried
 * by notice v20 / cgu-professionnel v15 / conditions-structures v12 (D0303 below) — these three are therefore never published as such. Originally
 * PROPOSED: not approved for activation until the owner signs the consolidated package (ADA_DOSSIER_FINAL_SIGNATURE.pdf); in force only once
 * VITE_LEGAL_DOCS_APPROVED_VERSION names them (a release step). Never an overwrite of v18 / v13 / v10, which stay byte for byte (hash pins).
 */
export const LEGAL_DRAFTS_D0212_DATE = '2026-12-02';
export const LEGAL_DRAFTS_D0212_STATUS = 'APPROVED WITH RESERVATIONS — dossier consolidé signé le 03/12/2026 par le responsable avec réserves (OWNER_SIGNATURE_D0212_2026-12-03.md : vérification des versions intégrales, des garanties contractuelles des sous-traitants et de la conformité avec les fonctionnalités effectivement disponibles) ; non publié : les corrections sont portées par notice v20 / cgu-professionnel v15 / conditions-structures v12 (03/12/2026), en attente de signature';
export const LEGAL_DRAFTS_V19_NOTICE = 'v19-2026-12-02';
export const LEGAL_DRAFTS_PRO_V14 = 'v14-2026-12-02';
export const LEGAL_DRAFTS_STRUCTURES_V11 = 'v11-2026-12-02';
export const LEGAL_DRAFTS_V19_P38 = "P38 — Pilotage d'une structure (lorsque cette fonction est ouverte) : lorsqu’une structure utilise les fonctions de pilotage, les informations nécessaires à la gestion de son activité et au suivi de ses résultats sont traitées pour son compte, conformément à ses instructions et à la base juridique applicable à son activité. AccesDirectAide agit en qualité de sous-traitant pour ce traitement, sans préjudice de ses responsabilités propres pour les autres traitements qu’il détermine. Les indicateurs distinguent notamment les rendez-vous, les orientations, les démarches, les services rendus, les résultats déclarés ou vérifiés et les situations dont le résultat demeure inconnu. Ils ne constituent ni une décision relative aux droits des personnes ni un classement individuel automatisé des professionnels.";
export const LEGAL_DRAFTS_V19_P44 = "P44 — Sélections d’orientation (lorsque cette fonction est ouverte) : les professionnels habilités peuvent constituer des sélections de ressources vérifiées afin de préparer une orientation vers des aides, des démarches ou des services. Ces sélections ne déterminent pas l’éligibilité d’une personne à une prestation. Les collections générales de ressources ne doivent contenir aucune information concernant une personne identifiable. Les sélections individuelles sont traitées pour le compte de la structure, selon la base juridique applicable à son activité, dans le respect des autorisations, de la confidentialité et des règles relatives aux données sensibles. Les données personnelles de santé et les autres données relevant d’une protection particulière ne sont traitées que dans les parcours expressément autorisés, avec les garanties juridiques, techniques et d’hébergement applicables. Une sélection individuelle n’est rattachée à un dossier et transmise à la personne que si les conditions d’accès, de partage et de protection applicables sont réunies. Les notes de travail internes du professionnel ne sont pas communiquées par cette transmission. Les personnes concernées peuvent exercer leurs droits auprès du responsable du traitement compétent, avec l’assistance d’AccesDirectAide dans les conditions prévues par le RGPD.";
export const LEGAL_DRAFTS_V19_R_PILOTAGE = "Pilotage d'une structure (lorsque cette fonction est ouverte) : les données sources restent soumises à leurs propres durées de conservation. Les journaux d’export sont conservés pendant douze mois. Les éventuels historiques effectivement anonymisés sont conservés pendant trois ans. Les résultats diffusés en dehors de la structure ne comportent que des statistiques dont le caractère anonyme a été vérifié.";
export const LEGAL_DRAFTS_V19_R_SELECTIONS = "Sélections d’orientation (lorsque cette fonction est ouverte) : les sélections indépendantes sont supprimées après douze mois sans utilisation substantielle ou confirmation de leur nécessité, ou quatre-vingt-dix jours après leur archivage. Les sélections rattachées à un accompagnement suivent la durée nécessaire à celui-ci et la politique documentée de la structure responsable. Les journaux d’audit concernés sont conservés douze mois, sous réserve d’une obligation particulière dûment justifiée.";
export const LEGAL_DRAFTS_PRO_V14_SELECTIONS = "Sélections d’orientation (lorsque cette fonction est ouverte) : une sélection est un outil d’orientation; elle ne détermine pas l’éligibilité d’une personne, ne constitue ni une recommandation médicale ni la confirmation d’une orientation. Dans une sélection non protégée, n’indiquez aucune information permettant d’identifier une personne : nom, coordonnées, numéro de dossier, situation médicale, handicap ou autre information confidentielle. Utilisez uniquement des références et des informations compatibles avec ce mode. Pour une situation individuelle nécessitant des données protégées, utilisez le parcours sécurisé prévu à cet effet.";
export const LEGAL_DRAFTS_PRO_V14_PILOTAGE = "Pilotage (lorsque cette fonction est ouverte) : les indicateurs servent à la gestion de l’activité de votre structure, pour son compte. Ils ne constituent ni une décision relative aux droits des personnes ni un classement individuel automatisé des professionnels. Un rendez-vous, une orientation ou une démarche accomplie ne prouve pas que l’aide a été obtenue.";
export const LEGAL_DRAFTS_STRUCTURES_V11_ROLE5 = "Pilotage et sélections d’orientation (lorsque ces fonctions sont ouvertes) : AccesDirectAide agit en qualité de sous-traitant de la structure (annexe 2E). Avant tout traitement de données personnelles réelles, la structure indique la base juridique applicable à son activité (article 6, paragraphe 1, point e, c, f ou b du RGPD, selon le cas, avec l’analyse correspondante) et, pour les données relevant de l’article 9, la condition applicable; aucune base juridique uniforme n’est appliquée à toutes les structures. Le partage d’informations avec la personne ou un tiers repose sur sa propre base et sa propre autorisation.";
/** indexes = those of notice v18 (purposes: P38 at 38, P43 at 43; retention: 51 items) */
export const LEGAL_DRAFTS_V19_NOTICE_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    purposes: { items: { replace: { 38: [LEGAL_DRAFTS_V19_P38, 'p38_v19'] }, insertAfter: { 43: [[LEGAL_DRAFTS_V19_P44, 'p44_v19']] } } },
    retention: { items: { insertAfter: { 50: [[LEGAL_DRAFTS_V19_R_PILOTAGE, 'pilotage_v19'], [LEGAL_DRAFTS_V19_R_SELECTIONS, 'selections_v19']] } } },
  } },
});
/** @type {DraftDocument[]} the privacy notice (from v18, CR-01) — D-2026-12-02-01: P38 Pilotage, P44 Sélections, two § 4 lines */
export const LEGAL_DRAFT_DOCUMENTS_V19_NOTICE = [withSections(LEGAL_DRAFTS_V19_NOTICE_CHANGES, LEGAL_DRAFTS_V19_NOTICE)(docOf(LEGAL_DRAFT_DOCUMENTS_V18_NOTICE, 'notice-confidentialite'))];
/** @type {DraftDocument[]} the professional terms (from v13, CR-01) — § 3: Sélections (approved warning) and Pilotage */
export const LEGAL_DRAFT_DOCUMENTS_PRO_V14 = [appendParas({ use: [[LEGAL_DRAFTS_PRO_V14_SELECTIONS, 'selections_v14'], [LEGAL_DRAFTS_PRO_V14_PILOTAGE, 'pilotage_v14']] })(
  withSections({ 'cgu-professionnel': { sections: {} } }, LEGAL_DRAFTS_PRO_V14)(docOf(LEGAL_DRAFT_DOCUMENTS_PRO_V13, 'cgu-professionnel')))];
/** @type {DraftDocument[]} the structure conditions (from v10, CR-01) — § 3: roles and legal basis of Pilotage and Sélections */
export const LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V11 = [appendParas({ roles: [[LEGAL_DRAFTS_STRUCTURES_V11_ROLE5, 'p5_v11']] })(
  withSections({ 'conditions-structures': { sections: {} } }, LEGAL_DRAFTS_STRUCTURES_V11)(docOf(LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V10, 'conditions-structures')))];

/*
 * D0303 (03/12/2026) — the corrections of the text-conformity audit (CONTROL/master/completion/LEGAL_READINESS_2026-12-01/
 * D0212_TEXT_CONFORMITY_AUDIT_2026-12-03.md, « Corrections needed ») that lift the owner's reservation of 03/12/2026 on v19 / v14 / v11
 * (OWNER_SIGNATURE_D0212_2026-12-03.md: « conformité avec les fonctionnalités effectivement disponibles »). New versions, never an overwrite: v19 / v14 / v11
 * stay byte for byte (they are hash-pinned in tests and in the signed PDF).
 *   notice v20     P23 (social referrals): the essentials of the art. 26 arrangement written out (§ 9 describes appointments only; audit 10);
 *                  § 4 Pilotage: the actual rule of the exported file (5 distinct persons, complementary suppression, complete calendar quarters; « ce seuil seul ne
 *                  prouve pas l'anonymat ») instead of « dont le caractère anonyme a été vérifié » (audit 6) + « pas encore activée » (audit 8);
 *                  § 4 Sélections: linked selections deleted with the case and, by default, 2 years after the last contact (retention-policy.js
 *                  ORIENTATION_BASKET_LINKED_DAYS 730) or the structure's documented shorter period, 30 days to 2 years (R12 SEL2: declared with
 *                  its Sélections legal basis, Structure.settings_json; audit 4) + « pas encore activée » (audit 8);
 *                  § 5: the administrators' per-member activity counts (/api/pro/team/stats, api/_handlers/pro/team-stats.js; audit 10).
 *   cgu-pro v15    § 3 Sélections: the secure path « lorsqu'il est disponible ; à défaut, n'enregistrez pas ces informations dans ADA » (PROTECTED refused
 *                  503 PROTECTED_PATH_UNAVAILABLE while pro.case_management is closed; audit 5).
 *   structures v12 § 3: annexes 2A (art. 26 appointments) / 2B (art. 26 orientations) / 2C (art. 28 module C) / 2E (art. 28 Pilotage, Sélections); for the
 *                  functions already open (agenda, Outlook free/busy, team management) these conditions, accepted by the structure's administrator at
 *                  sign-up (api/_utils/pro-terms.js), ARE the art. 28(3) contract, with its mandatory elements (p4_v12); 2C / 2E before their modules;
 *                  the 2E acceptance recorded in the application (StructureLegalBasis, api/_services/legal-basis.js) (audit 2, 3).
 * R11 modules (coordinator request 03/12/2026, R11_MODULES_OPENING_2026-12-03/PASSAGES_A_INTEGRER_FR.md):
 *   notice v20     X1-1 P39 complement (disclosure to a structure, every view shown); X3-1 P41 (a session's waiting place is an event registration, 24 h offer,
 *                  30 days, not P35); X3-3 § 4 event waiting list; § 4 « pas encore activée » on waitlist 90 d / allocation 365-90 d / organisation history /
 *                  reception counters and collective-action elements (purge steps decided, not approved, or no key).
 *   cgu-pro v15    X2-1 reception (counting without identity, the person's own code).
 *   structures v12 X2-2 reception counting inside the art. 28(3) contract of p3 (annex 2B is the art. 26 orientation annex since audit 2, so not there).
 *   D-1            the waiting-list sign-up text: src/config/waitlistNotice.js (v20-waitlist-2026-12-03, recorded by rdv-waitlist.js).
 * R11 modules, second pass (coordinator request 03/12/2026, PASSAGES § P, § S, § X3-2; the four remaining modules made ready to sign):
 *   notice v20     P36 corrected (the operator, independent of a professional or a structure complained about — not of himself); S-3 after P36 (single
 *                  operator, no guaranteed delay except the legal ones, a complaint about the operator: recorded, acknowledged, CNIL); § 4 support / tickets /
 *                  action plan « pas encore activée » (supportRequestsDeleted, parcoursClosedStepsDeleted not in approvedSteps).
 *   cgu-pro v15    P-1 after adaptive_v13 (section data: the member's access to their organisation data; copy = GET /api/pro/workspace?export=1);
 *                  X3-2 collective actions (section use, after reception).
 *   structures v12 p3: collective actions (counts, no participant list; minimised 12 months / deleted 3 years after, gdpr-purge-r11-steps.js, dry run),
 *                  v2 allocation and internal organisation inside the art. 28(3) contract.
 * R12 final accuracy pass (03/12/2026):
 *   notice v20     § 8 rights.pro_rights_v20 replaces pro_v9 (the self-service export of one's organisation data, button in « Mon espace de travail »);
 *                  § 4 retention.parcours_v20 = parcours_v10 + « pas encore activés » (24-month erasure and its 30-day notice: step not approved).
 *   structures v12 p3: each element with its true duration (allocation record: notice § 4; declared capacity / units / organisation template: as long as
 *                  the structure keeps them; resource booking: with its appointment); the minimised collective entry keeps programme code, registration
 *                  mode, end day and counts.
 * PROPOSED: in force only once the owner signs and VITE_LEGAL_DOCS_APPROVED_VERSION names them (a release step, not done here).
 */
export const LEGAL_DRAFTS_D0303_DATE = '2026-12-03';
export const LEGAL_DRAFTS_D0303_STATUS = 'PROPOSED — corrections du 03/12/2026 levant les réserves de la signature du 03/12/2026 (audit de conformité des textes), version en attente de la signature du responsable';
export const LEGAL_DRAFTS_V20_NOTICE = 'v20-2026-12-03';
export const LEGAL_DRAFTS_PRO_V15 = 'v15-2026-12-03';
export const LEGAL_DRAFTS_STRUCTURES_V12 = 'v12-2026-12-03';
export const LEGAL_DRAFTS_V20_P23 = "P23 — Orientation sociale vers une autre structure (hors santé) : un professionnel vous propose une orientation et vous la confirmez dans Mon Espace avec un code à usage unique. Sont traités les structures d'envoi et d'accueil, des motifs pris dans une liste fermée, l'état de l'orientation et, si vous le cochez, votre adresse électronique ou votre téléphone, que seule la structure d'accueil voit tant que l'orientation est en cours. Aucun document ni aucune information de santé. Vous pouvez retirer votre accord à tout moment. Pour la gestion de l'orientation dans la plateforme, l'exploitant et les structures sont responsables conjoints (article 26 du RGPD). L'essentiel de leur accord : l'exploitant fait fonctionner la plateforme, vérifie les structures, applique votre accord et traite les demandes d'exercice des droits faites par son intermédiaire ; la structure qui propose l'orientation et celle qui la reçoit décident chacune de ce qui leur revient (proposer, accepter, demander une précision ou refuser) et sont responsables de leur propre suivi en dehors de la plateforme. Vous pouvez exercer vos droits auprès de l'un ou de l'autre. Base : votre consentement (art. 6, 1, a).";
export const LEGAL_DRAFTS_V20_PRO_RECIPIENTS = "Pour un compte professionnel, les administrateurs de votre structure voient aussi votre adresse professionnelle, votre rôle, l'état de votre compte, vos préférences de notification et le journal des actions de la structure, et peuvent les exporter (export des données de la structure). Ils voient également, pour chaque membre actif de l'équipe, le nombre de rendez-vous qu'il a créés au cours des 30 derniers jours et, lorsque le suivi des accompagnements est ouvert, le nombre de dossiers ouverts qui lui sont attribués ; ces compteurs servent à organiser l'équipe et ne constituent pas un classement des professionnels. Votre nom affiché et votre fonction, si vous les indiquez, ne sont pas publiés sur le site public.";
export const LEGAL_DRAFTS_V20_R_PILOTAGE = "Pilotage d'une structure (lorsque cette fonction est ouverte) : les données sources restent soumises à leurs propres durées de conservation. Les journaux d’export sont conservés pendant douze mois. Lors du premier export d’un trimestre, ses indicateurs anonymes publiés sont figés (sans aucun identifiant de personne) et conservés pendant trois ans. Le fichier d’indicateurs qui peut être diffusé en dehors de la structure ne contient que des statistiques agrégées par trimestre civil complet : toute valeur qui porte sur moins de 5 personnes distinctes est masquée, et d’autres valeurs sont masquées en complément pour qu’elle ne puisse pas être retrouvée par différence. Ce seuil seul ne prouve pas l’anonymat. La suppression automatique des journaux d’export et des indicateurs figés à leur échéance n’est pas encore activée.";
export const LEGAL_DRAFTS_V20_R_VAULT = "Mon Coffre : vos documents sont gardés jusqu'à ce que vous les supprimiez ou que votre compte soit effacé (Mon Coffre est effacé en premier). Les copies de sauvegarde de l'hébergeur certifié HDS suivent la durée de rotation fixée par sa politique de sécurité, en France ; un document supprimé ne peut pas réapparaître après une restauration.";   // HDS matrix 03/12: G-HDS-3/4 closed from Scalingo annex 2.5.0 + cert 38436 rev 2, no written confirmation pending
export const LEGAL_DRAFTS_V20_R_SELECTIONS = "Sélections d’orientation (lorsque cette fonction est ouverte) : les sélections indépendantes sont supprimées après douze mois sans utilisation substantielle ou confirmation de leur nécessité, ou quatre-vingt-dix jours après leur archivage. Les sélections rattachées à un accompagnement sont supprimées avec le dossier concerné et, par défaut, 2 ans après le dernier contact dans l’accompagnement ; ou la durée plus courte documentée par la structure (30 jours à 2 ans). Les journaux d’audit concernés sont conservés douze mois, sous réserve d’une obligation particulière dûment justifiée. La suppression automatique à ces échéances n’est pas encore activée.";
export const LEGAL_DRAFTS_PRO_V15_SELECTIONS = "Sélections d’orientation (lorsque cette fonction est ouverte) : une sélection est un outil d’orientation; elle ne détermine pas l’éligibilité d’une personne, ne constitue ni une recommandation médicale ni la confirmation d’une orientation. Dans une sélection non protégée, n’indiquez aucune information permettant d’identifier une personne : nom, coordonnées, numéro de dossier, situation médicale, handicap ou autre information confidentielle. Utilisez uniquement des références et des informations compatibles avec ce mode. Pour une situation individuelle nécessitant des données protégées, utilisez le parcours sécurisé prévu à cet effet lorsqu’il est disponible ; à défaut, n’enregistrez pas ces informations dans ADA.";
export const LEGAL_DRAFTS_STRUCTURES_V12_ROLE2 = "Pour la gestion commune des demandes de rendez-vous et des orientations dans la plateforme, la structure et ADA sont responsables conjoints dans la mesure où ils déterminent conjointement ces finalités et moyens. L'accord de l'article 26 est précisé par l'annexe 2A pour les rendez-vous et par l'annexe 2B pour les orientations : ADA assure les fonctions communes, la sécurité et le point de contact; la structure organise l'accueil, la décision humaine et les suites de l'accompagnement. Les personnes peuvent exercer leurs droits auprès de l'un ou l'autre. L'essentiel de ces accords est mis à leur disposition dans la notice de confidentialité.";
export const LEGAL_DRAFTS_STRUCTURES_V12_ROLE3 = "Pour l'agenda interne des professionnels (créneaux et, lorsqu'un professionnel connecte son calendrier Outlook, ses plages occupées ou libres) et pour la gestion interne de l'équipe (invitations, rôles, désactivation des comptes, compteurs d'activité par membre réservés aux administrateurs), ADA intervient en qualité de sous-traitant de la structure. Pour ces fonctions, les présentes conditions, acceptées pour la structure par son administrateur·rice lors de l'ouverture de son espace ADA Pro, constituent le contrat prévu à l'article 28, paragraphe 3, du RGPD : l'objet et la durée du traitement sont ceux du raccordement (section 7); sa nature et sa finalité sont l'organisation des rendez-vous et de l'équipe de la structure; les personnes concernées sont les membres de l'équipe et les personnes qui demandent un rendez-vous; les catégories de données et les sous-traitants ultérieurs autorisés sont ceux décrits dans la notice de confidentialité (sections 3, 4 et 6). Il en va de même pour le comptage de l'accueil (lorsque cette fonction est ouverte) : ADA enregistre, pour le compte de la structure, le nombre de passages par jour, lieu, canal et motif choisi dans une liste, sans aucune identité, pendant 400 jours, les lui restitue sous forme de comptes et ne les réutilise pas pour ses propres fins. Il en va de même pour l'organisation des actions collectives de la structure (lorsque cette fonction est ouverte) : ADA enregistre, pour son compte, le programme et le mode de chaque séance, les membres qui en sont responsables et les comptes de présence, sans aucune liste de participants ; ces éléments sont réduits au code du programme, au mode d'inscription, au jour de fin et aux comptes de présence, sans identifiant de membre, 12 mois après la fin de la séance, puis supprimés trois ans après ; ADA ne les réutilise pas pour ses propres fins. La réduction et la suppression automatiques à ces échéances ne sont pas encore activées. Il en va de même, lorsque la structure active l'attribution v2 des demandes de rendez-vous : ADA tient pour son compte le dossier d'affectation, pendant les durées indiquées dans la notice de confidentialité (section 4), la capacité déclarée de ses membres, tant que la structure ne la modifie pas ou ne la retire pas, et la réservation de ses ressources partagées (ressource et nombre d'unités, sans donnée sur la personne), qui reste attachée à son rendez-vous et est supprimée avec lui ou lorsque le service du rendez-vous change ; ADA ne les réutilise pas pour ses propres fins. Il en va de même pour l'organisation interne de la structure (lorsque cette fonction est ouverte) : unités, appartenances et leurs dates de validité, remplacements, fonctions confirmées, modèles d'organisation et vues enregistrées de ses membres ; les appartenances, remplacements, fonctions et vues enregistrées sont conservés pendant les durées indiquées dans la notice de confidentialité (section 4), les unités et le modèle d'organisation choisi tant que la structure ne les modifie pas (une unité peut être désactivée, elle n'est pas supprimée) ; ADA ne les réutilise pas pour ses propres fins. Les engagements d'ADA prévus par cet article figurent au paragraphe suivant. Les fonctions qui exigent une annexe particulière ne sont utilisées par la structure qu'après l'acceptation ou la signature de cette annexe pour elle : l'annexe 2C pour le suivi, les notes, les documents et les preuves, l'annexe 2E pour le pilotage et les sélections d'orientation. La qualification des rôles résulte des opérations effectives, non de la seule dénomination contractuelle. La structure ne peut déléguer à ADA une responsabilité légale qui lui appartient. ADA demeure responsable de ses traitements propres de compte, sécurité, support et gestion de la plateforme.";
export const LEGAL_DRAFTS_STRUCTURES_V12_ROLE4 = "Lorsqu'ADA agit en qualité de sous-traitant, ADA : traite les données uniquement sur instruction documentée de la structure (les présentes conditions, les annexes applicables, les réglages qu'elle choisit dans ADA Pro et ses instructions écrites), y compris pour les transferts hors de l'Union européenne, et l'informe si une instruction lui paraît contraire au RGPD; veille à ce que les personnes autorisées à traiter les données soient tenues à la confidentialité; met en œuvre les mesures de sécurité prévues à l'article 32; ne fait appel qu'aux sous-traitants ultérieurs indiqués dans la notice de confidentialité, en leur imposant les obligations prévues à l'article 28, paragraphe 4, et informe préalablement la structure de tout ajout ou remplacement afin qu'elle puisse s'y opposer; aide la structure à répondre aux demandes d'exercice des droits des personnes et à respecter ses obligations relatives à la sécurité, aux violations de données, à l'analyse d'impact et à la consultation préalable; au terme du raccordement, supprime ou restitue les données selon le choix de la structure, sauf obligation légale de conservation; met à sa disposition les informations nécessaires pour démontrer le respect de ces obligations et permet des audits raisonnables. La structure vérifie ses propres pouvoirs et autorisations. Aucun accès aux dossiers n'est accordé à une structure non vérifiée.";
export const LEGAL_DRAFTS_STRUCTURES_V12_ROLE5 = "Pilotage et sélections d’orientation (lorsque ces fonctions sont ouvertes) : AccesDirectAide agit en qualité de sous-traitant de la structure (annexe 2E). Avant toute utilisation de ces fonctions, un·e administrateur·rice de la structure accepte pour elle, dans l’application, la version en vigueur des présentes conditions et de l’annexe 2E; cette acceptation est enregistrée avec son auteur·e, sa date et les versions acceptées. Avant tout traitement de données personnelles réelles, la structure indique la base juridique applicable à son activité (article 6, paragraphe 1, point e, c, f ou b du RGPD, selon le cas, avec l’analyse correspondante) et, pour les données relevant de l’article 9, la condition applicable; aucune base juridique uniforme n’est appliquée à toutes les structures. Le partage d’informations avec la personne ou un tiers repose sur sa propre base et sa propre autorisation.";
// R11 modules (CONTROL/…/R11_MODULES_OPENING_2026-12-03/PASSAGES_A_INTEGRER_FR.md, coordinator request 03/12/2026): X1-1, X3-1, X3-3, X2-1, D-1 and the
// « pas encore activée » caveat on § 4 lines whose purge step is decided but not approved (retention-policy.js approvedSteps; gdpr-purge.js « dry run until
// approved »: waitlistEntriesEndedDeleted, appointmentAllocationRecordsDeleted, receptionCountersPruned, eventRegistrationsDeleted) or has no key at all
// (organisation history; collective-action pages and management elements in Structure.settings_json.collectiveActions).
export const LEGAL_DRAFTS_V20_P39_STRUCTURES = "Dans « Mes proches et mes représentants », vous voyez en un seul endroit les liens enregistrés dans votre compte. Vous pouvez demander que vos communications soient protégées : la structure qui vous accompagne en est alors informée, pour adapter ses échanges. Si une mesure de protection vous concernant a été vérifiée, vous pouvez accepter, structure par structure, qu'une structure qui vous accompagne en soit informée (nature de la mesure, domaines, durée, date de vérification). Cet accord est facultatif, distinct pour chaque structure et retirable à tout moment ; son retrait empêche les nouvelles consultations. Chaque consultation par une structure est enregistrée et vous est montrée. Aucune autre information sur vos proches (foyer, personnes de confiance, adresse de votre représentant) n'est communiquée. Base : votre consentement (art. 6, 1, a). Durées : celles des preuves de choix (section 4).";
export const LEGAL_DRAFTS_V20_P41 = LEGAL_DRAFTS_V18_P41.replace(/ Les listes d'attente suivent P35\.$/, '') + " Lorsque la séance est complète, vous pouvez vous inscrire sur sa liste d'attente : une place libérée vous est proposée dans l'ordre d'inscription et réservée pour vous pendant 24 heures au plus ; l'organisateur voit le rang et l'état des inscriptions en attente, jamais votre identité ni votre besoin. Une inscription en attente suit les durées des inscriptions aux événements (section 4).";
export const LEGAL_DRAFTS_V20_R_EVENT_WAITLIST = "Liste d'attente d'un événement : une inscription en attente ou une place proposée est supprimée avec les inscriptions, 30 jours après la fin de l'événement ; un besoin d'accessibilité déclaré en attente suit la même règle que pour une inscription. La suppression automatique à cette échéance n'est pas encore activée.";
export const LEGAL_DRAFTS_V20_R_WAITLIST = LEGAL_DRAFTS_V18_R_WAITLIST + " L'effacement automatique 90 jours après la clôture n'est pas encore activé.";
export const LEGAL_DRAFTS_V20_R_ALLOCATION = LEGAL_DRAFTS_V18_R_ALLOCATION + " La suppression automatique de ces éléments à ces échéances n'est pas encore activée.";
export const LEGAL_DRAFTS_V20_R_ORG = LEGAL_DRAFTS_V18_R_ORG + " La suppression automatique de cet historique à son échéance n'est pas encore activée.";
export const LEGAL_DRAFTS_V20_R_RECEPTION = LEGAL_DRAFTS_V18_R_RECEPTION + " Les compteurs de plus de 400 jours sont retirés à chaque nouvel enregistrement de la structure ; leur suppression automatique quotidienne, comme celle des éléments des actions collectives à ces échéances, n'est pas encore activée.";
export const LEGAL_DRAFTS_PRO_V15_RECEPTION = "Accueil et permanences (lorsque cette fonction est ouverte) : vous comptez les passages sans saisir de nom ni de description ; seuls le jour, le lieu, le canal et un motif choisi dans une liste sont enregistrés. Un passage n'est rattaché au suivi d'une personne que si elle vous présente le code qu'elle a elle-même demandé pour votre structure et si le suivi de son dossier vous est autorisé. N'essayez pas de deviner ou de réutiliser un code ; les tentatives sont limitées et chaque rattachement est journalisé.";
export { WAITLIST_NOTICE_V20_TEXT as LEGAL_DRAFTS_V20_WAITLIST_JIT } from './waitlistNotice.js';
/** R11 S-3 (support.tickets, AIPD R11-2-S risk S6): P36 promised « une personne habilitée indépendante » for every complaint — true for a complaint about a
 *  professional or a structure (the operator handles it), false for one about the operator himself (single operator): stated as such, and in the next item */
const V18_P36_INDEPENDENT = "Une plainte confidentielle est traitée par une personne habilitée indépendante de la personne mise en cause; aucune transmission automatique à celle-ci.";
if (!LEGAL_DRAFTS_V18_P36.includes(V18_P36_INDEPENDENT)) throw new Error('legal-drafts: P36 v18 sentence not found');
export const LEGAL_DRAFTS_V20_P36 = LEGAL_DRAFTS_V18_P36.replace(V18_P36_INDEPENDENT, "Une plainte confidentielle visant un professionnel ou une structure est traitée par l'exploitant, indépendant de la personne mise en cause; aucune transmission automatique à celle-ci.");
export const LEGAL_DRAFTS_V20_P36_OPERATOR = "Le service est exploité par une seule personne : les demandes sont traitées dans l'ordre et selon leur urgence, sans délai garanti, à l'exception des délais prévus par la loi pour l'exercice de vos droits. Si votre réclamation vise l'exploitant lui-même, aucune personne indépendante n'est disponible pour l'examiner : elle est enregistrée, sa réception vous est confirmée et vous pouvez à tout moment saisir la CNIL.";
/** § 4: steps supportRequestsDeleted (SUPPORT_REQUEST_DAYS 365) and parcoursClosedStepsDeleted (PARCOURS_CLOSED_STEP_DAYS 730) are not in approvedSteps (retention-policy.js) */
export const LEGAL_DRAFTS_V20_R_SUPPORT = LEGAL_DRAFTS_V18_R_SUPPORT + " La suppression automatique à cette échéance n'est pas encore activée.";
export const LEGAL_DRAFTS_V20_R_TICKETS = LEGAL_DRAFTS_V18_R_TICKETS + " La suppression automatique à cette échéance n'est pas encore activée.";
export const LEGAL_DRAFTS_V20_R_PLAN = LEGAL_DRAFTS_V18_R_PLAN + " La suppression automatique à cette échéance n'est pas encore activée.";
/** R11 P-1 (pro.workspace_v2, CR-01 C2): the member's access to their organisation data — GET /api/pro/workspace?export=1 gives the copy (own rows only) */
export const LEGAL_DRAFTS_PRO_V15_ORG_ACCESS = "Vous voyez à tout moment, dans votre espace, vos fonctions, vos unités, leurs dates de validité et vos vues. Vous pouvez en télécharger vous-même une copie, historique compris, depuis « Mon espace de travail » ; pour toute autre demande sur ces informations, adressez-vous à l'administrateur de votre structure, responsable de leur gestion, ou à {{contact}} : elle est traitée dans le délai d'un mois prévu par le RGPD. Le motif d'une absence n'est jamais enregistré dans l'organisation.";
/** R11 X3-2 (pro.collective_actions) */
export const LEGAL_DRAFTS_PRO_V15_COLLECTIVE = "Actions collectives (lorsque cette fonction est ouverte) : vous enregistrez la présence uniquement sous forme de nombres (présents inscrits, absents, venus sans inscription) ; aucune liste de participants n'est tenue dans la plateforme. Une séance en ligne n'est publiée qu'après validation éditoriale d'AccesDirectAide. Seuls un administrateur de votre structure et les membres désignés responsables d'une séance peuvent la modifier.";
/** R12 final (03/12/2026): § 8 rights, v19 para 6 pro_v9 said a professional has no self-service — false since GET /api/pro/workspace?export=1 (pro-workspace.js
 *  workspaceOwnExport: the member's own OrgUnitMember, ProUserFunction and ProWorkspacePreference rows in their structure, history included) and its button in
 *  « Mon espace de travail » (src/pages/pro/Workspace.jsx); the module is gated (pro.workspace_v2), hence « lorsque cette fonction est ouverte » */
export const LEGAL_DRAFTS_V20_PRO_RIGHTS = "Pour un compte professionnel, vous pouvez vous-même télécharger, depuis « Mon espace de travail » dans ADA Pro (lorsque cette fonction est ouverte), une copie de vos données d'organisation dans votre structure, historique compris : vos appartenances à des unités et leurs dates de validité, vos fonctions, vos préférences et vos vues enregistrées. Pour les autres droits (accéder au reste de vos données ou en obtenir une copie, les faire corriger ou effacer, ou en demander la limitation), écrivez à {{contact}}. Dans ADA Pro, vous pouvez vous-même modifier votre nom affiché, votre fonction et vos préférences de notification.";
/** R12 final: § 4 Mon Parcours (v19 retention item 16, parcours_v10) — the step parcoursClosedStepsDeleted (PARCOURS_CLOSED_STEP_DAYS 730) is not in approvedSteps
 *  (retention-policy.js) and the 30-day notice is shown only when that step will execute (citizen-inbox.js stepWillExecute): neither happens today */
export const LEGAL_DRAFTS_V20_R_PARCOURS = LEGAL_DRAFTS_V10_PARCOURS_RETENTION + " L'effacement automatique à 24 mois, et l'avis qui le précède, ne sont pas encore activés.";
/** indexes = those of notice v19 (purposes: P23 at 22; recipients: pro_v9 at para 2; retention: pilotage_v19 at 51, selections_v19 at 52, parcours_v10 at 16; rights: pro_v9 at para 6); R11: P39 at 39, P41 at 41; retention: events_v14 at 17, waitlist 42, allocation 43, organisation 44, reception 48) */
export const LEGAL_DRAFTS_V20_NOTICE_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    purposes: { items: { replace: { 22: [LEGAL_DRAFTS_V20_P23, 'p23_v20'], 36: [LEGAL_DRAFTS_V20_P36, 'p36_v20'], 41: [LEGAL_DRAFTS_V20_P41, 'p41_v20'] },
      insertAfter: { 36: [[LEGAL_DRAFTS_V20_P36_OPERATOR, 'p36_operator_v20']], 39: [[LEGAL_DRAFTS_V20_P39_STRUCTURES, 'p39_structures_v20']] } } },
    retention: { items: { replace: { 42: [LEGAL_DRAFTS_V20_R_WAITLIST, 'waitlist_v20'], 43: [LEGAL_DRAFTS_V20_R_ALLOCATION, 'allocation_v20'], 44: [LEGAL_DRAFTS_V20_R_ORG, 'organisation_v20'],
      35: [LEGAL_DRAFTS_V20_R_VAULT, 'vault_v20'], 48: [LEGAL_DRAFTS_V20_R_RECEPTION, 'reception_v20'], 51: [LEGAL_DRAFTS_V20_R_PILOTAGE, 'pilotage_v20'], 52: [LEGAL_DRAFTS_V20_R_SELECTIONS, 'selections_v20'],
      11: [LEGAL_DRAFTS_V20_R_SUPPORT, 'support_v20'], 45: [LEGAL_DRAFTS_V20_R_TICKETS, 'tickets_v20'], 47: [LEGAL_DRAFTS_V20_R_PLAN, 'action_plan_v20'],
      16: [LEGAL_DRAFTS_V20_R_PARCOURS, 'parcours_v20'] },
      insertAfter: { 17: [[LEGAL_DRAFTS_V20_R_EVENT_WAITLIST, 'event_waitlist_v20']] } } },
    recipients: { paras: { replace: { 2: [LEGAL_DRAFTS_V20_PRO_RECIPIENTS, 'pro_v20'] } } },
    rights: { paras: { replace: { 6: [LEGAL_DRAFTS_V20_PRO_RIGHTS, 'pro_rights_v20'] } } },
  } },
});
/** @type {DraftDocument[]} the privacy notice (from v19) — D0303 audit corrections: P23 art. 26 essentials, § 4 Pilotage / Sélections, § 5 team counts */
export const LEGAL_DRAFT_DOCUMENTS_V20_NOTICE = [withSections(LEGAL_DRAFTS_V20_NOTICE_CHANGES, LEGAL_DRAFTS_V20_NOTICE)(docOf(LEGAL_DRAFT_DOCUMENTS_V19_NOTICE, 'notice-confidentialite'))];
/** @type {DraftDocument[]} the professional terms (from v14) — § 3 Sélections: the secure path « lorsqu'il est disponible » (indexes: use para 4 = selections_v14, 5 = pilotage_v14; data para 2 = adaptive_v13) */
export const LEGAL_DRAFT_DOCUMENTS_PRO_V15 = [withSections({ 'cgu-professionnel': { sections: {
  use: { paras: { replace: { 4: [LEGAL_DRAFTS_PRO_V15_SELECTIONS, 'selections_v15'] }, insertAfter: { 5: [[LEGAL_DRAFTS_PRO_V15_RECEPTION, 'reception_v15'], [LEGAL_DRAFTS_PRO_V15_COLLECTIVE, 'collective_v15']] } } },
  data: { paras: { insertAfter: { 2: [[LEGAL_DRAFTS_PRO_V15_ORG_ACCESS, 'org_access_v15']] } } } } } },
  LEGAL_DRAFTS_PRO_V15)(docOf(LEGAL_DRAFT_DOCUMENTS_PRO_V14, 'cgu-professionnel'))];
/** indexes = those of conditions-structures v11 (§ 3 roles paras 1 p2_v10, 2 p3_v10, 3 p4_v10, 4 p5_v11) */
export const LEGAL_DRAFTS_STRUCTURES_V12_CHANGES = Object.freeze({
  'conditions-structures': { sections: {
    roles: { paras: { replace: { 1: [LEGAL_DRAFTS_STRUCTURES_V12_ROLE2, 'p2_v12'], 2: [LEGAL_DRAFTS_STRUCTURES_V12_ROLE3, 'p3_v12'], 3: [LEGAL_DRAFTS_STRUCTURES_V12_ROLE4, 'p4_v12'],
      4: [LEGAL_DRAFTS_STRUCTURES_V12_ROLE5, 'p5_v12'] } } },
  } },
});
/** @type {DraftDocument[]} the structure conditions (from v11) — § 3: annexes 2A / 2B / 2C / 2E; art. 28(3) contract for the open functions; 2E acceptance */
export const LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V12 = [withSections(LEGAL_DRAFTS_STRUCTURES_V12_CHANGES, LEGAL_DRAFTS_STRUCTURES_V12)(docOf(LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V11, 'conditions-structures'))];

/*
 * R12 T5 (03/12/2026) — the reconciliation corrections (CONTROL/master/completion/DIRECTIVES_2026-12-01/R12_RETENTION_ART28_RECONCILIATION_2026-12-03.md
 * § d, R12_RECONCILIATION_2026-12-03.md RC-14..RC-19, RC-24..RC-26) as NEW versions built on the signed v20 / v15 / v12, which stay byte for byte (hash-pinned
 * in tests/unit/d0303-legal-texts.test.js). Every passage below is derived from its v20 / v15 / v12 wording by one located replacement (a missing anchor
 * throws), so the change is exactly the sentence named. Summary for the owner's amendment: R12_TEXTES_V21_V16_V13_CHANGEMENTS_FR.md (same folder).
 *   notice v21     N1 retention.p1_v21: the automatic deletions actually running = RETENTION_POLICY.approvedSteps (api/_services/retention-policy.js: unverified
 *                  accounts 7 d, expired AuthToken / EmailChangeRequest, Outlook tokens 30 d after expiry, AiMetric 90 d, PushSubscription failing 30 d,
 *                  UpdateLog 90 d, expired job listings marked) — every other § 4 duration: « pas encore activée » (pinned by r12-retention-reconciliation);
 *                  N2 retention.i3_v21 (deletedTokensCount / deletedEmailChangeCount approved 27/11, daily cron 03:00 UTC); N3 processors.microsoft_v21
 *                  (OUTLOOK_SCOPES api/_services/calendar-outlook.js + app registration Calendars.ReadBasic / User.Read, B6); N6 / A2 processors.i6_v21 (monthly
 *                  verifier job, separate Scaleway project, restore into a disposable database wiped after the check: ops/cloud-backup/README.md,
 *                  scripts/cloud-restore-verify.mjs; R2 EU jurisdiction: scripts/lib/backup-bucket.mjs); A4 processors.i2_v21 (Neon via Vercel Marketplace, B6);
 *                  b-1 recipients.pro_v21 (structure export: member absences, dates only — api/_services/structure-proposals.js exportOrganization);
 *                  retention.pilotage_v21 (PilotageAbsSnapshot erased at the closure: api/_services/org-closure.js RC-09).
 *   cgu-pro v16    N5 data.org_access_v16: ProTimeOff.reason (api/_handlers/pro/timeoff.js serialize: the member and schedule managers only; withheld from the
 *                  structure export).
 *   structures v13 C1 roles.p3_v13 (reception counters: pruned at write time, daily step not approved); C5 + C9 roles.p4_v13 (art. 28(2) prior information
 *                  30 days, e-mail and ADA Pro, objection, end of use; art. 28(3)(g) restitution window 30 days after the closure request, waivable, then
 *                  deletion, journals for their stated duration and legal holds excepted, certificate on request). C9 describes the closure of RC-27
 *                  (r12-fix-t4): this text may be put in force only together with that code.
 * PROPOSED: in force only once the owner signs the short amendment and VITE_LEGAL_DOCS_APPROVED_VERSION names them (a release step, not done here).
 * conditions-structures v13 binds the structure to new obligations: a structure that accepted v12 must accept again (api/_services/structure-terms.js
 * requires the newest version in force from REACCEPTANCE_FROM on; src/config/legalBasis.js STRUCTURE_CONDITIONS_ACCEPTANCE_VERSION = v13).
 */
export const LEGAL_DRAFTS_R12T5_STATUS = 'PROPOSED — corrections du 03/12/2026 issues du rapprochement des textes signés avec le code (R12, conservation, sous-traitants, article 28), en attente de l’avenant signé par le responsable';
export const LEGAL_DRAFTS_V21_NOTICE = 'v21-2026-12-03';
export const LEGAL_DRAFTS_PRO_V16 = 'v16-2026-12-03';
export const LEGAL_DRAFTS_STRUCTURES_V13 = 'v13-2026-12-03';
/** one located replacement: throws when the signed wording is not found (the new version must differ from the signed one only there) */
const amend = (/** @type {string} */ text, /** @type {string} */ from, /** @type {string} */ to) => {
  if (!text.includes(from)) throw new Error(`legal-drafts R12 T5: anchor not found « ${from.slice(0, 60)} »`);
  return text.replace(from, to);
};
const N20_KEYS = Object.fromEntries(draftTextKeys(LEGAL_DRAFT_DOCUMENTS_V20_NOTICE[0]));
const P15_KEYS = Object.fromEntries(draftTextKeys(LEGAL_DRAFT_DOCUMENTS_PRO_V15[0]));
/** N1 — the steps of RETENTION_POLICY.approvedSteps, in plain French (pinned one to one by tests/unit/r12-t5-legal-texts.test.js) */
export const LEGAL_DRAFTS_V21_RUNNING_DELETIONS = Object.freeze({
  unverifiedAccountsDeleted: 'les comptes jamais activés (7 jours après leur création)',
  deletedTokensCount: 'les liens, codes et jetons temporaires expirés',
  deletedEmailChangeCount: 'les demandes de changement d\'adresse expirées',
  deletedOutlookTokensCount: 'les jetons de connexion Outlook expirés (30 jours après leur expiration)',
  deletedAiMetricsCount: 'les compteurs techniques anonymes de l\'assistant (90 jours)',
  pushSubscriptionsFailingDeleted: 'les abonnements aux notifications du navigateur qui ne fonctionnent plus (30 jours)',
  deletedLogsCount: 'les journaux techniques de mise à jour des fiches, sans donnée personnelle (90 jours)',
  jobListingsExpiredMarked: 'le passage à l\'état « expirée » des offres d\'emploi dont la date de fin est passée',
});
const RUNNING = Object.values(LEGAL_DRAFTS_V21_RUNNING_DELETIONS);
export const LEGAL_DRAFTS_V21_R_GENERAL = amend(N20_KEYS['retention.p1'],
  'La suppression automatique à ces échéances n\'est pas encore entièrement activée ; vous pouvez demander l\'effacement à tout moment.',
  `La suppression automatique n'est aujourd'hui activée, une fois par jour, que pour ${RUNNING.slice(0, -1).join(' ; ')}. S'y ajoute ${RUNNING[RUNNING.length - 1]}. `
  + 'Pour toutes les autres durées de cette section, la suppression automatique n\'est pas encore activée. Vous pouvez demander l\'effacement à tout moment.');
export const LEGAL_DRAFTS_V21_R_LINKS = amend(N20_KEYS['retention.i3'], 'leur suppression automatique après expiration n\'est pas encore activée : ils sont supprimés avec le compte.',
  'ils sont supprimés automatiquement, une fois par jour, après leur expiration, et dans tous les cas avec le compte.');
export const LEGAL_DRAFTS_V21_R_PILOTAGE = amend(LEGAL_DRAFTS_V20_R_PILOTAGE, 'sont figés (sans aucun identifiant de personne) et conservés pendant trois ans.',
  'sont figés (sans aucun identifiant de personne) et conservés pendant trois ans ; ils sont effacés à la clôture de l’espace de la structure, au terme de sa convention.');
export const LEGAL_DRAFTS_V21_MICROSOFT = amend(N20_KEYS['processors.microsoft_v18'], '(autorisation Calendars.ReadBasic)',
  '(autorisations déléguées Calendars.ReadBasic et User.Read, ainsi que, pour la connexion du compte, openid, profile, email et offline_access)');
export const LEGAL_DRAFTS_V21_NEON = amend(N20_KEYS['processors.i2'], 'Neon (contrat Databricks, Inc.) :',
  'Neon (contrat Databricks, Inc.), souscrit et facturé par l\'intermédiaire de la place de marché Vercel :');
export const LEGAL_DRAFTS_V21_BACKUPS = amend(N20_KEYS['processors.i6_v7'], 'Cloudflare la stocke dans l\'Union européenne sans pouvoir la lire.',
  'Cloudflare la stocke, chiffrée, dans son service R2, dans la juridiction de l\'Union européenne, sans pouvoir la lire. Une fois par mois, une tâche de contrôle '
  + 'distincte, dans un autre projet Scaleway à Paris, déchiffre la copie la plus récente, la restaure dans une base de données temporaire réservée à ce contrôle, '
  + 'chez Neon, vérifie qu\'elle est complète, puis l\'efface.');
export const LEGAL_DRAFTS_V21_PRO_RECIPIENTS = amend(LEGAL_DRAFTS_V20_PRO_RECIPIENTS, 'et peuvent les exporter (export des données de la structure).',
  'et peuvent les exporter, avec les dates de vos absences (export des données de la structure ; le motif d\'une absence n\'y figure pas).');
/** indexes = those of notice v20 (retention paras 0 = p1, items 5 = i3, 52 = pilotage_v20; processors items 1 = i2, 4 = microsoft_v18, 5 = i6_v7; recipients para 2 = pro_v20) */
export const LEGAL_DRAFTS_V21_NOTICE_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    retention: { paras: { replace: { 0: [LEGAL_DRAFTS_V21_R_GENERAL, 'p1_v21'] } },
      items: { replace: { 5: [LEGAL_DRAFTS_V21_R_LINKS, 'i3_v21'], 52: [LEGAL_DRAFTS_V21_R_PILOTAGE, 'pilotage_v21'] } } },
    processors: { items: { replace: { 1: [LEGAL_DRAFTS_V21_NEON, 'i2_v21'], 4: [LEGAL_DRAFTS_V21_MICROSOFT, 'microsoft_v21'], 5: [LEGAL_DRAFTS_V21_BACKUPS, 'i6_v21'] } } },
    recipients: { paras: { replace: { 2: [LEGAL_DRAFTS_V21_PRO_RECIPIENTS, 'pro_v21'] } } },
  } },
});
/** @type {DraftDocument[]} the privacy notice (from v20) — R12 T5: running deletions, link deletion, Microsoft scopes, backups, Neon, absences in the export, Pilotage closure */
export const LEGAL_DRAFT_DOCUMENTS_V21_NOTICE = [withSections(LEGAL_DRAFTS_V21_NOTICE_CHANGES, LEGAL_DRAFTS_V21_NOTICE)(docOf(LEGAL_DRAFT_DOCUMENTS_V20_NOTICE, 'notice-confidentialite'))];
export const LEGAL_DRAFTS_PRO_V16_ORG_ACCESS = amend(P15_KEYS['data.org_access_v15'], 'Le motif d\'une absence n\'est jamais enregistré dans l\'organisation.',
  'Le motif d\'une absence n\'est jamais enregistré dans l\'organisation interne (unités, appartenances, fonctions). Dans l\'agenda, une absence peut porter un '
  + 'motif facultatif, en texte libre, saisi par vous ou par une personne qui gère le planning : il n\'est visible que de vous, de l\'administrateur de votre '
  + 'structure et des membres qu\'il a désignés pour gérer le planning, et ne figure pas dans l\'export des données de la structure. N\'y indiquez aucune information de santé.');
/** @type {DraftDocument[]} the professional terms (from v15) — R12 T5 N5: the agenda's optional absence reason (index: data para 3 = org_access_v15) */
export const LEGAL_DRAFT_DOCUMENTS_PRO_V16 = [withSections({ 'cgu-professionnel': { sections: {
  data: { paras: { replace: { 3: [LEGAL_DRAFTS_PRO_V16_ORG_ACCESS, 'org_access_v16'] } } } } } },
  LEGAL_DRAFTS_PRO_V16)(docOf(LEGAL_DRAFT_DOCUMENTS_PRO_V15, 'cgu-professionnel'))];
export const LEGAL_DRAFTS_STRUCTURES_V13_ROLE3 = amend(LEGAL_DRAFTS_STRUCTURES_V12_ROLE3, 'sans aucune identité, pendant 400 jours, les lui restitue',
  'sans aucune identité, pendant 400 jours (les jours plus anciens sont retirés à chaque nouvel enregistrement de la structure ; leur suppression automatique '
  + 'quotidienne n\'est pas encore activée), les lui restitue');
export const LEGAL_DRAFTS_STRUCTURES_V13_ROLE4 = amend(amend(LEGAL_DRAFTS_STRUCTURES_V12_ROLE4,
  'et informe préalablement la structure de tout ajout ou remplacement afin qu\'elle puisse s\'y opposer;',
  'et informe les administrateur·rice·s de la structure, par courrier électronique et dans ADA Pro, au moins 30 jours avant tout ajout ou remplacement d\'un '
  + 'sous-traitant ultérieur, afin que la structure puisse s\'y opposer ; si elle s\'y oppose, elle peut cesser d\'utiliser la ou les fonctions concernées;'),
  'au terme du raccordement, supprime ou restitue les données selon le choix de la structure, sauf obligation légale de conservation;',
  'au terme du raccordement, selon le choix de la structure, lui restitue les données puis les supprime, ou les supprime sans restitution (à compter de la '
  + 'demande de clôture, ses administrateur·rice·s peuvent télécharger l\'export des données de la structure pendant 30 jours, délai auquel la structure peut '
  + 'renoncer) ; la suppression porte sur toutes les données qu\'ADA traite pour elle en qualité de sous-traitant, y compris les indicateurs figés du pilotage, '
  + 'à l\'exception des journaux, conservés pendant la durée indiquée dans la notice de confidentialité (section 4), et des données dont la loi impose la '
  + 'conservation ou qui sont placées sous conservation pour un motif légal ; remet à la structure, sur demande, une attestation de suppression;');
/** indexes = those of conditions-structures v12 (§ 3 roles paras 2 = p3_v12, 3 = p4_v12) */
export const LEGAL_DRAFTS_STRUCTURES_V13_CHANGES = Object.freeze({
  'conditions-structures': { sections: {
    roles: { paras: { replace: { 2: [LEGAL_DRAFTS_STRUCTURES_V13_ROLE3, 'p3_v13'], 3: [LEGAL_DRAFTS_STRUCTURES_V13_ROLE4, 'p4_v13'] } } },
  } },
});
/** @type {DraftDocument[]} the structure conditions (from v12) — R12 T5: C1 reception counters caveat; C5 sub-processor changes (art. 28(2)); C9 end of the connection (art. 28(3)(g)) */
export const LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V13 = [withSections(LEGAL_DRAFTS_STRUCTURES_V13_CHANGES, LEGAL_DRAFTS_STRUCTURES_V13)(docOf(LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V12, 'conditions-structures'))];

/*
 * R12.3 (08/12/2026) — owner decisions D-2026-12-08-01 (L-03, testimonials not reviewed in 60 days), D-2026-12-08-02 (L-04, Mon Parcours 24 months) and
 * D-2026-12-08-04 (L-14, the notice states the deletions actually running, derived from the policy: no literal count), CONTROL/master/completion/
 * OWNER_DECISIONS_2026-12-01.md. notice v22 = v21 + located changes only (amend(): a missing anchor throws):
 *   retention.p1_v22          the running list = LEGAL_DRAFTS_V22_RUNNING_DELETIONS, pinned one to one to RETENTION_POLICY.approvedSteps by
 *                             tests/unit/r123-legal-v22.test.js (steps: api/_services/gdpr-purge-expansion-steps.js testimonialsPendingExpired [TESTIMONIAL_PENDING_DAYS 60,
 *                             Testimonial.submittedAt, status pending: text + displayName erased, reports deleted, ConsentLog withdrawal], testimonialSkeletonsDeleted
 *                             [TESTIMONIAL_SKELETON_DAYS 365, text-less rejected / withdrawn / taken_down rows], testimonialReportsDeleted [UGC_REPORT_DAYS 90,
 *                             createdAt]; api/_handlers/cron/gdpr-purge.js parcoursClosedStepsDeleted [PARCOURS_CLOSED_STEP_DAYS 730, closing date = last STATUS
 *                             event else updatedAt, states DECISION_POSITIVE / DECISION_NEGATIVE / CLOSED; ParcoursEvent + ParcoursReminder cascade]); every step
 *                             spares a legal hold, a processing restriction and an open rights request.
 *   retention.parcours_v22    « pas encore activés » removed: the 30-day notice (api/_services/citizen-inbox.js PARCOURS_CLOSED_STEP_EXPIRING) appears exactly
 *                             when the step executes (stepWillExecute); a step can be deleted at any time by the person (api/_services/mon-espace.js removeItem,
 *                             any state).
 *   retention.action_plan_v22 the action plan lives on the Mon Parcours step (citizen/parcours.js « followup », same ParcoursItem row): erased with it.
 *   retention.content_v22     ONLY while LEGAL_DRAFTS_V22_STORY_STEPS is empty: the stories caveat (their steps not running); otherwise content_v14 unchanged.
 * Not claimed: any lawyer's, DPO's or external review (none took place). In force only once VITE_LEGAL_DOCS_APPROVED_VERSION names
 * notice-confidentialite@v22-2026-12-08, released together with the GDPR_PURGE_APPROVED_STEPS change (the text never runs ahead of the job).
 */
export const LEGAL_DRAFTS_V22_NOTICE = 'v22-2026-12-08';
export const LEGAL_DRAFTS_V22_STATUS = 'PROPOSED — suppressions activées sur décision du responsable du 08/12/2026 (L-03, L-04, L-14), en vigueur à leur activation';
const N21_KEYS = Object.fromEntries(draftTextKeys(LEGAL_DRAFT_DOCUMENTS_V21_NOTICE[0]));
/**
 * The X01 community-story steps (same G14 decisions as the testimonials, q17 / q19 / q20). Their activation awaits the owner's explicit yes (the L-03 approval
 * names testimonials): to leave them out, empty this array — the running list, the policy pin test and the stories caveat (content_v22) follow.
 * @type {ReadonlyArray<[string, string]>}
 */
export const LEGAL_DRAFTS_V22_STORY_STEPS = Object.freeze([
  ['storiesPendingExpired', 'les histoires qui n\'ont pas été relues 60 jours après leur envoi (titre et texte effacés, retrait de votre accord enregistré)'],
  ['storySkeletonsDeleted', 'la ligne sans texte d\'une histoire retirée, refusée ou dépubliée (12 mois après)'],
  ['storyReportsDeleted', 'les signalements d\'histoires (90 jours après leur envoi)'],
]);
const { jobListingsExpiredMarked: V22_JOBS_MARKED, ...V21_DELETIONS } = LEGAL_DRAFTS_V21_RUNNING_DELETIONS;
/** the steps of RETENTION_POLICY.approvedSteps in plain French (the marking of expired job offers last: it is not a deletion) */
export const LEGAL_DRAFTS_V22_RUNNING_DELETIONS = Object.freeze({
  ...V21_DELETIONS,
  testimonialsPendingExpired: 'les témoignages qui n\'ont pas été relus 60 jours après leur envoi (texte et nom affiché effacés, retrait de votre accord enregistré)',
  testimonialSkeletonsDeleted: 'la ligne sans texte d\'un témoignage retiré, refusé ou dépublié (12 mois après)',
  testimonialReportsDeleted: 'les signalements de témoignages (90 jours après leur envoi)',
  ...Object.fromEntries(LEGAL_DRAFTS_V22_STORY_STEPS),
  parcoursClosedStepsDeleted: 'les étapes de Mon Parcours terminées ou abandonnées, avec leur historique et leur plan d\'action (24 mois après leur clôture ; un avis vous prévient dans Mon Espace 30 jours avant)',
  jobListingsExpiredMarked: V22_JOBS_MARKED,
});
const V22_RUNNING = Object.values(LEGAL_DRAFTS_V22_RUNNING_DELETIONS);
const V21_RUNNING_SENTENCE = `La suppression automatique n'est aujourd'hui activée, une fois par jour, que pour ${RUNNING.slice(0, -1).join(' ; ')}. S'y ajoute ${RUNNING[RUNNING.length - 1]}. `;
export const LEGAL_DRAFTS_V22_R_GENERAL = amend(N21_KEYS['retention.p1_v21'], V21_RUNNING_SENTENCE,
  `La suppression automatique n'est aujourd'hui activée, une fois par jour, que pour ${V22_RUNNING.slice(0, -1).join(' ; ')}. S'y ajoute ${V22_RUNNING[V22_RUNNING.length - 1]}. `);
export const LEGAL_DRAFTS_V22_R_PARCOURS = amend(N21_KEYS['retention.parcours_v20'], ' L\'effacement automatique à 24 mois, et l\'avis qui le précède, ne sont pas encore activés.', '');
export const LEGAL_DRAFTS_V22_R_PLAN = amend(N21_KEYS['retention.action_plan_v20'], ' La suppression automatique à cette échéance n\'est pas encore activée.',
  ' Le plan est rattaché à une étape de Mon Parcours et il est effacé avec elle.');
export const LEGAL_DRAFTS_V22_R_CONTENT_NO_STORIES = N21_KEYS['retention.content_v14'] + ' Pour les histoires, la suppression automatique à ces échéances n\'est pas encore activée.';
/** indexes = those of notice v21 (retention: para 0 = p1_v21; items 16 = parcours_v20, 19 = content_v14, 48 = action_plan_v20) */
export const LEGAL_DRAFTS_V22_NOTICE_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    retention: { paras: { replace: { 0: [LEGAL_DRAFTS_V22_R_GENERAL, 'p1_v22'] } },
      items: { replace: { 16: [LEGAL_DRAFTS_V22_R_PARCOURS, 'parcours_v22'], 48: [LEGAL_DRAFTS_V22_R_PLAN, 'action_plan_v22'],
        ...(LEGAL_DRAFTS_V22_STORY_STEPS.length ? {} : { 19: [LEGAL_DRAFTS_V22_R_CONTENT_NO_STORIES, 'content_v22'] }) } } },
  } },
});
/** @type {DraftDocument[]} the privacy notice (from v21) — R12.3: the testimonial, story and Mon Parcours deletions running */
export const LEGAL_DRAFT_DOCUMENTS_V22_NOTICE = [withSections(LEGAL_DRAFTS_V22_NOTICE_CHANGES, LEGAL_DRAFTS_V22_NOTICE)(docOf(LEGAL_DRAFT_DOCUMENTS_V21_NOTICE, 'notice-confidentialite'))];

/*
 * R13 (10/12/2026) — notice v23 = v22 + the located passages of CONTROL/master/completion/R13_SIGNATURE_2026-12-09/NOTICE_V23_DELTA_FR.md (v1.1-2026-12-10),
 * PROJET NON VALIDÉ: in force only once VITE_LEGAL_DOCS_APPROVED_VERSION names notice-confidentialite@v23-2026-12-10 (the opening script switches it after
 * the owner's signature, in the release that opens at least one of the functions). Every new passage keeps « lorsque cette fonction est ouverte ».
 *   A1 purposes.p17_v23 (C08 consented reminders, no SMS)   A2 processors.i4_v23 (Mailjet)   A3 retention.parcours_reminders_v23
 *   B1 purposes.p45_v23 (favourites)   B2 retention.favorites(_pending)_v23   C1 purposes.p46_v23 (history)   C2 retention.history_consult(_pending)_v23
 *   C3 retention.not_open_v23   E1 purposes.p19_v23 (« utiliser mon plan »)   E2 transfers.cloudflare_v23 (US transfer presumed; the DPA v6.4 sentence is
 *   kept: condition V1 « free plan covered » not re-verified here)   F1 purposes.p47_v23 (A18)   F2 retention.audience(_pending)_v23   I1 purposes.p36_recovery_v23.
 * NOT included (their own release / decision): D (local share, closed switch, R13 decision 8), G1 (pro.case_management, rendered at its opening), H1 (minors,
 * awaiting the POLITIQUE_MINEURS decision), I2 (optional merge). B2 / C2 / F2 say « pas encore activé » while their purge step is not in
 * RETENTION_POLICY.approvedSteps (LEGAL_DRAFTS_V23_PENDING_STEPS, pinned by tests/unit/r13-legal-v23.test.js). Translations: AI-drafted, French canonical.
 */
export const LEGAL_DRAFTS_V23_NOTICE = 'v23-2026-12-10';
export const LEGAL_DRAFTS_V23_STATUS = 'PROPOSED — projet de notice v23 non validé (R13, 10/12/2026) ; chaque passage en vigueur avec la fonction qu\'il décrit';
const N22_KEYS = Object.fromEntries(draftTextKeys(LEGAL_DRAFT_DOCUMENTS_V22_NOTICE[0]));
/** the purge steps whose text still says « pas encore activé » (none of them is in RETENTION_POLICY.approvedSteps today) */
export const LEGAL_DRAFTS_V23_PENDING_STEPS = Object.freeze(['favoritesInactiveDeleted', 'historyEntriesExpiredDeleted', 'audienceCountersDeleted']);
const pendingV23 = (/** @type {string} */ step) => LEGAL_DRAFTS_V23_PENDING_STEPS.includes(step);
export const LEGAL_DRAFTS_V23_P17 = amend(N22_KEYS['purposes.p17_v10'], 'Les rappels d\'échéance se font seulement dans les notifications de Mon Espace, jamais par e-mail ni par SMS pour le moment.',
  'Les rappels d\'échéance apparaissent dans les notifications de Mon Espace. Si vous l\'acceptez, un rappel vous est aussi envoyé 7 jours puis 1 jour avant '
  + 'l\'échéance, par e-mail, par notification du navigateur ou sur Telegram, selon les canaux que vous avez choisis. Ce rappel indique seulement qu\'une étape '
  + 'de votre parcours arrive à échéance et à quelle date : il ne nomme ni la démarche, ni la structure. Base : votre consentement (art. 6, 1, a), retirable à '
  + 'tout moment, canal par canal, depuis « Mon compte ». Aucun rappel n\'est envoyé par SMS.');
export const LEGAL_DRAFTS_V23_P19 = amend(N22_KEYS['purposes.p19_v18'], 'sans identifiant de compte ni adresse IP de l\'utilisateur dans la requête applicative. ',
  'sans identifiant de compte ni adresse IP de l\'utilisateur dans la requête applicative. Si vous êtes connecté et cochez « utiliser mon plan » dans une '
  + 'conversation, votre navigateur joint à chaque question les seuls codes de vos étapes ouvertes de Mon Parcours et leur état, sans échéance, sans structure, '
  + 'sans note et sans identifiant ; notre serveur ne consulte pas votre Mon Parcours pour l\'assistant, vérifie ces codes et ne les conserve pas. La case '
  + 'n\'est pas cochée par défaut et ce choix vaut pour la seule conversation en cours (base : votre consentement, art. 6, 1, a). ');
export const LEGAL_DRAFTS_V23_P45 = 'P45 — Favoris (lorsque cette fonction est ouverte) : vous pouvez garder une liste de fiches publiées (aides, démarches, structures). '
  + 'Sont enregistrés le type et l\'identifiant de chaque fiche et la date d\'ajout. Personne d\'autre que vous ne voit cette liste. Base : exécution des '
  + 'conditions d\'utilisation (art. 6, 1, b).';
export const LEGAL_DRAFTS_V23_P46 = 'P46 — Historique de consultation (lorsque cette fonction est ouverte) : il est désactivé tant que vous ne l\'activez pas. Si vous '
  + 'l\'activez, nous gardons vos dernières recherches et les fiches, simulations et plans que vous avez consultés (200 au plus), pour que vous les retrouviez. '
  + 'Une recherche qui contient une donnée d\'identification ou un terme sensible n\'est pas gardée. Personne d\'autre que vous ne voit cet historique et il ne '
  + 'sert à aucune statistique. Vous pouvez effacer une entrée ou tout l\'historique ; le désactiver efface tout. Base : votre consentement (art. 6, 1, a).';
export const LEGAL_DRAFTS_V23_P47 = 'P47 — Mesure d\'audience (lorsqu\'elle est activée) : pour savoir quelles rubriques du site sont consultées, nous comptons, par '
  + 'jour, les pages vues par modèle d\'adresse et par langue : par exemple « une fiche d\'aide », jamais laquelle. Aucun cookie ni aucun identifiant n\'est '
  + 'placé ou lu sur votre appareil pour cela ; votre adresse IP, votre navigateur, l\'heure et votre compte ne sont pas enregistrés ; rien n\'est compté dans '
  + 'votre espace personnel ni dans les espaces professionnels. Seuls des totaux sont consultés par l\'équipe, et une valeur inférieure à 5 est masquée. Vous '
  + 'pouvez vous y opposer depuis la page « Cookies » : votre choix est gardé sur votre appareil. Base : intérêt légitime (art. 6, 1, f).';
export const LEGAL_DRAFTS_V23_P36_RECOVERY = 'Récupération d\'un compte (lorsqu\'une personne a perdu l\'accès à son adresse électronique) : l\'identité est vérifiée '
  + 'en personne, selon une méthode prise dans une liste fermée ; aucune copie de pièce d\'identité n\'est conservée. Un avis est envoyé aussitôt à l\'adresse '
  + 'actuelle du compte, avec un lien « Ce n\'est pas moi » qui arrête la demande. La demande ne peut être acceptée qu\'après un délai de 72 heures. Si elle '
  + 'l\'est, l\'adresse du compte est remplacée, l\'ancien mot de passe ne fonctionne plus, et la personne choisit un nouveau mot de passe depuis la nouvelle '
  + 'adresse ; aucun contenu du compte n\'est montré pendant la procédure. Base : intérêt légitime à rendre l\'accès au titulaire et à empêcher une usurpation '
  + '(art. 6, 1, f).';
export const LEGAL_DRAFTS_V23_MAILJET = amend(N22_KEYS['processors.i4_v14'], 'avis du compte,', 'avis du compte, rappels d\'échéance de Mon Parcours que vous avez '
  + 'acceptés, avis avant l\'effacement de vos favoris,');
export const LEGAL_DRAFTS_V23_CLOUDFLARE = `${N22_KEYS['transfers.cloudflare_g14c'].trimEnd()} Cloudflare n'indique pas dans quel pays les réponses sont calculées ; `
  + 'un transfert vers les États-Unis doit être présumé.';
export const LEGAL_DRAFTS_V23_R_REMINDERS = 'Rappels d\'échéance de Mon Parcours : la trace de chaque rappel (étape, seuil J-7 ou J-1, canal, résultat de l\'envoi) est '
  + 'effacée avec l\'étape. Votre accord à un canal suit la règle des décisions de consentement.';
const V23_FAVORITES = /** @type {const} */ ({
  running: ['Favoris : 200 au plus ; vous pouvez les retirer à tout moment. Si vous ne vous connectez pas pendant 12 mois, ils sont effacés, après un e-mail de '
    + 'prévenance envoyé au moins 30 jours avant : il suffit de vous connecter pour les garder. Ils sont effacés avec votre compte.', 'favorites_v23'],
  pending: ['Favoris : 200 au plus ; vous pouvez les retirer à tout moment. L\'effacement automatique après 12 mois sans connexion, précédé d\'un e-mail de '
    + 'prévenance, n\'est pas encore activé. Ils sont effacés avec votre compte.', 'favorites_pending_v23'],
});
const V23_HISTORY_BASE = 'Historique de consultation : les 200 entrées les plus récentes au plus ; chaque entrée est effacée 12 mois après sa date ; une recherche '
  + 'qui contient une donnée d\'identification ou un terme sensible n\'est jamais gardée ; tout est effacé lorsque vous désactivez l\'historique ou que votre '
  + 'compte est effacé';
const V23_HISTORY = /** @type {const} */ ({
  running: [`${V23_HISTORY_BASE}.`, 'history_consult_v23'],
  pending: [`${V23_HISTORY_BASE} ; l'effacement automatique à 12 mois n'est pas encore activé.`, 'history_consult_pending_v23'],
});
const V23_AUDIENCE_BASE = 'Mesure d\'audience : les comptes quotidiens, qui ne contiennent que des totaux, sont effacés après 13 mois (396 jours)';
const V23_AUDIENCE = /** @type {const} */ ({
  running: [`${V23_AUDIENCE_BASE}.`, 'audience_v23'],
  pending: [`${V23_AUDIENCE_BASE} ; l'effacement automatique n'est pas encore activé.`, 'audience_pending_v23'],
});
/** both wordings of each pending-or-running line (the translation files carry both, so the approval only switches LEGAL_DRAFTS_V23_PENDING_STEPS) */
export const LEGAL_DRAFTS_V23_RETENTION_VARIANTS = Object.freeze({ favorites: V23_FAVORITES, history: V23_HISTORY, audience: V23_AUDIENCE });
export const LEGAL_DRAFTS_V23_R_FAVORITES = V23_FAVORITES[pendingV23('favoritesInactiveDeleted') ? 'pending' : 'running'];
export const LEGAL_DRAFTS_V23_R_HISTORY = V23_HISTORY[pendingV23('historyEntriesExpiredDeleted') ? 'pending' : 'running'];
export const LEGAL_DRAFTS_V23_R_AUDIENCE = V23_AUDIENCE[pendingV23('audienceCountersDeleted') ? 'pending' : 'running'];
export const LEGAL_DRAFTS_V23_R_NOT_OPEN = 'Fonctions pas encore ouvertes (notamment message facultatif et rappel la veille par e-mail) : leurs durées seront annoncées '
  + 'dans cette notice avant leur ouverture.';
/** indexes = those of notice v22 (purposes items 17 = p17_v10, 19 = p19_v18, 37 = p36_operator_v20, 46 = p44_v19; retention items 16 = parcours_v22,
 * 41 = not_open_v17; processors item 3 = i4_v14; transfers para 2 = cloudflare_g14c) */
export const LEGAL_DRAFTS_V23_NOTICE_CHANGES = Object.freeze({
  'notice-confidentialite': { sections: {
    purposes: { items: { replace: { 17: [LEGAL_DRAFTS_V23_P17, 'p17_v23'], 19: [LEGAL_DRAFTS_V23_P19, 'p19_v23'] },
      insertAfter: { 17: [[LEGAL_DRAFTS_V23_P45, 'p45_v23']], 37: [[LEGAL_DRAFTS_V23_P36_RECOVERY, 'p36_recovery_v23']],
        46: [[LEGAL_DRAFTS_V23_P46, 'p46_v23'], [LEGAL_DRAFTS_V23_P47, 'p47_v23']] } } },
    retention: { items: { replace: { 41: [LEGAL_DRAFTS_V23_R_NOT_OPEN, 'not_open_v23'] },
      insertAfter: { 16: [[LEGAL_DRAFTS_V23_R_REMINDERS, 'parcours_reminders_v23'], [...LEGAL_DRAFTS_V23_R_FAVORITES], [...LEGAL_DRAFTS_V23_R_HISTORY], [...LEGAL_DRAFTS_V23_R_AUDIENCE]] } } },
    processors: { items: { replace: { 3: [LEGAL_DRAFTS_V23_MAILJET, 'i4_v23'] } } },
    transfers: { paras: { replace: { 2: [LEGAL_DRAFTS_V23_CLOUDFLARE, 'cloudflare_v23'] } } },
  } },
});
/** @type {DraftDocument[]} the privacy notice (from v22) — R13: C08 / C10 / C11 / D17 / A18 / C25 passages, closed functions keep « lorsque … ouverte » */
export const LEGAL_DRAFT_DOCUMENTS_V23_NOTICE = [withSections(LEGAL_DRAFTS_V23_NOTICE_CHANGES, LEGAL_DRAFTS_V23_NOTICE)(docOf(LEGAL_DRAFT_DOCUMENTS_V22_NOTICE, 'notice-confidentialite'))];

/*
 * CR-01 file 06 — the other texts, APPROVED 01/12/2026 (D-2026-12-01-10) for technical integration, each with its own activation conditions. They are NOT rendered
 * by this commit: each one goes live only when its conditions are evidenced (CR01_INTEGRATION_REGISTER.csv). Template variables are filled from verified product
 * data at rendering; none may appear unresolved in public (CR-01 06 header). Translations: legaldraft.json « cr01.<key> » (French canonical, AI-drafted).
 */
const CR01_TEXT = (/** @type {string} */ id, /** @type {string} */ version, /** @type {Record<string, string>} */ texts, /** @type {string[]} */ conditions) =>
  Object.freeze({ id, version, status: LEGAL_DRAFTS_CR01_STATUS, texts: Object.freeze(texts), conditions: Object.freeze(conditions) });
export const LEGAL_DRAFTS_CR01_OTHER_TEXTS = Object.freeze([
  CR01_TEXT("mentions-legales-cr01", "v1-2026-12-01", { ml_publisher: "AccesDirectAide est édité par {{publisher}}, personne physique. Adresse et téléphone de l'éditeur et directeur de la publication : {{publisherAddressAndPhone}}. Contact : {{contact}}. Le service est indépendant des administrations et ne décide d'aucun droit social.", ml_hosting: "Hébergement du site : {{webHost}}. Le service distinct qui héberge les données relevant du périmètre HDS, lorsqu'il est utilisé, est fourni par Scalingo SAS, 13 rue Jacques Peirotes, 67000 Strasbourg, France, {{hdsHostPhone}}, certificat HDS n° 38436 dans les limites de son périmètre et de sa validité. La liste des prestataires et les traitements figurent dans la notice de confidentialité. Cette certification est celle de l'hébergeur et non une certification générale d'AccesDirectAide.", ml_ip: "Les contenus propres d'AccesDirectAide restent protégés par les droits qui leur sont applicables. Les contenus et composants de tiers sont identifiés avec leurs sources, licences et restrictions. La consultation publique ou la visibilité d'un dépôt de code n'emporte pas autorisation générale de réutilisation. Aucun logo d'une administration ou d'un partenaire n'est utilisé pour suggérer un agrément inexistant." },
    ["B4 / H2: LCEN art. 1-1 I — the publisher's address and telephone ({{publisherAddressAndPhone}}) are the OWNER's choice: a legally valid address or a domiciliation; no private domicile is published automatically (VITE_LEGAL_PUBLISHER_MODE=A_I needs VITE_LEGAL_A_I_ADDRESS_PUBLICATION_APPROVED); A-II only if the non-professional qualification and the host identification are proven", "R-09: Scalingo SAS registered office verified (https://scalingo.com/legal-notice, read 01/12/2026: 13 rue Jacques Peirotes 67000 Strasbourg); Scalingo publishes NO telephone — {{hdsHostPhone}} must be obtained from Scalingo before the HDS line is rendered", "{{webHost}}: Vercel name and address verified (HOST), telephone not published by Vercel — VITE_LEGAL_HOST_PHONE from Vercel's answer", "HDS certificate n° 38436 (issued 12/09/2025 by LNE, valid until 11/09/2028 per https://scalingo.com/gtc-appendix-health-data-hosting, read 01/12/2026) — re-check at publication"]),
  CR01_TEXT("partage-dossier", "v2-2026-12-01", { share_intro: "Vous choisissez de donner accès à {{structure}} à {{dossier}} pour {{purpose}}, jusqu'au {{until}}. Seuls les professionnels habilités de cette structure peuvent accéder aux éléments choisis. Vous pouvez retirer cet accès à tout moment depuis Mes dossiers partagés. Le retrait empêche les nouveaux accès; il ne rend pas illégal le traitement antérieur et n'efface pas automatiquement les copies que la structure doit conserver sur sa propre base légale. Vous pouvez continuer à utiliser les fonctions ordinaires sans partager ce dossier.", share_box: "J'accepte de partager les éléments indiqués avec cette structure, pour cette finalité et cette durée.", share_health_box: "J'accepte explicitement que les données de santé que j'ai choisies soient communiquées à cette structure pour cette finalité. Je peux retirer cet accord sans renoncer à l'accès ordinaire au service." },
    ["H1: the product must offer what the text names before v2 replaces v1 (partage-dossier@v1-2026-11-24): a concrete purpose and an end date per share, the shared sections, and a SEPARATE health box shown only when health data are shared (CR01 register CR01-H1-01)", "the HDS service announces HDS_SHARE_CONSENT_VERSION=partage-dossier@v2-2026-12-01 (Scalingo env, owner action); active v1 consents are never silently replaced: a material change asks a new consent"]),
  CR01_TEXT("coffre-sante", "v2-2026-12-01", { health_intro: "Si vous le souhaitez, vous pouvez conserver des documents contenant des informations de santé dans votre coffre. Ils sont chiffrés sur votre appareil avec votre clé et hébergés dans le service français autorisé de Scalingo, certifié HDS pour le périmètre concerné. Sans votre clé ou votre moyen de secours, ces documents ne peuvent pas être récupérés. Aucun partage n'est autorisé par cette seule option. Vous pouvez utiliser le coffre pour des documents ordinaires sans accepter cette option. Vous pouvez retirer votre consentement à tout moment. Avant de confirmer le retrait, vous pouvez télécharger vos documents si vous souhaitez les garder. Le retrait met fin à leur traitement fondé sur cet accord; l'effacement et la purge des sauvegardes suivent les délais annoncés, sous réserve d'une obligation légale précise.", health_box: "J'accepte explicitement la conservation de mes documents de santé dans Mon Coffre, dans les conditions ci-dessus." },
    ["the HDS service announces HDS_HEALTH_CONSENT_VERSION=coffre-sante@v2-2026-12-01 (Scalingo env, owner action) — the browser shows this text only for that exact version", "withdrawal: export offered before the decision and the health documents deleted (implemented in src/pages/CompteCoffre.jsx, CR-01 06 § 2)", "Scalingo backup rotation duration confirmed in writing (notice § 4 « Mon Coffre »)"]),
  CR01_TEXT("accuse-reception", "v1-2026-12-01", { ack_receipt: "Je confirme avoir reçu le document {{title}}, version {{version}} du {{date}}. Cette confirmation n'exprime pas un accord avec son contenu.", ack_agreement: "Après avoir pu lire et télécharger le document {{title}}, version {{version}}, j'exprime mon accord avec {{object}}. Je peux demander une explication ou utiliser l'autre procédure proposée par la structure.", ack_refusal: "Je ne souhaite pas donner mon accord en l'état. Je peux expliquer ma demande de correction ou demander un autre mode de validation.", ack_info: "Ce dispositif conserve une trace de votre action et de la version concernée. Il ne constitue pas une signature électronique avancée ou qualifiée. Lorsque la réglementation exige une formalité particulière, la structure propose le moyen adapté." },
    ["pro.case_management open for the structure (HDS, signed annex 2C, AIPD ADA-CW-1) — B5d: a receipt follows the document, a legally useful agreement only a justified restricted archive", "never labelled advanced or qualified signature; paper alternative offered"]),
  CR01_TEXT("reclamations-recours", "v1-2026-12-01", { complaints_1: "Vous pouvez demander une explication, signaler une erreur, contester le traitement de votre demande ou adresser une réclamation. Choisissez le sujet : compte ou incident technique, information inexacte, rendez-vous, traitement par une structure, confidentialité et données personnelles, accessibilité, contenu publié. Nous vous donnons une référence et indiquons les suites possibles. Pour une réclamation concernant une personne ou une structure, seules les personnes autorisées nécessaires au traitement y ont accès. Nous ne transmettons pas automatiquement votre réclamation à la personne mise en cause. Vous pouvez demander un canal confidentiel. Ne déposez pas de certificat médical, de pièce d'identité ou de dossier social dans le formulaire ordinaire. Le service n'est pas un service d'urgence et n'assure pas une assistance humaine permanente. En cas de danger immédiat en France : 112; urgence médicale : 15; police ou gendarmerie : 17; urgence accessible notamment par écrit : 114; enfant en danger : 119. Pour les autres pays, consultez les contacts officiels propres au territoire.", complaints_2: "Pour exercer vos droits relatifs aux données, écrivez à {{contact}}. Nous répondons dans un délai d'un mois; en cas de complexité ou de nombreuses demandes, ce délai peut être prolongé de deux mois, avec information motivée dans le premier mois. Vous pouvez saisir la CNIL. Lorsqu'une structure est responsable de son traitement, vous pouvez aussi vous adresser à elle. Les voies de contestation propres à la modération sont indiquées dans la notification de décision.", complaints_3: "AccesDirectAide ne décide pas de l'attribution d'une aide. Si une administration ou un organisme refuse votre demande, consultez la décision, les voies de recours et le délai qui y figurent. Une réclamation auprès d'AccesDirectAide ne suspend ni ne prolonge le délai de recours auprès de l'organisme ou du juge. Vous pouvez rechercher un accompagnement juridique ou social. En cas de litige avec AccesDirectAide, nous recherchons une solution amiable, sans vous priver de votre droit de saisir l'autorité ou la juridiction compétente. Si une médiation de la consommation s'applique à un service commercial, ses coordonnées sont indiquées dans les conditions de ce service." },
    ["the emergency numbers (112, 15, 17, 114, 119) and the legal deadlines re-verified on official sources at publication", "support.tickets open (C3 AIPD signed, a real human responsible and absence procedure — OD-7): no SLA promise"]),
  CR01_TEXT("sources-corrections", "v1-2026-12-01", { sources: "Les informations sociales sont accompagnées d'une source, d'une date de vérification, d'un territoire et, lorsque c'est nécessaire, d'une indication d'incertitude. Une modification automatique détectée n'est pas automatiquement une règle juridique validée. Lorsqu'une source est contradictoire, inaccessible ou ancienne, nous signalons la difficulté et recherchons la confirmation de l'organisme compétent. Une correction importante indique ce qui a changé et à partir de quand. Vous pouvez nous signaler une erreur; la publication ou la modification est tracée sans révéler votre identité. Un chiffre de fréquentation, une orientation ou un rendez-vous ne constitue pas à lui seul un résultat d'aide obtenue. Nous ne vendons pas de dossiers personnels, ne conditionnons pas l'information sur les droits à un paiement et ne prenons pas de décision sur l'éligibilité à la place des organismes. Les fonctions d'accompagnement et de partage respectent les habilitations, le secret applicable, les choix des personnes et la protection des données." },
    ["G3: the public contradiction register shows only verified cases, or « aucune contradiction vérifiée à cette date » with the real verification date"]),
  CR01_TEXT("charte-confidentialite-pro", "v1-2026-12-01", { charter: "Tout utilisateur habilité s'engage à utiliser son propre compte, à protéger son authentification, à limiter les accès à la finalité autorisée, à respecter les instructions du responsable du traitement et le secret professionnel auquel il est tenu, à vérifier identité, autorité, destinataire et nécessité avant partage, à ne pas enregistrer d'informations de tiers non nécessaires, à ne pas exporter vers un service non autorisé, à informer sans délai du moindre incident et à cesser tout accès lorsqu'il n'est plus habilité. Le secret partagé ne découle ni d'un titre de poste ni d'une appartenance générale à un réseau; les conditions légales propres aux professionnels et à la situation priment. Les rapports restent distincts des notes internes; les personnes peuvent demander l'exercice de leurs droits et une correction. Chaque engagement est enregistré avec sa version et la date réelle d'acceptation. Le contrôle de l'accès est assuré par le système, pas seulement par la charte." },
    ["each acceptance recorded with this version and its real date (D-2026-12-01-04 native acknowledgement workflow); access control enforced by the system, not by the charter alone"]),
  CR01_TEXT("cgu-citoyen-mineurs-commerce", "proposal-2026-12-01", { cgu_minors: "Les informations publiques sont accessibles à tous. Les fonctions de compte et les actes accessibles aux mineurs dépendent de leur âge, de leur capacité juridique et, lorsque nécessaire, de l'autorisation vérifiée du représentant. Un proche n'obtient pas automatiquement accès à un compte; le service protège les droits propres et la confidentialité de la personne mineure. Les informations permettant de signaler un danger restent accessibles sans compte.", cgu_commerce: "L'accès aux informations sur les droits, à la recherche de services et aux démarches sociales de base reste gratuit, sans condition d'achat. Toute offre distincte payante indique avant engagement le vendeur réel, le prix TTC, la nature de l'offre, les délais, les conditions d'annulation et de rétractation applicables, ainsi que les recours. Aucun paiement ne garantit l'obtention d'une aide." },
    ["NOT for cgu-citoyen v14 now (CR-01 06 § 7): minors wording only together with the authorised minors path (B12); commerce wording only once the operator has the status, contracts, CGV, VAT and PSP (N07 / E09 / X06–X08)"]),
]);
/** a CR-01 file-06 text by id @param {string} id */
export const cr01Text = (id) => LEGAL_DRAFTS_CR01_OTHER_TEXTS.find((t) => t.id === id) || null;
/** the CR-01 consent versions (approved texts; the HDS service must announce them before the browser shows them) */
export const SHARE_CONSENT_VERSION_CR01 = 'partage-dossier@v2-2026-12-01';
export const HEALTH_CONSENT_VERSION_CR01 = 'coffre-sante@v2-2026-12-01';

/**
 * The versions, oldest first. Since v8 a version need not cover every document: LEGAL_DRAFTS_VERSION is the version shared by the citizen terms and the
 * A-I / A-II variant (v7); the structure conditions are at LEGAL_DRAFTS_V8, the privacy notice at LEGAL_DRAFTS_V9, the professional terms at LEGAL_DRAFTS_V9_PRO
 * (draft; v8 stays approvable); G14: the citizen terms and the notice at LEGAL_DRAFTS_V10 (Mon Parcours opening), the notice also at LEGAL_DRAFTS_V11 (K8); G14 expansion: the citizen terms and the notice at LEGAL_DRAFTS_V12 (X04 / X01 / X02 opening), the notice also at LEGAL_DRAFTS_V13 (ADA Pro opening, with appointments, video and Outlook), the structure conditions at LEGAL_DRAFTS_STRUCTURES_V9 and the professional terms at LEGAL_DRAFTS_PRO_V10 (same opening). LEGAL_DRAFT_DOCUMENTS = the newest draft
 * of each document (LAB preview, tests); latestDraftVersionOf(id) = its version.
 */
export const LEGAL_DRAFTS_VERSION = LEGAL_DRAFTS_V7;
export const LEGAL_DRAFT_DOCUMENTS = LEGAL_DRAFT_DOCUMENTS_V7.map((d) => LEGAL_DRAFT_DOCUMENTS_V23_NOTICE.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V22_NOTICE.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V21_NOTICE.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_PRO_V16.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V13.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V20_NOTICE.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_PRO_V15.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V12.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V19_NOTICE.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_PRO_V14.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V11.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V18_NOTICE.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_PRO_V13.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V10.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V17_NOTICE.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_TG_NOTICE.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_R4_NOTICE.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_R4_CGU.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_R3_NOTICE.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_R3_CGU.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_PRO_V12.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_PRO_V11.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_PRO_V10.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V9.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V13.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V12.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V11.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V10.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V9_PRO.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V9.find((x) => x.id === d.id) || LEGAL_DRAFT_DOCUMENTS_V8.find((x) => x.id === d.id) || d);
export const LEGAL_NOTICE_VARIANT_DOCUMENT = LEGAL_NOTICE_VARIANT_DOCUMENT_V7;
export const LEGAL_DRAFT_VERSIONS = Object.freeze([LEGAL_DRAFTS_V6, LEGAL_DRAFTS_V7, LEGAL_DRAFTS_V8, LEGAL_DRAFTS_V9, LEGAL_DRAFTS_V9_PRO, LEGAL_DRAFTS_V10, LEGAL_DRAFTS_V11, LEGAL_DRAFTS_V12, LEGAL_DRAFTS_V13, LEGAL_DRAFTS_STRUCTURES_V9, LEGAL_DRAFTS_PRO_V10,
  LEGAL_DRAFTS_R3_CGU, LEGAL_DRAFTS_R3_NOTICE, LEGAL_DRAFTS_PRO_V11,   // G14-R3 (approved by the owner 24/11/2026)
  LEGAL_DRAFTS_R4_NOTICE,   // G14-R4 (proposed 24/11/2026): notice v15; cgu-citoyen v14-2026-11-24 shares the version string of the R3 notice (one entry, see SETS)
  LEGAL_DRAFTS_PRO_V12,   // R5 (proposed 25/11/2026): cgu-professionnel v12 — encryption keys of shared dossiers, job offers
  LEGAL_DRAFTS_TG_NOTICE,   // TG (approved 25/11/2026): notice v16 — optional Telegram reminders, each passage « lorsque cette fonction est ouverte »
  LEGAL_DRAFTS_V17_NOTICE,   // B21 (approved 01/12/2026): notice v17 — v16 without the stale « durée proposée, à approuver »
  LEGAL_DRAFTS_V18_NOTICE, LEGAL_DRAFTS_PRO_V13, LEGAL_DRAFTS_STRUCTURES_V10,
  LEGAL_DRAFTS_V19_NOTICE, LEGAL_DRAFTS_PRO_V14, LEGAL_DRAFTS_STRUCTURES_V11,   // D-2026-12-02-01 (approved with reservations 03/12/2026)
  LEGAL_DRAFTS_V20_NOTICE, LEGAL_DRAFTS_PRO_V15, LEGAL_DRAFTS_STRUCTURES_V12,
  LEGAL_DRAFTS_V21_NOTICE, LEGAL_DRAFTS_PRO_V16, LEGAL_DRAFTS_STRUCTURES_V13,
  LEGAL_DRAFTS_V22_NOTICE,
  LEGAL_DRAFTS_V23_NOTICE]);   // R13 (proposed 10/12/2026, not validated): notice v23 — C08 / C10 / C11 / D17 / A18 / C25 passages
  // R12.3 (08/12/2026, D-2026-12-08-01/02/04): notice v22 — the approved testimonial, story and Mon Parcours deletions running;   // R12 T5 (proposed 03/12/2026, amendment pending): reconciliation corrections   // D0303 (proposed 03/12/2026, signature pending): the audit corrections lifting the reservations   // D-2026-12-02-01 (proposed 02/12/2026): Pilotage + Sélections   // CR-01 (approved 01/12/2026, in force at activation): notice v18, cgu-professionnel v13, conditions-structures v10
/** @type {Readonly<Record<string, ReadonlyArray<{ id: string, version: string, path?: string | null }>>>} */
const SETS = Object.freeze({ [LEGAL_DRAFTS_V6]: [...LEGAL_DRAFT_DOCUMENTS_V6, LEGAL_NOTICE_VARIANT_DOCUMENT_V6], [LEGAL_DRAFTS_V7]: [...LEGAL_DRAFT_DOCUMENTS_V7, LEGAL_NOTICE_VARIANT_DOCUMENT_V7],
  [LEGAL_DRAFTS_V8]: [...LEGAL_DRAFT_DOCUMENTS_V8], [LEGAL_DRAFTS_V9]: [...LEGAL_DRAFT_DOCUMENTS_V9], [LEGAL_DRAFTS_V9_PRO]: [...LEGAL_DRAFT_DOCUMENTS_V9_PRO],
  [LEGAL_DRAFTS_V10]: [...LEGAL_DRAFT_DOCUMENTS_V10], [LEGAL_DRAFTS_V11]: [...LEGAL_DRAFT_DOCUMENTS_V11],
  [LEGAL_DRAFTS_V12]: [...LEGAL_DRAFT_DOCUMENTS_V12], [LEGAL_DRAFTS_V13]: [...LEGAL_DRAFT_DOCUMENTS_V13],
  [LEGAL_DRAFTS_STRUCTURES_V9]: [...LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V9], [LEGAL_DRAFTS_PRO_V10]: [...LEGAL_DRAFT_DOCUMENTS_PRO_V10],
  [LEGAL_DRAFTS_R3_CGU]: [...LEGAL_DRAFT_DOCUMENTS_R3_CGU], [LEGAL_DRAFTS_R3_NOTICE]: [...LEGAL_DRAFT_DOCUMENTS_R3_NOTICE, ...LEGAL_DRAFT_DOCUMENTS_R4_CGU], /* G14-R4: cgu-citoyen v14 shares this version string */ [LEGAL_DRAFTS_PRO_V11]: [...LEGAL_DRAFT_DOCUMENTS_PRO_V11],
  [LEGAL_DRAFTS_R4_NOTICE]: [...LEGAL_DRAFT_DOCUMENTS_R4_NOTICE], [LEGAL_DRAFTS_PRO_V12]: [...LEGAL_DRAFT_DOCUMENTS_PRO_V12],
  [LEGAL_DRAFTS_TG_NOTICE]: [...LEGAL_DRAFT_DOCUMENTS_TG_NOTICE], [LEGAL_DRAFTS_V17_NOTICE]: [...LEGAL_DRAFT_DOCUMENTS_V17_NOTICE],
  [LEGAL_DRAFTS_V18_NOTICE]: [...LEGAL_DRAFT_DOCUMENTS_V18_NOTICE], [LEGAL_DRAFTS_PRO_V13]: [...LEGAL_DRAFT_DOCUMENTS_PRO_V13], [LEGAL_DRAFTS_STRUCTURES_V10]: [...LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V10],
  [LEGAL_DRAFTS_V19_NOTICE]: [...LEGAL_DRAFT_DOCUMENTS_V19_NOTICE], [LEGAL_DRAFTS_PRO_V14]: [...LEGAL_DRAFT_DOCUMENTS_PRO_V14], [LEGAL_DRAFTS_STRUCTURES_V11]: [...LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V11],
  [LEGAL_DRAFTS_V20_NOTICE]: [...LEGAL_DRAFT_DOCUMENTS_V20_NOTICE], [LEGAL_DRAFTS_PRO_V15]: [...LEGAL_DRAFT_DOCUMENTS_PRO_V15], [LEGAL_DRAFTS_STRUCTURES_V12]: [...LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V12],
  [LEGAL_DRAFTS_V21_NOTICE]: [...LEGAL_DRAFT_DOCUMENTS_V21_NOTICE], [LEGAL_DRAFTS_PRO_V16]: [...LEGAL_DRAFT_DOCUMENTS_PRO_V16], [LEGAL_DRAFTS_STRUCTURES_V13]: [...LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V13],
  [LEGAL_DRAFTS_V22_NOTICE]: [...LEGAL_DRAFT_DOCUMENTS_V22_NOTICE], [LEGAL_DRAFTS_V23_NOTICE]: [...LEGAL_DRAFT_DOCUMENTS_V23_NOTICE] });

/** the newest draft of a document (whatever is approved), or null @param {string} id */
const latestDraftOf = (id) => {
  for (const v of [...LEGAL_DRAFT_VERSIONS].reverse()) { const doc = SETS[v].find((d) => d.id === id); if (doc) return doc; }
  return null;
};
/** the newest draft version of a document (the version a LAB / Preview acceptance records), or null @param {string} id */
export const latestDraftVersionOf = (id) => latestDraftOf(id)?.version ?? null;
/** does an approval token (« id@version » or a bare version) name a document version that exists? @param {string} token */
// nosemgrep: node_timing_attack -- public draft version token, not a secret
export const knownApprovalToken = (token) => LEGAL_DRAFT_VERSIONS.some((v) => token === v || SETS[v].some((d) => token === `${d.id}@${v}`));

/**
 * the translation key suffixes of a document and their French text: [« title » | « intro » | « <section>.<title|iN|pN or its versioned key> », French]
 * @param {DraftDocument} doc @returns {Array<[string, string]>}
 */
export function draftTextKeys(doc) {
  /** @type {Array<[string, string]>} */ const out = [['title', doc.title], [doc.introKey || 'intro', doc.intro]];
  for (const s of doc.sections) {
    out.push([`${s.id}.${s.titleKey || 'title'}`, s.title]);
    (s.items || []).forEach((x, i) => out.push([`${s.id}.${s.itemKeys?.[i] || `i${i + 1}`}`, x]));
    (s.paras || []).forEach((x, i) => out.push([`${s.id}.${s.paraKeys?.[i] || `p${i + 1}`}`, x]));
  }
  return out;
}

export const ALL_LEGAL_DRAFT_IDS = Object.freeze([...LEGAL_DRAFT_DOCUMENTS.map((d) => d.id), LEGAL_NOTICE_VARIANT_DOCUMENT.id]);

/** @param {unknown} v */
const clean = (v) => String(v ?? '').trim();

/**
 * Visibility of one draft for a given build.
 * @param {{ id: string, version: string }} doc
 * @param {{ approved?: string, preview?: string, production?: boolean }} ctx
 * @returns {'IN_FORCE' | 'PREVIEW' | 'HIDDEN'}
 */
export function draftVisibility(doc, ctx) {
  const tokens = clean(ctx.approved).split(',').map((s) => s.trim()).filter(Boolean);
  if (tokens.includes(`${doc.id}@${doc.version}`) || tokens.includes(doc.version)) return 'IN_FORCE';
  if (!ctx.production && clean(ctx.preview) === '1') return 'PREVIEW';
  return 'HIDDEN';
}

/** this build: VERCEL_ENV=production is injected by vite.config.js (__ADA_PRODUCTION_BUILD__); outside Vite, process.env */
export function currentDraftContext() {
  const nodeEnv = globalThis.process?.env || {};
  let approved; let preview;
  try {
    approved = import.meta.env.VITE_LEGAL_DOCS_APPROVED_VERSION;
    preview = import.meta.env.VITE_LEGAL_DRAFT_PREVIEW;
  } catch { /* not under Vite */ }
  // eslint-disable-next-line no-undef
  const injected = typeof __ADA_PRODUCTION_BUILD__ !== 'undefined' ? __ADA_PRODUCTION_BUILD__ : undefined;
  return {
    approved: approved || nodeEnv.VITE_LEGAL_DOCS_APPROVED_VERSION,
    preview: preview || nodeEnv.VITE_LEGAL_DRAFT_PREVIEW,
    production: injected !== undefined ? Boolean(injected) : nodeEnv.VERCEL_ENV === 'production',
  };
}

/**
 * The version of one document this build uses: the NEWEST approved version (IN_FORCE), else the newest draft (whose visibility is then PREVIEW or HIDDEN).
 * @param {string} id @param {{ approved?: string, preview?: string, production?: boolean }} [ctx]
 * @returns {DraftDocument | null} (the A-I / A-II variant has no sections: it is used for its id, version and visibility only)
 */
export function draftFor(id, ctx = {}) {
  for (const v of [...LEGAL_DRAFT_VERSIONS].reverse()) {
    const doc = SETS[v].find((d) => d.id === id);
    if (doc && draftVisibility(doc, ctx) === 'IN_FORCE') return /** @type {DraftDocument} */ (doc);
  }
  return /** @type {DraftDocument | null} */ (latestDraftOf(id));
}

/** the newest approved version of a document, or null @param {string} id @param {string | undefined} approved */
export function approvedVersionOf(id, approved) {
  const doc = draftFor(id, { approved, production: true });
  return doc && draftVisibility(doc, { approved, production: true }) === 'IN_FORCE' ? doc.version : null;
}

/** is the approved version of `id` at least `version` (order of LEGAL_DRAFT_VERSIONS)? @param {string} id @param {string} version @param {string | undefined} approved */
export function approvedAtLeast(id, version, approved) {
  const v = approvedVersionOf(id, approved);
  return v !== null && LEGAL_DRAFT_VERSIONS.indexOf(v) >= LEGAL_DRAFT_VERSIONS.indexOf(version) && LEGAL_DRAFT_VERSIONS.includes(version);
}

/** @param {string} path @param {{ approved?: string, preview?: string, production?: boolean }} [ctx] the build context (default: the newest draft) */
export function draftByPath(path, ctx) {
  const latest = LEGAL_DRAFT_DOCUMENTS.find((d) => d.path === path);
  return latest ? (ctx ? draftFor(latest.id, ctx) : latest) : null;
}
