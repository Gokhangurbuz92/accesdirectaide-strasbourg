# ADA Pro — workflows and permissions (D1 § 15-03) — 07/12/2026

Reference of what exists in code at R12 (`44d720ad`, live) + R12.1 (LAB). Each section names the source file; where a capability is closed in
Production it is said. Sources of truth: `src/pages/index.jsx` (routes), `api/_utils/capabilities.js` (switches), `api/_utils/share-access.js`
(access predicates), `api/_services/casework*.js`, `case-documents.js`, `case-acknowledgements.js`, `referrals.js`.

## 1. Navigation (routes under `/pro`, `ProLayout`)
| Area | Routes | Capability | Production |
|---|---|---|---|
| Account | login, register, register-invite, forgot/reset-password, mfa-settings, parametres, guide | `pro.account` | open |
| Day | dashboard, espace-de-travail (workspace) | `pro.workspace_v2` | open |
| Appointments | rdv/{services, disponibilites, agenda, new, absences}, appointments/:id | `pro.agenda`, `rdv.allocation_v2` | open |
| Reception & collective | accueil, actions-collectives | `pro.reception`, `pro.collective_actions` | open |
| Organisation | team, organisation, structure, annuaire, audit | `pro.structure_admin` | open (admins) |
| Resources | ressources, selections, selections/:id | `pro.resource_centre`, `pro.orientation_selections` (context C: `pro.selections_protected`) | open; **C closed** |
| Orientation | orientations(/:id), orientations-sociales, partages-chiffres | `pro.referrals`, `pro.referrals_social` | open |
| Casework | dossiers(/:id), dossiers/documents, dossiers/trames, taches, reunions, accompagnement | `pro.case_management` (`requiresHds`) | **closed** |
| Measurement | pilotage, reports, regional | `pro.outcome_measurement`, `…_export` | open (admins / unit managers) |
| Messages, video | messages, visio | messaging / video capabilities | per capability |

## 2. Roles and access matrix
Roles: `PRO` (member), `STRUCTURE_ADMIN`, unit manager (function within `pro.workspace_v2`), platform `SUPERADMIN` (ADA operator — no dossier access).

| Data / action | Member | Unit manager | Structure admin | ADA operator |
|---|---|---|---|---|
| Own appointments, tasks, caseload | yes | yes | yes | no |
| Cases assigned to a colleague | no (`caseAccessSql`) | own units only (aggregates) | **yes, all cases of the structure** (design choice, see threat model I2) | no |
| Restricted dossier | no (`restrictedDossierSql`) | no | no | no |
| Shared dossier of a person | only with an active grant / case anchor + active membership | same | same | never (break-glass excluded, g10 test #6) |
| Team, invitations, structure record, legal-basis declaration | no | no | yes | no |
| Pilotage views | own counts | units | whole structure | no |
| ABS export (CSV) | no | no | yes (journalised before sending) | no |
| Audit log of the structure | own trail | — | yes | platform security log only |

Every case read/write is evaluated in SQL through `caseRecordAccessSql` (grant OR case anchor, + restriction, membership, assignment).

## 3. Data classification and flows
| Class | Examples | Storage | Leaves the structure? |
|---|---|---|---|
| Public catalogue | aides, démarches, structures, trames | Neon | public |
| Codes only | episode kinds, closure reasons, outcome codes, task types, referral reasons | Neon | aggregates only (pilotage) |
| Personal, ordinary | names, e-mail, appointment slots, task due dates | Neon (sealed columns where marked) | to the person; to a receiver only after consent |
| Narrative / special category | notes, free-text reasons, documents with health data | **HDS service** (`casework-narrative.js`), refused when HDS unavailable | never in aggregates |
| Anonymous aggregate | ABS snapshot (`PilotageAbsSnapshot`) | Neon, frozen per quarter | export by admin; deleted at closure (≥ 30 days after request) |

## 4. Case, episode and outcome transitions (closed capability)
- Episode kinds `TRIAGE`, `ONE_OFF`, `FOLLOW_UP`, `ONGOING`; live statuses `PROPOSED` → `ACTIVE` ↔ `PAUSED` → closed. `FOLLOW_UP`/`ONGOING` start as
  `PROPOSED` and become `ACTIVE` only on the person's acceptance (`casework-citizen.js`); refusal closes the proposal only.
- Closure requires a coded reason (`CLOSURE_REASONS`) and per-dimension outcomes; `UNKNOWN` is explicit. Reopening creates a new episode linked to the
  closed one. The case status follows its episodes (`syncCaseStatus`).
- Next steps at a first meeting map to episodes (`NEXT_STEPS`); an indicated referral is not a delivered service until a real referral exists.

## 5. Documents, templates (trames) and acknowledgements
- Document versions: `DRAFT` → `IN_REVIEW` → `FINALISED` → `SHARED` → `SUPERSEDED` (`case-documents.js`).
- Acknowledgement requests per version: `PENDING` → `ACKNOWLEDGED` | `DECLINED` | `CANCELLED` (`case-acknowledgements.js`); a correction request opens
  a `DOCUMENT_CORRECTION` task. Templates (trames) are administered under `dossiers/trames` and published via the resource centre.

## 6. Referrals
- Statuses after consent: `SENT`, `ACKNOWLEDGED`, `NEEDS_INFO`, `ACCEPTED`, `IN_PROGRESS`; ends `DECLINED`, `EXPIRED`, `CLOSED` (follow-up possible
  from these, with new consent). Silence is never a decline; overdue → `EXPIRED` by the timer (`referral-lifecycle.js`).
- Social path (`pro.referrals_social`): closed-list reasons, no free text, no document; one-time codes + consent.

## 7. Integration limits
No SIAO transmission (closed); no FranceConnect/ProConnect in Production; Outlook calendar closed; no AI for professionals (`ai.pro_intelligence`
closed). Outbound calls are time-bounded (`docs/ops/INTEGRATIONS_AUDIT_R121.md`).

## 8. Citizen controls
Consent before any referral or share; revocation of a share; acceptance/refusal of follow-up proposals; « request another professional »
(`citizenRequestOtherProfessional`); answers on goals and service received with « prefer not to say »; data export and account deletion.

## 9. Storage boundaries
Neon (EU) for codes and ordinary data; HDS service (Scalingo) for narrative/special category — refused when unavailable; R2 for encrypted backups
and attachments; Upstash only for rate limits/sessions/tombstones (no dossier content); no browser storage for selections.

## 10. Accessibility
The professional surfaces are covered by the RGAA technical checks of the seven surfaces (axe 0 violation on audited screens, six languages, RTL for
Arabic); this is an automated check, not an RGAA audit by an accredited auditor.
