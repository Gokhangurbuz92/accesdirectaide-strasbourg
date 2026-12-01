# ADR R11-E — Citizen journey: « Par où commencer ? », Mon plan d'action, access conditions, appointment preparation, safety

Date: 01/12/2026. Owner programme of 01/12/2026: directive 03 PART II §3.1–3.8, §4, §5; mechanisms M05, M07 (citizen side), M15; master prompt 01 §11A
(CC:OPP-02/03, OPP-10/17, OPP-14/15/22, OPP-11). Branch `r11-citizen-journey` (base `389eb8be`, R11 integration). **No schema change, no migration.**

## Context

The citizen side already had the pieces: « Ma situation » (74 sourced life situations, browser-only matching), the rights / needs / démarche pages,
the structures directory with provenance, the limited Mon Parcours (a closed, reviewed list of 28 step types — `citizen.parcours`, open in Production
in the narrow accounts scope), Mon Espace (one summary call), Mes rendez-vous, Mes accompagnements (M14 change of professional), Mes orientations,
trusted persons, the contact form, the « Signaler une erreur » button, the assisted mode and the HumanHelpBlock. The directive asks to EXTEND them into
one journey, without duplicates and without inventing data.

## Decision

1. **« Par où commencer ? »** — public page `/par-ou-commencer` (`src/pages/ParOuCommencer.jsx`, routes in `src/lib/startProfiles.js`). Five
   plain-language starting points (knows the aid · only a problem · doesn't know whom · several needs · needs assisted / non-digital access), each
   routing to EXISTING screens (search, aides, démarches, situation, besoins, droits, directory, France services, orientation, Mon Parcours, assisted
   mode, guide), closed screens filtered by `openLinks`. Ten life events (CC:OPP-14) map to existing sourced situations. Verified crisis numbers and
   « Quitter rapidement ». FALC draft `startHere`. No question asked, nothing stored, no eligibility. Linked from Home and Mon Espace.
2. **Mon plan d'action** (§3.2, M06 citizen side) is a VIEW over the person's Mon Parcours steps (`ActionPlanSummary`), not a second store: needs =
   domains of the reviewed step list; priority order; to-do vs awaited; reminders due; blocked; unresolved needs with ways forward; printable.
3. **Coded follow-up of each step** (§3.2, §3.5, CC:OPP-02/03): `planStep.followup` in the EXISTING jsonb column `"ParcoursItem"."planStep"` (migration
   0046) — priority, who acts, awaited response, documents state, channel (online / counter / phone / post / with a helper), obstacles, help wanted,
   and three dates kept apart: `expectedBy` (estimate announced to the person), `remindOn` (own reminder, shown in the plan, nothing sent),
   `submittedOn` (only with `confirmSubmitted: true` in the same request — never « déposé » without the person's confirmation). The official
   deadline stays `dueDate` + its official fiche (unchanged G14 rule). Dependencies reuse `planStep.dependsOnItemId` with the existing ownership/loop
   check. **Codes only — no free text**; validated server-side (`api/lib/parcours-followup.js`, shared lists in `src/lib/parcoursFollowup.js`).
   After an unfavourable answer the screen offers the « contester une décision » situation (RECOURS_ADMINISTRATIF step type, official fiches) —
   never a promise. API: `POST /api/citizen/parcours { action: 'followup', id, followup, confirmSubmitted?, dependsOnItemId? }` (limited contract).
4. **Safe saving and continuity** (§3.6): `src/hooks/useSaveQueue.js` — server-side save on each change, visible save state (polite live region,
   alert on refusal), one request at a time (duplicate-submission protection), network loss kept IN MEMORY and resent on `online` or « Réessayer »;
   nothing in localStorage / sessionStorage. Sign-out (`clearDeviceOnSignOut`, `src/lib/citizenSession.js`) now also empties the questionnaire answers
   and the tab's session storage, besides the offline Mon Parcours copy (shared devices).
5. **Access conditions and comparison** (§3.3, M15): `src/lib/accessConditions.js` + `AccessConditions` on each structure page + `/structures/comparer`
   (up to four places, row by row). Each row: confirmed (verified ≤ 90 days) · outdated (> 90 days) · declared (another platform / unverified record,
   attributed) · estimated (contract only; no source gives one today) · unknown. Waiting time, documents, languages, conditions: always « Non connu »
   with what to do — nothing inferred; a false PMR flag is unknown, not « inaccessible ». Alternatives: same-type places in the same town.
6. **Appointment preparation** (§3.4, M05): `AppointmentPreparation` in each upcoming appointment of « Mes rendez-vous », from the appointment only:
   objective (service), date/modality, place + whether verified + OpenStreetMap search link (a map, not transport data), accessibility as declared,
   documents « not published: ask », move limit / cancel, write to the structure, its record. FALC draft `appointmentPrep`.
7. **Citizen control** (§3.7): « Mes choix et mes recours » (`CitizenControlPanel`) routes to existing mechanisms only — report an error, correct my
   data, another professional / end accompaniment (M14 flow), refuse a referral, withdraw a trusted person or a sharing, contest moderation,
   complaint. **Integration point:** a complaint goes to the contact form until the support tickets of migration 0067 (other workstream) land.
8. **Life changes** (§3.8, CC:OPP-14/15/22): `LifeChangeCheck` in Mon plan d'action — the person picks a life event; the comparison with their own steps
   happens in the browser (no central matching); sourced checklist with « Ajouter à mon plan » only on click; « à revérifier » notice for every open
   step (territory change: new local conditions never assumed). Optional Mon Espace prompt (`situation_recheck`, opt-in).
9. **Safety** (CC:OPP-10/17): `QuickExitButton` on « Par où commencer ? » and on situations of danger / violence; it replaces the page and empties
   session storage, and says it does NOT erase the history. Crisis numbers only from the catalogue (`social-domains.v1.json`, verified 01/11/2026,
   fiche F33954). « Messages discrets » (`neutral_notices`): `resolveNotificationPrivacy` returns the minimal level for a person who chose it, even for
   a service verified ordinary (e-mail, SMS, push, Telegram); a read failure counts as « yes ».
10. **Mon Espace** (§4): `ActionDashboard` first — « J'ai besoin d'aide », « Ce que je dois faire », « Mes démarches en cours », « Mes décisions et
    autorisations », the opt-in re-check prompt — from the existing summary call (extended with `parcours.toDo`, `parcours.awaiting`,
    `situationRecheck`; derived from the person's own states). A part whose capability is closed is absent, and so is its card. FALC draft `monEspace`.
11. **Complex access needs** (§5): the « assisted » starting point covers no Internet / smartphone / e-mail, reading, language, shared device, and the
    authenticated-booking rule (« prendre un rendez-vous en ligne demande un compte personnel ») — no shadow account, no shared credentials.
12. **Six languages**: new namespace `journey` (fr defaults in code; en, de, tr, ar, uk files) + `home:start_here`; AI-drafted translations, French
    canonical; Arabic RTL with French service labels marked `lang="fr" dir="ltr"`.

## Gating

| Data | Store | Capability | State |
|---|---|---|---|
| Coded follow-up of a step | `ParcoursItem.planStep.followup` (existing jsonb) | **new `citizen.action_plan`** (out of AIPD, accounts surface, `accountsFull`) + accounts extra module `action_plan` | **closed** in Production / Preview / beta until the owner lists it in `ADA_CAPABILITIES_OPEN` AND names `action_plan` in `ADA_BETA_ACCOUNTS_EXTRA` (AIPD line R11-E to sign). Closed: POST 503 before any database access, GET `actionPlan: false`, no follow-up returned |
| Re-check prompt opt-in | `NotificationPreference` (channel `privacy`, category `situation_recheck`) | switching ON needs `citizen.action_plan`; OFF always | closed |
| « Messages discrets » | `NotificationPreference` (channel `privacy`, category `neutral_notices`) | `citizen.account` (route `citizen/preferences`, AIPD « e-mail preferences ») — protective only, reduces what is sent | open where accounts are open |
| Plan summary, life-event check, dashboard to-dos | none new (derived from existing steps / statuses; browser-side comparison) | `citizen.parcours` | as Mon Parcours |
| Access conditions, comparison, start page, appointment preparation, quick exit | none (public data / the person's own appointment) | public / `citizen.booking` | as their pages |

The `privacy` rows follow the account: exported (art. 15/20 export reads every NotificationPreference row) and erased (FK cascade). No migration
was needed; a dedicated column/table is the clean schema when one is allowed.

## Consequences and limits (open items)

- **Server-side drafts of free-text forms** (contact, booking message): not built — a draft table needs a migration (none allowed here). Today the
  plan is saved on each change (no draft needed); free-text forms keep their text in the page only, keep it on a failed send and block double
  submits (existing). To decide with the 0067 workstream.
- **Documents to bring**: no structure publishes a requirement list in the data model; shown as « non publié ». A verified requirements field per
  service would be a schema change.
- **Languages / waiting time / conditions** of a place: no source field; always « Non connu ».
- **Translations** (`journey`) are AI-drafted, to be reviewed by native speakers; FALC drafts await participatory validation (status unchanged).
- **Browser checks** (320 px, 200 % zoom, keyboard walk-through, screen reader) were not run in a real browser in this package; jsdom + axe only.
- **AIPD line** for `citizen.action_plan` and the complaint flow of 0067 are owner / DPO decisions.
