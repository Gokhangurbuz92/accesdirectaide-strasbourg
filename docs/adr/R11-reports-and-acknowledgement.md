# ADR R11 — Phase C: trames, individual reports and documents, sharing, native acknowledgement

Date: 01/12/2026. Owner programme of 01/12/2026: directive 01 §5 (PRO-03 trames), §7 (PRO-05 reports), §8 (PRO-06 signature / acknowledgement), §10,
§13 scenarios 5–6; directive 03 §7.3, §7.4, §7.7, §8, M12; owner decision **D-2026-12-01-04** (native free acknowledgement only, never labelled
qualified / advanced, paper alternative, no provider). Builds on `R11-0066-casework-allocation-schema.md` (no schema change to the main database;
migration 0066 untouched) and `R11-casework-core.md` (narrative modes, HDS module, case-bound tickets, case anchor).

Status: built and tested in the LAB. Everything is behind **`pro.case_management`** (routes `pro/case-documents`, `citizen/case-documents`; capability
unchanged, **closed in Production**). Deployed, the bodies go to the HDS service only when the module is ported and the gateway ready; otherwise refused.

## 1. Trames: code-versioned declarative JSON, not tables

`data/reference/trames/` (a subfolder, so the occupational / organisation templates of the parallel Pro-workspace work in `data/reference/` are not
touched): `fields.v1.json` (52-field library), one file per trame, `index.v1.json`. 16 approved trames (the D1 §5 minimum: entretien initial, évaluation
/ carte des besoins, objectifs / plan d’action, compte rendu d’entretien, note de suivi, liste des pièces, note d’intervention / appel, note de
coordination / passation, revue périodique, budget, échéances / renouvellements / recours, bilan intermédiaire, bilan de fin, résumé lisible, attestation
de rendez-vous / présence, accord d’accompagnement) + **one sector instrument as a labelled draft** (`projet_grille_autonomie`, `DRAFT_AWAITING_EXPERT`,
« ce n’est PAS la grille AGGIR »), never activatable.

- Field types: text, longtext, date, number, money, select, multiselect, domains (the 20-domain taxonomy minus child protection, violence, mental health,
  adult protection: those need purpose-specific modules), checklist, boolean, deadline_list (a line linked to an ADA catalogue entry shows its source; a
  hand-entered one says « source à vérifier »), statement (fixed text), prefill (server facts). Required / optional; explicit per-answer states VALUE,
  NOT_APPLICABLE, UNKNOWN, NOT_COLLECTED (a required field accepts « sans objet » or « inconnu » chosen explicitly, never « non renseigné »);
  conditionals (`showIf` on an earlier field; a hidden answer is dropped); help text; six languages (French source, other languages flagged as drafts).
- Every field: purpose code, storage class, sensitivity, retention reference, analytics eligibility (false for all in this version).
- `api/_services/trames.js`: schema validator (unknown keys / types refused, no markup or template expression in any wording, internal-only fields
  refused in a shareable trame, computations limited to `sum` / `subtract`), answer sanitiser (control and bidirectional-override characters removed,
  lengths, dates, amounts in integer cents), budget arithmetic (deterministic, missing amounts listed, never an entitlement).
- Per structure (`Structure.settings_json.caseTrames`, like `rdvBooking`): activate / deactivate approved trames, « relecture obligatoire », variants of
  a **non-sensitive** duplicable trame (label, optional fields hidden, extra required fields, own version `1.0.0-sN`); a sensitive trame (professional
  analysis, self-declared amounts, internal notes) returns `TEMPLATE_NEEDS_REVIEW`. A document keeps `templateKey` + `templateVersion` and snapshots the
  resolved schema in its body: a later change never alters it.

## 2. Individual documents (`api/_services/case-documents.js`)

Types (D1 §7.1, `src/lib/caseDocumentPolicy.js`): compte rendu d’entretien, note de situation, rapport social, compte rendu de coordination,
projet / accord d’accompagnement, bilans intermédiaire et de fin, demande de transmission, récapitulatif pour la personne, attestation, outil de suivi;
« formulaire d’un organisme » listed as not available. Audiences INTERNAL / CITIZEN / PARTNER = trame ∩ type.

- **Prefill without AI** from the case record the caller may open now (`caseRecordAccessSql`): structure, person (first name + initial — the case record
  holds nothing more; missing → UNKNOWN), episode period, appointments and contacts counts (optional period), goals with status and due date, tasks
  counts (team workflow tasks excluded), démarches with their last manual status, referrals. Per-field provenance in `prefillProvenance`: source,
  source ids, source time, snapshot time, **16-hex hash of the source facts**, access rule — references, never values. INTERNAL contact summaries are
  offered only to an INTERNAL document; notes (`ProCaseNote`) are never prefilled. A forged « PREFILL » value from the browser is ignored; a manual
  override is labelled with its reason in the document.
- **Stale**: a source whose fact hash changed is listed (warning); finalising needs `acknowledgeStale` or a `refresh_prefill` (manual answers and
  overrides kept). A final document is never rewritten.
- **Drafts**: autosave (2.5 s) with `expectedUpdatedAt` (409 CONFLICT on a stale page), restore = last saved body, field / section exclusion, delete
  (author or administrator; the stored body is erased).
- **Review (optional, or required by the structure per trame)**: DRAFT → IN_REVIEW → changes requested (DRAFT) | approved (`reviewedByProUserId`, never
  the author) → FINALISED; a `DOCUMENT_REVIEW` task is opened and closed. The 0066 lifecycle has no « approved » status: approved = IN_REVIEW + reviewer.
- **Finalise**: required fields checked, pending AI suggestions dropped, canonical bytes stored, SHA-256 + size recorded; the 0066 trigger freezes the
  version. A previous final version becomes SUPERSEDED and its pending acknowledgement requests are cancelled (`CHANGED_DOCUMENT`).
- **Amend** = a new linked DRAFT version (n+1) with a coded reason; **withdraw** = document WITHDRAWN (dated, coded; not a deletion; live shares and
  requests cancelled).
- **Export** (explicit download only; nothing is e-mailed): the exact canonical bytes (JSON — the hashed file), an accessible standalone HTML (lang /
  dir incl. RTL, headings, definition lists, print CSS, CSP `default-src 'none'`, every text escaped, no script, no remote asset), a CSV through `csvCell`
  (formula starters neutralised). PDF = the browser's print of the accessible view (`/pro/dossiers/documents/:id/imprimer`): the repository's jsPDF /
  pdf-lib produce untagged PDFs, so the accessible HTML is the reference; no new library.
- **One renderer** for server and browser: `src/lib/caseDocumentRender.js` (canonical JSON, model, HTML, CSV) — deterministic, so the person can verify
  the hash of what she downloaded.
- **AI (optional)**: one plain-language field (`readable_summary`, `progress_summary`) through the existing LOCAL path (`ai-foundation`
  `generateStructuredContent`, Ollama, no fallback — the R17 synthesis path) and its gates: `ai.processing` open, LAB narrative mode only (never HDS
  content), the person's PURP-05 consent for this structure on a shared dossier (a case anchor has none → refused). Input = the prefilled FACT lines
  only (no manual text, override, note or contact summary — an injected note never reaches the model; tested). Output rejected for a figure not in the
  input, a URL, an entitlement claim or an instruction echo (`dossier-synthesis.js rejectReason`). Stored as a pending suggestion in the draft; a human
  adopts (possibly edited) or discards; adoption re-checks the consent (revoked → refused) and the input hash (changed → refused); a pending suggestion is
  never published. The no-AI workflow is complete.

## 3. Storage boundary (HDS matrix row 12)

`api/_services/case-document-body.js` follows `casework-narrative.js`:

| Mode | Body |
|---|---|
| `sealed-row` (LAB) | canonical bytes sealed (`data-keys` envelope, purpose case-note, context `casedoc:<case>:<version>`) in the **ProtectedStore** (lab driver); key + SHA-256 in the 0066 row |
| `hds` (deployed, module ported, gateway ready) | the main application **never** receives a body (422 `BODY_AT_HDS`); the browser writes / reads it at the HDS service; at finalisation the main API asks the service by a **system ticket** (`hds.casedoc`) to freeze it and return SHA-256 + size; the key is `hdsdoc/<versionId>` |
| `refused` | 503, nothing created or read |

HDS service: migration `services/hds/migrations/0004_hds_r11_case_documents.sql` (+ rollback) — `hds.case_document_body` (per-record server sealing,
AAD case + version, draft replaceable, **frozen by a trigger** once finalised) and the widened `case_narrative` ref CHECK (`docc:` = the person's comment
on a document); `services/hds/src/documents.js`; routes GET/PUT `/v1/casework/documents/:versionId`, POST `/v1/internal/casedoc-freeze|verify`.
Tickets: a professional uses the existing case ticket (`procase:`); the person gets `procasecitdoc:<case>:<structure>:<person>:<version>` from
`/api/citizen/hds-ticket?cap=pro.case_management&case=…&doc=…` only when she has a live share / request on that version — a case-wide person ticket reads
no document. Organisation closure erases INTERNAL-audience bodies; a deleted case erases all; the person's erasure and export (`/v1/vault/export` →
`caseDocuments`: her frozen CITIZEN documents) cover the table.

In `hds` mode the browser composes the body (it receives the prefill with `{{text}}` placeholders for the texts held at the HDS service); answer
validation and budget totals are then enforced in the browser only (stated open item).

## 4. Sharing with the person and native acknowledgement (`api/_services/case-acknowledgements.js`)

No new table: **`AcknowledgementRequest`** serves both.
- **Share** to Mon Espace = intent `ACKNOWLEDGE_RECEIPT` at the reserved signer order **20**, signer = the person of the case, purpose coded in the text
  version (`ack.1.<PURPOSE>`), expiry 1–365 days. Only a CITIZEN-audience final version; one live share per version (0066 unique index). States kept
  distinct: PENDING = sent · VIEWED event = opened (observable: opened in her session) · ACKNOWLEDGED = receipt confirmed · DECLINED · EXPIRED ·
  CANCELLED = withdrawn. Withdrawal closes access; the interface says a downloaded copy cannot be recalled. The person can ask a question / correction
  (a `DOCUMENT_CORRECTION_REQUEST` task for the author; the text sealed in the LAB, at the HDS service when deployed). Partner sharing: not a new path —
  the existing consent-controlled referral engines.
- **Acknowledgement request** on an exact FINAL version (SHA-256 copied into each row), intents per type (`CONFIRM_READ`, `AGREE_CONTENT`,
  `ACKNOWLEDGE_RECEIPT`), signers 1–19: the person (her own session; an assisted session is refused by the wrapper), a professional of the structure
  (MFA session when `proMfaRequired()`), a representative **only** through a verified authority covering case documents — none exists (legal
  protection covers RDV and PARCOURS) → refused; partners not offered. Required signers per type (accord: person + professional) — missing → 422.
- **Review before assent / anti-replay**: opening issues a fresh one-time challenge (only its SHA-256 is stored) and records VIEWED; answering requires a
  VIEWED event, the explicit statement checkbox, the presented hash equal to the request's, the stored bytes re-hashed equal (tamper → 409
  `INTEGRITY_FAILURE`), the version still current (superseded → the request is cancelled, 409 `DOCUMENT_CHANGED`), and one conditional UPDATE (PENDING,
  nonce unused, same nonce hash) — replay, a stale page and a concurrent click get 409 (tested: two parallel answers → exactly one).
- **Step-up**: the person's session must be **less than 15 minutes old** (citizen sessions are issued at sign-in only, so the token issue time is the
  authentication time); otherwise 401 `REAUTH_REQUIRED` with a « Se reconnecter » link and the paper alternative (non-SMS; accessible). Professional:
  MFA when the structure's policy requires it.
- **Evidence** (`AcknowledgementEvent`, append-only; no IP, no device): CREATED, VIEWED, DOWNLOADED, ACKNOWLEDGED (hash + assurance), DECLINED,
  EXPIRED, CANCELLED, REMINDED; server UTC time, « pas un horodatage qualifié ». Evidence export (JSON) reproduces the versioned intent text
  (`src/lib/acknowledgementTexts.js`, `ack.1`, six languages) and re-verifies the hash. Decline with an optional reason (never an abandonment);
  cancel; expiry (lazy, on every read); reminders (in-app item, kind + link only, at most one per 72 h per request).
- **Paper**: `PAPER_RECORDED`, achieved assurance `ASSISTED_IN_PERSON`, signing date, optional scan (PDF / PNG / JPEG ≤ 5 MB, magic bytes checked,
  stored as a `PAPER_SIGNED_COPY` document; LAB only — deployed the scan upload is refused until it goes through the HDS service), its own
  verification state (RECORDED → CHECKED_AGAINST_ORIGINAL by a second member, never the recorder).
- Labels never say « signature électronique qualifiée / avancée » except in a negation (unit test over every locale). Legal-level note per type in the
  editor; full matrix: `CONTROL/master/completion/RESEARCH_TO_IMPLEMENTATION_2026-12-01/SIGNATURE_DECISION_MATRIX.md`.

## 5. Screens

- Case page tab « Rapports & documents » (`src/components/casework/CaseDocuments.jsx`): list (type, state, version, date, pending answers, mine),
  new document (trame, audience, language, period), editor (per-field state, include / exclude, provenance line, override with reason, deadlines,
  checklists, conditionals), preview of exactly what is included (`CaseDocumentView`), review, finalise, versions, exports, evidence, share, requests,
  reminders, paper signature and its check, amend, withdraw.
- `/pro/dossiers/documents` (all documents the member may open, filters; link to the **aggregate activity reports** `/pro/reports` with a period /
  denominator note — D1 §7.6: never mixed with individual documents), `/pro/dossiers/trames` (preview, activation, review required, variants),
  `/pro/dossiers/documents/:versionId/imprimer` (print view). Paths under `/pro/dossiers` reuse the `cases` module gate (no change to `ProLayout.jsx`).
- Mon Espace `/compte/documents-accompagnement` (`src/pages/CompteDocuments.jsx`): read, download (readable page / exact file), print, verify the
  fingerprint in the browser, confirm / decline / ask; link from « Mes accompagnements »; inbox item `ACCOMPANIMENT_DOCUMENT` (kind + link only).
- i18n: namespace `casedocs` (295 keys) in en, de, tr, uk, ar + French source; RTL by `dir` of the document; keyboard-operable native controls,
  labelled fields, live regions, field-level errors.

## 6. Tests

- `tests/integration/r11c-documents-db.test.js` (16): directive 01 §13 scenarios 5 and 6 on real PostgreSQL through the handlers.
- `tests/integration/r11c-hds-documents-db.test.js` (5): HDS service end to end (bindings, freeze, trigger, encryption at rest, logs, erase, export,
  `docc:`) and the deployed main application (refused; `hds` mode: body never in Neon, hash from the service, fail closed; person ticket bound to one
  version).
- `tests/unit/r11c-documents.test.js` (9), `tests/unit/r11c-documents-ui.test.jsx` (4).
- Obsolete expectations changed: the HDS migration lists of `g14-hds-service-db`, `g14-r4-hds-sharing-db`, `r11b-hds-casework-db` (0004 added).

## 7. Open items

- `hds` mode: answer validation and budget totals in the browser only (the server never sees the body); paper scan upload not yet through the HDS service.
- Expiry runs on every read and, since R11-H (AUD-021), daily inside the existing `referral-timeouts` cron (`runCaseworkSweeps`). Reminders stay professional-initiated (« Relancer », at most one per 72 h). Notifications in-app only (no e-mail / push template added).
- Key rotation of document bodies in the ProtectedStore (LAB): since R11-H (AUD-021) `key-rotation.js rewrapAll` scans them; a DRAFT body is re-wrapped
  (new object, compare-and-set of the key, old object deleted); a FINALISED body cannot change key (0066 freeze trigger): it is counted in
  `frozenDocumentBodies` and keeps `safeToRetireOldKeys` false. A re-key path for frozen versions needs a migration (R12).
- Organisation closure (`org-closure.js closeCasework`) cancels the pending acknowledgement requests (`ACCESS_ENDED`, with their event) and, deployed,
  the HDS erase removes the INTERNAL-audience bodies; documents already shared stay readable by the person while the case exists. Not covered by a
  dedicated test in this phase. Since R11-H (AUD-021) the LAB INTERNAL drafts (never finalised, audience INTERNAL) are erased at closure: rows in the
  closure transaction, sealed bodies from the ProtectedStore after the commit (tests/integration/r11h-hfix-db.test.js).
- Representative authority for case documents, ESSMS documents requiring a signature, « signature simple » qualification: jurist / owner (matrix §6).
- Real-browser E2E (Playwright) of the new screens; human RGAA / FALC review of the citizen wording; translations other than French are drafts.
- HDS deployment of migration 0004 belongs to the opening commit (owner), with 0003.
