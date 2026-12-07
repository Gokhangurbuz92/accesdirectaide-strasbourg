# ADA Pro / Structure / Institution — needs and gap study (R122-C) — 07/12/2026

Branch `r122-C`, based on `20c5f759` (the live build). This study asks whether the professional, structure and territory/institution surfaces meet the
daily needs of the institutions in Strasbourg / Eurométropole that would use them. It then classifies each gap and lists what this branch implements.
It is an engineering reading of the code. It is not a user study, not an RGAA audit and not a legal opinion. **Covered** means the screen and its handler
exist in code. It does not mean the capability is open in Production. Each capability's switch (`api/_utils/capabilities.js`) and the newest checkpoint
decide that.

## 0. Method and limits

- **Code reading.** Routes in `src/pages/index.jsx` (the `/pro` block and `/institution`), the screens in `src/pages/pro/*`, `src/pages/institution/*` and
  `src/components/pro/*`, the handlers and services named in each row, and the capability register in `api/_utils/capabilities.js`.
  Reference: `docs/product/ADA_PRO_WORKFLOWS_AND_PERMISSIONS.md`.
- **Official mission descriptions.** I read these pages and use them only to name the type of work each institution does. No eligibility rule and no
  legal effect is taken from them. Where a legal article is named, it is named by the source cited. I did not read it on Légifrance during this study,
  so it is marked « à vérifier sur Légifrance » before any public use (D11 / `ada-french-social-law`).
  - CCAS / CIAS: a local public social-action service with a general remit in social and médico-social action. Examples of its compulsory missions are
    administrative domiciliation, the instruction of legal social-aid requests and the analysis of social needs. A CCAS is compulsory in communes of more
    than 1 500 inhabitants; communes that join together form a CIAS. Sources:
    [monparcourshandicap.gouv.fr — CCAS/CIAS](https://www.monparcourshandicap.gouv.fr/information-et-orientation/centre-communal-ou-intercommunal-daction-sociale-ccascias),
    [pour-les-personnes-agees.gouv.fr — le CCAS / la mairie](https://www.pour-les-personnes-agees.gouv.fr/preserver-son-autonomie-s-informer-et-anticiper/a-qui-s-adresser/le-centre-communal-daction-sociale-ccas-la-mairie),
    [strasbourg.eu — CCAS](https://www.strasbourg.eu/fr/centre-communal-action-sociale), and the Service-Public news item of January 2026 on the CCAS
    directory ([A18757](https://www.service-public.gouv.fr/particuliers/actualites/a18757)).
  - France services: a network of local one-stop desks for everyday procedures. Advisers give first-level information and help with digital steps:
    creating an e-mail address, printing or scanning documents, creating online-service logins. The State sets common quality standards. Sources:
    [Banque des Territoires — programme France services](https://www.banquedesterritoires.fr/france-services/programme),
    [Ministère de l’Intérieur — note](https://interieur.gouv.fr/sites/minint/files/medias/documents/2024-05/Sujet%20INTERNE%20DPCSR%202024%20-%20NOTE%20ADMINISTRATIVE.pdf),
    [economie.gouv.fr — France services](https://www.economie.gouv.fr/particuliers/gerer-mon-argent/beneficier-daides-et-de-reductions-dimpots/france-services-les-services-publics-pres-de-chez-vous).
  - SIAO / 115: since the ALUR law, one departmental platform records requests for emergency, stabilisation and insertion accommodation, and runs the 115.
    Its missions are those of art. L345-2-4 CASF « à vérifier sur Légifrance ». Source:
    [BO Santé 2016/1](https://sante.gouv.fr/fichiers/bo/2016/16-01/ste_20160001_0000_0091.pdf).
  - For the other types (PMI, ASE, RSA insertion, CHRS, ESMS / MDPH, CDAD, bailleurs sociaux, médiation numérique), the study names only the kind of work
    that the code has to support. It states no legal rule about them.
- **Persona walkthrough.** I took the routes and screens as a synthetic accueil agent of a CCAS, a France services adviser and an EMS observatory
  analyst. No real person, no external LLM, no paid API.
- **Simulation tools.** The owner mentioned the MiroFish repository. I did not install or run it. A multi-agent simulation would not replace interviews
  with real agents of these institutions. It would generate plausible but unverifiable « needs » (CLAUDE.md §5: simulations are not features or evidence).
  To be useful it would need: a model provider (a paid or external API, which falls under the AI policy, `api/lib/ai-policy.js`); synthetic personas
  only, with no personal data; and its output treated as hypotheses to check with real institutions. Recommendation: do not adopt it. A 30-minute
  structured interview per institution type, using §2 as the guide, gives better evidence.

## 1. Daily tasks × ADA coverage (all institution types)

Legend: **COVERED** (the screen and handler exist), **PARTIAL** (part of the task, or only behind a closed capability), **MISSING**.
The capability column gives the switch. « AIPD line to sign » means the capability is outside the AIPD and closed in Production / Preview until opened.

| # | Task | Status | Where in code | Capability |
|---|---|---|---|---|
| T1 | Walk-in reception and drop-in sessions: count visits, purpose, site; link a visit to a follow-up only with the person's own code | COVERED | `src/pages/pro/Reception.jsx`, `api/_services/reception.js` (`summarise`, `receptionOverview`), `src/pages/CompteCodePassage.jsx` | `pro.reception` (AIPD line to sign) |
| T2 | Appointment booking: for the person, online, services, opening hours, absences, accept / refuse, reassignment | COVERED | `src/pages/pro/RdvNew.jsx`, `Services.jsx`, `Availability.jsx`, `RdvAbsences.jsx`, `Appointments.jsx`, `src/pages/PublicBooking.jsx`, `src/components/rdv/*` | `pro.agenda`, `rdv.allocation_v2` |
| T3 | Orientation / referral to another service | PARTIAL | directory `src/pages/pro/Directory.jsx` + `api/_services/pro-resources.js` (`listDirectory`); social referrals `SocialReferrals.jsx`; referrals `Referrals.jsx` + `api/_services/referrals.js`; selections `Selections.jsx` | `pro.resource_centre`; `pro.referrals_social`, `pro.referrals` (HDS), `pro.orientation_selections` — the last three are listed « pas encore ouvert » in the guide (`Guide.jsx` `buildClosed`) |
| T4 | Follow-up of a person (case, notes, tasks, documents) | PARTIAL (built, closed) | `src/pages/pro/Cases.jsx`, `Tasks.jsx`, `CaseReview.jsx`, `CaseDocumentsList.jsx`, `api/_services/casework*.js`, `casework-narrative.js` (HDS) | `pro.case_management` (`requiresHds`) — closed |
| T5 | Partnership between organisations | PARTIAL | directory (organisational contacts only), referrals (closed), partner adapter `api/_services/partner-adapter.js` | `partner.referral_adapter` — closed |
| T6 | Statistics / activity reports | COVERED | `src/pages/pro/Pilotage.jsx`, `ImpactReports.jsx`, `api/_services/org-stats.js` (`reportCsv`, small-cell rule K_MIN 5), `api/_services/outcome-metrics.js`; reception breakdown (R122-C) | `pro.outcome_measurement` (AIPD line to sign); ABS export `pro.outcome_measurement_export` |
| T7 | Team calendar | COVERED (one gap) | `src/pages/pro/Appointments.jsx` (service / status / period filters, .ics export, allocation queue `AllocationQueuePanel`), `RdvAbsences.jsx`, `src/components/pro/org/AbsencesView.jsx`. Gap: no filter by assigned professional | `pro.agenda` |
| T8 | Access rights management | COVERED | `src/pages/pro/Team.jsx` (named invitations, « Gère le planning », deactivation with hand-over), `Organisation.jsx` + `src/components/pro/org/*` (units, functions), `MfaSettings.jsx`, `src/components/pro/ProConnectSignIn.jsx` (not in Production) | `pro.structure_admin`, `pro.account` |
| T9 | Confidentiality / professional secrecy | COVERED | `api/_utils/share-access.js` (`caseAccessSql`, `restrictedDossierSql`), `src/pages/pro/AuditLog.jsx`, the HDS boundary `api/_services/casework-narrative.js`, `src/components/pro/LegalBasisDeclaration.jsx`, `StructureTermsBanner.jsx` | several |
| T10 | Multilingual work | PARTIAL | interface in fr/en/tr/ar/de/uk (`src/i18n`, RTL for Arabic) — COVERED; interpreter as a bookable resource (`api/_services/rdv-booking-config.js` `RESOURCE_KINDS` `INTERPRETER`); draft translation for professionals only in `ai.pro_intelligence` (closed, LAB only) | `ai.pro_intelligence` — closed |
| T11 | Export / print | COVERED | agenda `.ics` (`Appointments.jsx`), audit CSV (`AuditLog.jsx`), structure data export (`Structure.jsx`), pilotage CSV, selection print (`Selections.jsx`), institution CSV (`src/pages/institution/Espace.jsx`); R122-C: directory and observatory print, printing repaired (see §4) | per screen |
| T12 | Assisting a person on their own account (digital help) | COVERED | `src/pages/pro/Accompagnement.jsx` (one-time code, the person types it on her own account) | `citizen.assisted_mode` |
| T13 | Collective sessions / workshops | COVERED | `src/pages/pro/CollectiveActions.jsx`, `api/_services/collective-actions.js` | `pro.collective_actions` (AIPD line to sign) |
| T14 | Onboarding / help | COVERED | `src/pages/pro/Guide.jsx` (also public at `/pro/guide-public`), `src/components/OnboardingTour.jsx`; R122-C: « Vos tâches du quotidien » section | — |
| T15 | Territorial / institutional view (aggregates only) | COVERED | `src/pages/institution/Espace.jsx`, `api/_handlers/institution.js`, `api/_services/institutions.js`; multi-structure view `src/pages/pro/RegionalDashboard.jsx` | `institution.portal` (AIPD line to sign) |

## 2. Institution types × specific needs

Generic tasks T1–T15 apply to every type. This table lists only the specific needs.

| Type | Specific need | Status | Where / why | Class |
|---|---|---|---|---|
| CCAS / CIAS | Administrative domiciliation (register, mail, certificates) | MISSING | not in code; a regulated register of personal data | OUT_OF_SCOPE (new scope; would need its own AIPD) |
| CCAS / CIAS | Instruction of legal social-aid files | MISSING | ADA never decides or computes entitlements (CLAUDE.md §1) | OUT_OF_SCOPE |
| CCAS / CIAS | Analysis of social needs (activity and orientation figures) | PARTIAL | `Pilotage.jsx`, `org-stats.js`, reception breakdown (R122-C), institution observatory | READY parts done; ABS export behind its own switch |
| CCAS / CIAS | Accueil counts by purpose for the activity report | COVERED (R122-C) | `Reception.jsx` breakdown by purpose / place / site over 7 / 30 / 90 days | READY — implemented |
| CeA — PMI | Health follow-up of children and parents | MISSING | health data → HDS; minors' accounts closed (`citizen.minor_accounts`, `openable: false`) | OUT_OF_SCOPE |
| CeA — ASE | Child-protection casework | MISSING | special category, minors | OUT_OF_SCOPE |
| CeA — RSA insertion | Orientation and engagement contract of RSA recipients | MISSING | handled in the department's / France Travail's own tools; ADA only explains the rights (`/aides`, D11) | OUT_OF_SCOPE |
| Eurométropole / Ville | Territorial statistics without any person or organisation | COVERED | `institution/Espace.jsx` (by need, by commune, small cells « < 5 », method, CSV); R122-C: retry, empty rows, print | `institution.portal` |
| France Travail | Job offers and applications | PARTIAL | `src/pages/pro/JobListings.jsx` (structure listings, no applicant data); the « fiche emploi » is parked (owner decision) | OUT_OF_SCOPE for applications |
| Caf / CPAM / CARSAT points d'accueil | Appointments, drop-in counts, help with online procedures | COVERED | T1, T2, T12 | — |
| Caf / CPAM / CARSAT | Direct link to the partner's file | MISSING | no partner API, none approved | OUT_OF_SCOPE |
| SIAO 67 / 115 | Transmission of an accommodation request to SI-SIAO | PARTIAL (built, closed) | `src/components/pro/SiaoHandoverCard.jsx`; export `pro.siao_interop` (HDS) | NEEDS_CAPABILITY_CLOSED |
| SIAO 67 / 115 | Real-time places | MISSING | FINESS guarantees no place (CLAUDE.md §4) | OUT_OF_SCOPE |
| Associations d'insertion (e.g. AMSED) | Workshops, reception, job listings, orientation | PARTIAL | T1, T13, `JobListings.jsx`, directory; referrals closed | NEEDS_CAPABILITY_CLOSED (referrals) |
| Centres socio-culturels (e.g. Fossé des Treize) | Programme of collective actions, public events, accueil counts | COVERED | `CollectiveActions.jsx`, `community.events`, T1 | — |
| CHRS | Follow-up of residents, orientation from the SIAO | PARTIAL (built, closed) | an ESMS (L312-1 CASF « à vérifier sur Légifrance »): `pro.case_management` stays HDS-closed; the social referral path is limited to NOT_ESSMS organisations (`pro.referrals_social`) | NEEDS_CAPABILITY_CLOSED |
| ESMS handicap / MDPH relais | Disability files, MDPH documents | MISSING | health / special category → HDS; public information only (catalogue) | NEEDS_CAPABILITY_CLOSED (dossier sharing `citizen.shared_dossier`) |
| PIMMS / France services | First-level information, digital help, appointments, counts | COVERED | T1 (purposes `ADMIN_HELP`, `DIGITAL_HELP`, `DOCUMENT_HELP`), T2, T12 | — |
| PIMMS / France services | Aidants Connect (acting on a person's behalf in online services) | MISSING | external authorisation scheme; not in approved scope | OUT_OF_SCOPE |
| Permanences juridiques / CDAD | Confidential appointments, counts without identity | COVERED | T1, T2, T9 (no free text in counts; reception never asks a name) | — |
| Bailleurs sociaux | Tenant arrears prevention, social-housing applications | MISSING | the public rights pages cover the person's side (`expulsion-impayes`, `aides-logement`); the landlord's processes are not ADA | OUT_OF_SCOPE |
| Médiation numérique | Digital-help workshops and individual help, counts | COVERED | T13, T1 (`DIGITAL_HELP`), T12 | — |
| All types | Printing a list of partner contacts to give to the person | COVERED (R122-C) | `Directory.jsx` print; the print stylesheet fixed (§4) | READY — implemented |
| All types | Team calendar filtered by assigned professional | MISSING | `Appointments.jsx` filters service / status / period only | READY — not done (see §5) |
| All types | Directory filtered by theme or audience | MISSING (UI) | the API accepts `domain` (`listDirectory`), but the stored `categories_aidees` are free text (e.g. « Accès aux droits ») and the accepted pattern is `^[a-z0-9_-]+$`, so they never match | READY after a data decision (see §5) |

## 3. Coverage summary

Rows counted: 15 daily tasks (§1) and 25 specific needs (§2), 40 in total.

| | COVERED | PARTIAL | MISSING |
|---|---|---|---|
| Daily tasks (§1) | 11 | 4 | 0 |
| Specific needs (§2) | 8 | 5 | 12 |
| **Total** | **19** | **9** | **12** |

Before R122-C, the accueil breakdown for activity reports and the printable partner list were partial; both are COVERED now. Every PARTIAL row depends
on a closed capability (HDS, AIPD line to sign), a partner agreement or an owner deferral. Of the MISSING rows, ten are new scope or deliberate
exclusions (no entitlement decisions, minors, health data, external schemes). The other two are READY items left for §5.

Gap classes over the gaps in §1 and §2 and those found in the persona walkthrough:
- **READY** (ordinary engineering, approved scope): 8. Six are implemented here (§4): accueil breakdown, agenda filtered empty state, directory
  reset / hint / print, institution retry / empty rows / print, guide « daily tasks », and the print repair. Two remain (§5): agenda by professional
  and directory by theme.
- **NEEDS_CAPABILITY_CLOSED**: referrals and selections (T3 / T5), case management (T4), SIAO export, CHRS / ESMS follow-up, dossier sharing, AI draft
  translation (T10). All are already built behind their closed switches. None is opened here.
- **OUT_OF_SCOPE** (listed only, nothing built): domiciliation register, instruction of social-aid files, PMI / ASE casework, RSA insertion contracts,
  partner file links (Caf / CPAM / CARSAT), real-time accommodation places, Aidants Connect, landlord processes, job applications, queue tickets / call
  numbers at the desk.

## 4. Implemented in R122-C (READY)

No capability opened, no migration, no new API. Every new string is in the six languages (`scripts/i18n-check.mjs`: 0 missing).

1. **Accueil activity by purpose, place and site** (`src/pages/pro/Reception.jsx`). A period selector (7 / 30 / 90 days, the values the server already
   accepts in `receptionOverview`), three breakdown tables (largest first, zero rows left out, a deactivated site named as such), and an empty state when
   nothing was counted. These are the structure's own anonymous aggregates, read from the existing response (`periodCounts.byPurpose / byChannel /
   byUnit`). Nothing new leaves the structure: the CSV keeps its small-cell rule (`org-stats.js`).
2. **Agenda filters** (`src/pages/pro/Appointments.jsx`). Before, an empty result caused by a service or status filter said « configure your
   availability ». It now says that no appointment matches the filters and offers « Réinitialiser les filtres ». A reset button is always present in the
   filter card. The fallback « Beneficiaire » now has its accent.
3. **Directory** (`src/pages/pro/Directory.jsx`). New « Effacer la recherche » button. An empty result gives a hint (shorter word, postcode alone,
   neighbouring commune). New « Imprimer cette page de résultats » button for handing the organisations' public contacts to the person: the search form,
   the collaboration links, the pagination and the sidebar do not print, and the title now prints.
4. **Institution space** (`src/pages/institution/Espace.jsx`). A failed read used to show « Chargement… » for ever; it now offers « Réessayer ». An empty
   table writes « Aucune valeur publiée pour cette période ». New « Imprimer ou enregistrer en PDF » button for a report or a meeting.
5. **Guide: « Vos tâches du quotidien : quel écran utiliser »** (`src/pages/pro/Guide.jsx`). Six tasks (accueil, partner service, team calendar,
   access rights, activity report, audit), each linked to its screen. It never links a module the beta keeps closed. The intro says a closed module shows
   « pas encore ouvert ».
6. **Printing repaired** (`src/index.css`, `src/pages/pro/ProLayout.jsx`). The action-plan print rule (`body * { visibility: hidden }`) applied to
   every page, so any other printed page came out blank: pro selections, attestations, case documents, the new directory and observatory prints. It is
   now scoped with `body:has(#action-plan)`. The pro sidebar is `print:hidden`.

Tests: `tests/unit/r122c-pro-needs-ux.test.jsx` (7 tests: breakdown and period request, empty period, filtered agenda and reset, directory
reset / print / hint, institution retry and empty rows, guide section without closed links, scoped print rule).

## 5. What remains, and why

| Item | Class | Why not done here |
|---|---|---|
| Agenda filter by assigned professional | READY | The list items do not clearly carry the assignee for every allocation mode (`allocation.v2` reads members separately). This needs a check of the appointments list API and probably a server-side filter, so it is not a UI-only change. |
| Directory filter by theme / audience | READY after a data decision | The server filter (`domain`, slug pattern) does not match the free-text values stored in `categories_aidees`. Either map the stored labels to the 20 need domains (`data/reference/social-domains.v1.json`) in the importer, or accept labels in the filter. A data-model choice for the owner / data steward. |
| Referrals, selections, case management, SIAO export, dossier sharing, AI translation | NEEDS_CAPABILITY_CLOSED | Built; opening needs the AIPD lines, HDS hosting and the owner's action (CLAUDE.md §6). Not touched. |
| Reception, collective actions, resource centre / directory, pilotage, institution portal | Opening decision | Built and improved here. Each is « AIPD line to sign » in `capabilities.js`; this branch does not change any switch. |
| Domiciliation, Aidants Connect, landlord / France Travail / Caf links, queue tickets | OUT_OF_SCOPE | New scope ideas. Listed for the owner only. |

**À confirmer (documentation discrepancy).** `docs/product/ADA_PRO_WORKFLOWS_AND_PERMISSIONS.md` §1 marks orientation, resources, reception and
measurement as « open » in Production. `api/_utils/capabilities.js` lists `pro.referrals_social`, `pro.reception`, `pro.resource_centre` and
`pro.outcome_measurement` as outside the AIPD (« AIPD line to sign »), and the guide lists « Orientations sociales » as « pas encore ouvert ». The live
state is whatever the Production environment's switches say. That document should be reconciled with the newest checkpoint. This branch does not edit
it, because I could not verify the Production state without Production access.
