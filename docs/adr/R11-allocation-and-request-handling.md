# ADR R11 — Phase D (first slice): v2 appointment allocation, request handling, waiting list and shared resources

Date: 01/12/2026. Owner programme of 01/12/2026 (directives 01, 02 and 03; register rows D2-§2…§7). Builds on migration 0066
(`docs/adr/R11-0066-casework-allocation-schema.md`); **no schema change** in this slice.

## Decision

Extend the R42 booking engine — `rdv-booking-config.js`, `rdv-team.js` (`candidatesFor` / `teamSlots` / `pickUnderLockV2`) and `rdv.js`
(`bookTeamSlotV2`) — rather than add a second engine. Pure rules live in `api/lib/rdv-allocation-rules.js`; database helpers in
`api/_services/rdv-allocation.js`. Request handling extends `rdv-requests.js` with `api/_services/rdv-request-actions.js`. Waiting list and truthful
alternatives are in `api/_services/rdv-waitlist.js`. Indicators are in `api/_services/rdv-allocation-indicators.js`.

## Gating: what runs where

The v2 behaviour runs only when **all three** of these conditions hold (`allocationV2Active`):

1. the structure opted in: `rdvBooking.allocation.engine = 'V2'` with team allocation on (`team.enabled`);
2. the capability **`rdv.allocation_v2`** is open. It is outside the AIPD, so it is closed in Production and Preview until the owner lists it in
   `ADA_CAPABILITIES_OPEN`; LAB runs with enforcement off;
3. the database has migration 0066.

Otherwise the R42 engine runs **exactly as before**: no allocation record, legacy refusal contract, empty service list = every service.
This is tested with `ADA_CAPABILITY_ENFORCEMENT=1`.

## Booking configuration v2 (backward compatible)

- **Shape.** The stored shape is `{ v: 2, confirmation, services, team, allocation: { engine, continuity, waitlist, offerHours }, publicChoice: { nominative, previous } }`.
- **Lazy migration.** `migrateBookingConfig()` is pure and runs **on read only**. A v1 value keeps its meaning:
  - engine `LEGACY`;
  - continuity and waiting list off;
  - `publicChoice` = `null`, which means "follows `team.enabled`" (the R42 coupling);
  - no v2 field is invented.

  Nothing is written back. A later explicit save stores v2 with the same meaning.
- **Decoupling.** Automatic team allocation (`team.enabled`, shown as `allocation.auto`) is separate from public nominative choice. The v2 screen always
  writes explicit booleans, and nominative choice is **off** unless the structure ticks it. A legacy API body that sends no `publicChoice` keeps the
  R42 coupling (documented compatibility).
- **Service scope.**
  - LEGACY: an empty list means every service. This is the R42 meaning, kept for existing configs.
  - V2: an empty list means **no service**, unless the member has `allServices: true` (explicit confirmation).

  The opt-in is refused with 409 `SERVICE_SCOPE_CONFIRMATION_REQUIRED` while any bookable member would silently change meaning. The response lists the
  members. The public discovery predicate (`bookable-structures.js`) applies the same rule.
- **Per-member and per-service settings.**
  - Per member: `modes`, `capacity` (`minutesPerWeek`, `appointmentsPerDay`, `appointmentsPerWeek`).
  - Per service: `requiredFunctions`, `resources` (`[{kind, units}]`), `external` (verified structure ids the structure recommends).

## Allocation rule `rdv-team/2`

**Eligibility** (each refusal gets a reason code):

- active member, role PRO / STRUCTURE_ADMIN, MFA enrolled (unchanged);
- bookable;
- service scope;
- **confirmed** `ProUserFunction` when the service lists required functions. A job title is never read, and a function is never a permission;
- the member's modalities;
- `OrgUnitMember` REPLACEMENT / TEMPORARY assignments with `replacesProUserId`. They let the member cover the replaced colleague's services **inside
  the validity window only**. This affects allocation only; case files are never transferred.

**Under the existing locks**, the per-structure/Paris-day advisory lock and the in-process FIFO, the engine checks:

- agenda (BUSY);
- absences and closures (ABSENT);
- own hours (OUTSIDE_HOURS);
- connected calendar (CALENDAR_UNAVAILABLE);
- declared capacity (CAPACITY_DAY_FULL / WEEK_FULL / MINUTES_FULL).

**Choice:**

1. Continuity, when enabled: the person's previous professional **for that service**, otherwise the colleague replacing them.
2. Otherwise the lowest **load ratio**: minutes booked in the Paris week ÷ weekly capacity. The capacity basis is the declared minutes, else the member's
   own weekly hours, else the structure's hours (`NONE`).
3. Ties: the least recently allocated member first (never allocated comes first), then a SHA-256 rotation of (slot, service, member).

There is no id or alphabetical bias. A unit test checks that over 100 allocations a half-time member gets about 20 % and nobody starves.

**Concurrency.** Inside the booking transaction:

1. the chosen member's `ProUser` row is locked (`FOR UPDATE`);
2. resources are locked and re-checked;
3. after the insert, the database is re-checked so that no other active appointment of that member, or an unassigned one, overlaps. A violation rolls
   everything back.

Tests cover parallel bookings with `Promise.all` and with **independent OS processes**.

**Explainable record.** One append-only `AppointmentAllocation` row is written in the same transaction. It holds:

- the mode and rule version;
- every member considered, with internal ids and codes only;
- the eligible count, the chosen member, the reason codes, the continuity flag and the capacity basis.

A reassignment appends a REASSIGNED / MANUAL row that supersedes the previous one.

## Request actions (v2 structures)

| Action | From | To | Notes |
|---|---|---|---|
| ACCEPT | requested, clarification_requested | confirmed | |
| REFUSE | same | refused | **mandatory** structured reason + standard citizen explanation (catalogue `src/lib/rdvRequestCatalogue.js`, 7 reasons / 9 sentences, 6 languages); OTHER or « standard not enough » → sealed extra text (5–500 chars, plain). Also enforced on the legacy `PATCH {decision}` of a v2 structure. |
| REQUEST_CLARIFICATION | requested | clarification_requested | standard question (+ sealed text for OTHER); slot kept; person answers ACCEPT (→ requested) / DECLINE (→ cancelled) |
| PROPOSE_SLOT | requested, clarification_requested | alternative_proposed | new slot **reserved** under both days' locks (assigned member re-checked, resources re-checked); person accepts (confirmed) or declines (cancelled) |
| REASSIGN_INTERNAL | requested, clarification_requested, confirmed, booked | unchanged, or reassignment_proposed | target re-checked under the lock (eligibility, functions, hours, absence, agenda, capacity, tenant); a change of service or modality requires the person's confirmation; resources re-reserved for a new service |
| PROPOSE_TRANSFER | requested, clarification_requested | transfer_proposed | prepares a **SocialReferral** (PENDING_CITIZEN, attached to the person's account, `sentAt` NULL); nothing reaches the receiver before the person consents in « Mes orientations sociales »; capability `pro.referrals_social` + MFA session required; never shown as an appointment; the slot is released |

Every action writes one `AppointmentRequestAction` row in the transaction of the status compare-and-set. The row has an idempotency key that is
unique per appointment: replaying the key returns the recorded result. The AuditLog holds codes only.

The pending states `clarification_requested`, `alternative_proposed`, `reassignment_proposed` and `offered` hold their slot
(`ACTIVE_APPOINTMENT_STATUSES`). They expire lazily at their start. Organisation closure and member departure include them.

## Waiting list and alternatives

When no slot can be booked, the slot answer carries `alternatives` (V2 structures only):

- the next real free day, searched with the same engine;
- the opt-in waiting list;
- the structure's contact: the non-digital route of phone and reception;
- the verified external services it recommends.

When **nobody** is eligible, the answer is 409 `PROFESSIONAL_UNAVAILABLE` with `alternatives.noEligibleProfessional`. Availability is never fabricated.

Waiting-list rules:

- **Order.** Opt-in with the notice version; one live entry per person and service; order of arrival.
- **Offers.** A coordinator's offer **reserves** the slot (status `offered`, via `bookTeamSlotV2`) and marks the entry OFFERED in the same transaction.
  The database allows one holder per offered slot.
- **Answers.**
  - Accept: row lock plus compare-and-set, so of two simultaneous accepts exactly one wins.
  - Decline: may keep the person's place.
  - No answer: the slot is released at expiry and the person keeps their place.
  - Entry expiry: after 60 days.
- **Notice failure.** A failed notice never cancels an offer.

## Shared resources

`StructureResource` (room, interpreter, equipment, vehicle, other; with capacity) is administered by the administrator or a schedule manager.

- A service's resource needs are reserved in the booking transaction, with resource rows locked.
- Slot lists exclude slots whose needs cannot be met.
- The citizen reschedule and the slot proposal re-check reserved resources at the new time.

## Visibility

| Data | Who sees it |
|---|---|
| Allocation record (« why this professional ») | Coordinators (administrator, schedule managers, unit COORDINATOR/MANAGER): the full record. The assigned professional: their own codes. Nobody else (404). Never a public route, never the person. |
| Fairness (load ÷ declared capacity, current week) | Managers only (administrator, unit MANAGER). Label order, no rank, no productivity score. |
| Indicators (`view=indicators&period=…`) | Managers only. They count events, not people, over a Paris calendar period (`month_to_date` by default). Each figure is a `req.*` metric of the dictionary (`data/reference/metrics.v1.json`, level STRUCTURE): one definition, shared with the structure dashboard (R11-H AUD-217/224). They are not observatory entries, and nothing is published. |
| Citizen extra text | The person (Mes rendez-vous) and the structure. Sealed (`v2:`, protected-records driver, context `rdv-request:<appointmentId>`). Never in a log, a notice, AuditLog or analytics. |
| Internal note | The actor, the assigned professional and coordinators. Never the person. |
| Member names or handles in public answers | Only with `publicChoice.nominative` (v2) or the v1 coupling. |

Notices use the mail catalogue's neutral kinds, one per notice type (R11-H AUD-218): `appointment_confirmation` (accept), `appointment_refusal` « Réponse à votre demande… » (refusal only), `appointment_question`, `appointment_proposal` (other time or professional), `appointment_transfer`, `waitlist_offer`. The body carries only the standard French sentence, never sealed text.
Structure notifications are in-app only (`rdv_request_update`, `rdv_waitlist_update`) and deduplicated per appointment. A notice failure is reported
in the answer (`FAILED`) and never undoes an action.

## Open items (owner / later slices)

1. **AIPD line** for `rdv.allocation_v2`: the allocation record, request actions with sealed explanations, the waiting list and resources. Until it is
   signed, the capability stays closed in Production.
2. **Key rotation vs append-only.** `AppointmentRequestAction.*Sealed` is now covered by key rotation behind 0066. The `ada_append_only` trigger
   refuses the re-wrap UPDATE, so these rows count as `failed`: fail-closed, with no « safe to retire ». Allowing a sealed-column-only re-wrap needs a
   schema decision (trigger exception).
3. **Departure.** `handOverAll` (case files) still auto-transfers cases at departure; that is a phase B change to the case engine. Replacements in this
   slice concern allocation only.
4. **Assisted waiting-list registration** (`createdVia = ASSISTED_BY_PROFESSIONAL`) for a person with no digital access. The data model supports it,
   but there is no route yet; the non-digital route offered today is the structure's phone and reception.
5. **Receiving-service capacity feedback** for transfers relies on the existing SocialReferral statuses and decline codes. No new feedback channel.
6. **Retention** of closed waiting-list entries and allocation records follows the parent cascade (ADR 0066). A specific duration needs an owner
   decision.
7. **Mail ledger.** `AppointmentNotice` has no kind for clarification, proposal or waiting-list notices (its CHECK constraint). Those ledger rows are
   skipped and counted (`ledgerSkipCounts`); the e-mail itself is still sent and its outcome is returned.
8. Native QA with qa_migrate v34 (0066), and browser acceptance of the new panels, are still to run.
