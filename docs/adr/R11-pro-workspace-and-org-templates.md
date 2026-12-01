# ADR R11 — Adaptive ADA Pro workspace, occupational library, organisation templates and internal organisation

Date: 01/12/2026. Owner programme of 01/12/2026: addendum 02 §1 and §5; directive 03 §6, §9–11 and §14. Builds on migration 0066
(`docs/adr/R11-0066-casework-allocation-schema.md`: `OrgUnit`, `OrgUnitMember`, `ProUserFunction`, `ProWorkspacePreference`) and on the v2 allocation
(`docs/adr/R11-allocation-and-request-handling.md`). **No schema change.**

## Decision

1. **Two code-versioned libraries** in `data/reference/` (as ADR 0066 decided — « templates registry: code-versioned JSON, not tables »):
   - `pro-occupations.v1.json` (schema `ada-pro-occupations/1`, version `2026-12-01.1`): 10 families, **32 occupational functions**,
     **24 responsibilities**, 6 hybrid presets. Each function lists the workspace items that are useful by default (navigation, widgets, tools,
     shortcuts, document templates). It lists **no permission**.
   - `pro-org-templates.v1.json` (schema `ada-pro-org-templates/1`): **15 organisation templates**:
     CCAS, MECS, CHRS, EHPAD, ESAT, SAVS, SAMSAH, SESSAD, Mission Locale, MDPH-related support, France Services, association, MJPM service,
     insertion/employment and multidisciplinary. Each template has:
     - a recommended unit tree;
     - service suggestions, each mapped to catalogue subdomains (`social-domains.v1.json`) and to suggested functions;
     - recommended functions;
     - a default dashboard.
   - Both files are validated by `src/lib/proWorkspaceLibrary.js` in the unit gate.
2. **A separate catalogue of workspace items** (`src/lib/proWorkspaceItems.js`). This is the **technical-permission layer**: for each item, it
   records what the item needs, that is a console module the server serves (surface + capability gate, `api/_utils/pro-modules.js`) and/or a
   permission the member already holds (administrator, unit manager, allocation coordinator).
3. **Pure composition** (`src/lib/proWorkspaceComposition.js`): confirmed functions + permissions + served modules + template + layout →
   navigation (main / « other tools »), dashboard widgets, shortcuts, tools and templates. The server runs it (`api/_services/pro-workspace.js`,
   `GET /api/pro/workspace`); the console renders it (`ProLayout.jsx`, `/pro/espace-de-travail`).
4. **Internal organisation service** (`api/_services/pro-org.js`, route `pro/org`). It covers:
   - units, and memberships with their validity;
   - functions: assignment (bulk), confirmation, controlled exceptions;
   - template preview and apply;
   - readiness checks and service pools;
   - absences and replacements;
   - revocation, departure and closure.
   The screen is `/pro/organisation` (`src/pages/pro/Organisation.jsx` + `src/components/pro/org/*`).

## Strict separation (addendum 02 §1)

| Concept | Where | Grants access? |
|---|---|---|
| Occupational **function** (what a member does) | library `functions`; `ProUserFunction` row, code `family.name` | **No** |
| **Responsibility** (a task area) | library `responsibilities`; `ProUserFunction` row in the disjoint `resp.*` namespace | **No** |
| Technical **permission** | role (`STRUCTURE_ADMIN`), `canManageSchedule`, unit role `COORDINATOR` / `MANAGER` (`OrgUnitMember`) | Yes, granted only by an explicit administrator action, journaled (`ORG_UNIT_ROLE_GRANTED`) |
| **Service eligibility** | booking configuration service scope (`rdv-booking-config.js`) + `requiredFunctions` matched against **confirmed** functions | No: it decides who may *receive* an appointment, never who reads a dossier |
| **Availability** | hours, `ProTimeOff`, calendar, capacity | No |

Functions and responsibilities share `ProUserFunction` with two disjoint code namespaces. A second table would need a migration, which this slice
does not make. The schema validator forbids any access key (`permission(s)`, `role(s)`, `grant(s)`, `access`, `capabilit(y|ies)`…) anywhere in
either library. The composition only **chooses and orders** among items that the item catalogue authorises. A randomised test over 600 members checks
that every returned item is authorised. A job title is never read.

Further rules:

- **Health functions** are coordination only (`coordinationOnly`). The catalogue contains no clinical tool at all.
- **MJPM functions and the MJPM template** need the structure's verified authority `MJPM_VERIFIED`. It holds only in one of two cases:
  - the structure is **VERIFIED** with FINESS category **340** (official registry, verification chain);
  - an administrator **VERIFIED** at least one legal-protection mandate of kind MJPM linked to the structure (G14-R3G).

  A declaration alone never counts (integration-tested with a declared but unverified 340).
- The **MDPH support** template states that it is not the MDPH and decides nothing.

## Onboarding, non-destructive by construction (directive 03 §11, §14)

1. **Choose a template.** The wizard shows, per template, the effort: steps, fields to fill, fields pre-filled.
2. **Preview.** `planTemplate` is pure and shared by the preview and the apply. It can only produce three actions:
   - `CREATE` a missing unit, matched by kind + name + parent;
   - `CREATE_INACTIVE` a service draft, matched by name;
   - `KEEP` what exists.

   There is **no update, move, deactivation, deletion, function assignment or grant** in a plan.
3. **Explicit confirmation**, then apply. The apply:
   - runs in one transaction with the `Structure` row locked;
   - refuses a stale preview (`hash`, 409 `PREVIEW_STALE`) and a changed library version;
   - records the template choice (`Structure.settings_json.orgTemplate`, key + version) and the taxonomy of the new drafts
     (`settings_json.serviceTaxonomy`, never replacing an entry);
   - maps the new drafts to the suggested functions (`rdvBooking.services[new].requiredFunctions`; only the new ids are touched).
   - **Re-applying creates nothing** (tested for all 15 templates in the unit suite and on PostgreSQL). Two concurrent applies of the same preview create the units once.
4. **Functions per member** (several per member; one optional primary; bulk).
   - The allocation engine uses a function **only once confirmed** (`confirmedAt`). The confirmation can be given at assignment or later, in bulk.
   - **Controlled exceptions**: a function outside the structure's template, or more than 4 live functions, requires a reason code
     (`MULTIDISCIPLINARY_ROLE`, `REPLACEMENT_COVER`, `SMALL_STRUCTURE`, `TRAINING_OR_TRANSITION`, `OTHER_DOCUMENTED`). The code is journaled
     (`ORG_FUNCTION_EXCEPTION`).
   - Every function row records `libraryVersion`.
5. **Readiness checks.** They reuse the allocation eligibility module itself (`evaluateTeamV2` under the structure's own engine), so the screen and
   the booking cannot disagree. The checks are:

   | Check | Severity |
   |---|---|
   | template not chosen | info |
   | members without a confirmed function | warning |
   | functions not confirmed | warning |
   | members without a unit | info |
   | members without MFA | warning |
   | inactive drafts | info |
   | active services without a function mapping | warning |
   | active services without a taxonomy | info |
   | members with an unconfirmed empty service list | warning |
   | team allocation off | info |
   | **active services without any eligible member** | **BLOCKING** |

   **Service pools** (addendum 02 §5) are derived from confirmed functions and the approved mapping. They are applied only on an explicit click
   (`op: 'pool'`), which only **adds** a service to a member's explicit list. Members who already serve every service are never touched.
6. **Setup-complexity measurement** (D3 §14), in `measureSetupComplexity` and `tests/unit/r11p-template-plan.test.js`:
   - every template takes 6 steps;
   - **4 required fields** for one member, and 7–11 for a team of 12 (functions are assigned per function group in bulk);
   - **16–37 fields pre-filled**.

   The full per-template table is recorded in the test.

The wizard is accessible: WAI-ARIA tabs with arrow / Home / End keys (mirrored in RTL), `aria-current="step"`, focus moved to each step heading,
fieldsets with legends, ≥ 44 px targets, `role="alert"` / `role="status"`, and no colour-only state. It is translated into six languages
(namespace `proworkspace`, data keys read by `scripts/i18n-check.mjs`) and works in Arabic RTL (logical spacing classes).

## Organisation hierarchy (directive 03 §9–10)

- **Units.** The `OrgUnit` tree sits under the `Structure` (ESTABLISHMENT, SITE, SERVICE, TEAM).
  - Create, rename, move. A move into a unit's own subtree is refused (`UNIT_CYCLE`).
  - Deactivate. A unit with current members is refused unless the end of their memberships is confirmed.
  - The tenant stays the structure. Composite foreign keys refuse cross-structure rows (tested).
- **Memberships.** `OrgUnitMember` assignments are PERMANENT, TEMPORARY or REPLACEMENT, with validity:
  - temporary assignments and replacements need an end date, and a replacement needs the replaced colleague;
  - the window is at most 2 years;
  - ending is done at now. A window that has not started yet is removed (the `validTo > validFrom` CHECK is respected).
- **Absences and replacements view.** It shows the next 60 days: member absences and structure closures (dates only: **the absence reason is never
  returned**), temporary and replacement assignments, and whether each absence is covered over its whole window. A replacement covers availability
  and allocation only: `evaluateTeamV2` lets the replacement take the absent colleague's services **inside the window only** (integration-tested).
  **No case file moves.**
- **Departure / revocation** (allocation side):
  - `endOrgLinksForMember` ends unit memberships and functions. It is called:
    - inside the team screen's departure transaction (`api/_handlers/pro/team.js`, counts in the `USER_DISABLED` audit row);
    - by `op: 'member.revoke'`, which keeps the account.
  - `endOrgLinksForStructure` runs inside the organisation closure (`org-closure.js`). It does the following:
    - ends every assignment and function;
    - deactivates the units;
    - erases the saved views.

    This was the « blocking task of the first writer » of ADR 0066.
  - Case hand-over is the casework workstream's.

## Workspace composition (directive 03 §6, addendum 02 §1)

- **Inputs.** They are read on every request:
  - role, `canManageSchedule`, current unit roles (`isAllocationManager` / `isAllocationCoordinator`);
  - confirmed functions valid now;
  - served modules (`proModuleStates`). `allocation` counts only where the structure really runs the v2 engine;
  - the structure's template and its verified authorities.
- **Navigation.**
  - Every authorised entry stays reachable. Entries useful for the member's functions stay in place; the other authorised ones move to a collapsible
    « Autres outils (n) » group.
  - **No function confirmed = everything shown as before** (nothing hidden from a member who is not configured yet).
  - The composition never adds an entry the legacy logic would not show.
  - When the workspace route is closed, `ProLayout` behaves exactly as before.
- **Dashboard.** It is made of the template dashboard and the functions' widgets, then the member's own order and hidden list. The dashboard of the
  case engine (`src/pages/pro/Dashboard.jsx`, edited by the casework workstream) can consume `dashboard.widgets` and `availableWidgets` of
  `GET /api/pro/workspace` without any further API change.
- **Personalisation** is limited to authorised widgets. `PUT` refuses anything else (400 `WIDGET_NOT_AUTHORISED`).
- **Saved views** hold a short plain name, an authorised screen and allow-listed filter codes:
  - name: no `@`, no long number;
  - at most 20 views.

  They contain no dossier content and no names (ADR 0066), within the DB size CHECKs. An item that stops being authorised (module closed,
  permission withdrawn) simply disappears.

## Gating — a new capability `pro.workspace_v2` (argued)

`rdv.allocation_v2` is **not** semantically right:

- It covers the v2 allocation of a structure that opted in: the internal allocation record, request actions, the waiting list and shared resources.
  Its AIPD line describes that processing.
- The workspace and internal organisation are a **different processing**: staff memberships, unit roles, occupational functions and
  responsibilities, absences/replacements views, and saved views. Its purpose is to organise the staff, not to allocate a person's appointment.
- It concerns staff data only: **no citizen data and no case content**, and no health data by construction.
- It must be openable independently. A structure may organise its team without the v2 allocation, and the reverse.

Hence `pro.workspace_v2`, which has these properties:

- **outside the AIPD**, `requiresHds: false`, surface `pro`;
- routes `pro/workspace` (with `pro.account`) and `pro/org` (with `pro.structure_admin`);
- **closed in Production and Preview** until the owner signs its AIPD line and lists it in `ADA_CAPABILITIES_OPEN`;
- the LAB runs it (enforcement off).

Under the narrow « pro » opening, `GET /api/pro/me` reports `workspace` / `organisation` / `allocation` as `false` (integration tests g3 / g8 updated),
and the console shows no entry for them.

**Fail-closed details:**

- The composition treats a module that is not strictly `true` as closed.
- `pro/org` writes are reserved to the administrator.
- Reads are allowed to the administrator and unit managers. A unit manager gets no e-mail addresses.
- R11-H (AUD-123): a unit manager reads only the units they manage (and their sub-units), the members of those units (current or within the
  90-day history window), their functions, absences and replacement assignments, and their load in the fairness view (labels without e-mail).
  Structure closures stay visible. The administrator keeps the structure-wide view.
- Every object of another structure answers 404.

## Tests

- **Unit:**
  - `tests/unit/r11p-occupation-library.test.js` — schema, scope coverage, no permissions, MJPM / health rules, taxonomy;
  - `tests/unit/r11p-workspace-composition.test.js` — never grants over 600 random members, hybrid roles, confirmed-only, MJPM authority,
    personalisation and saved views, determinism;
  - `tests/unit/r11p-template-plan.test.js` — non-destructive, idempotent for every template, selection, setup-complexity table.
- **Real PostgreSQL:** `tests/integration/r11p-workspace-org-db.test.js` (14 tests). It covers:
  - template apply: confirmation, stale preview, non-destructive, mapping, re-apply idempotent, concurrent applies;
  - the MJPM verified authority;
  - multi-function member and confirmation versus allocation eligibility, plus controlled exceptions;
  - bulk configuration;
  - a part-time member across two services and two units;
  - the replacement window (covered absence, allocation inside the window only, no case moved);
  - readiness and service pools;
  - the composed workspace and preferences;
  - unit manager read-only;
  - units (cycle, deactivation);
  - **cross-tenant attempts on every operation and every read** (404, nothing written, database-level composite keys);
  - revocation and departure;
  - organisation closure.

## Open items

1. **AIPD line for `pro.workspace_v2`** (staff organisation data). Until the owner signs it, the capability stays closed in Production.
2. **Personal-data export of staff.** The A-14 export covers citizen accounts. A professional's own functions, memberships and saved views are
   readable by that professional through `GET /api/pro/workspace`, and by the administrator in the organisation screen. A formal staff Art. 15
   export section is not built.
3. **Retention.** Ended memberships and functions are kept as history and follow the parent cascade (ADR 0066). A specific duration needs an owner
   decision.
4. **Casework dashboard.** `src/pages/pro/Dashboard.jsx` belongs to the casework workstream: it should render `dashboard.widgets` from
   `GET /api/pro/workspace`. The widgets' data sources (deadlines, missing documents, team responsibilities…) come from the case engine.
5. **Document templates** listed by functions (`interview_note`, `social_report`…) are identifiers for the case engine's templates. They become
   actionable when that engine publishes them.
6. **Native QA and browser acceptance** of `/pro/organisation` and `/pro/espace-de-travail` (axe, RTL, keyboard) are still to run in the QA pipeline.
7. **Library review.** The functions and templates are an engineering draft from public occupational descriptions. A sector professional should
   review them, and a new reviewed version would be `…v1.json` with a new `version` string (rows keep their `libraryVersion`).
