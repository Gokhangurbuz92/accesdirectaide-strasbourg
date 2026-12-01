# ADR R11-E2 — Information trust and quality, ADA Intelligence for professionals

- Status: accepted for the LAB (engineering). Production: closed (see « Gating »). Not a legal, AIPD or expert acceptance.
- Date: 01/12/2026
- Scope (owner programme 01/12/2026): directive 01 §11A CC:OPP-04, OPP-05, OPP-06, OPP-11, OPP-24, GPT:O004, O007, O020; §11D AI/search; §7.3;
  directive 03 PART VI §16 (ADA Intelligence) and §19 (source / content governance, corrections, legal versioning). Register rows D1-§11A-06,
  D1-§11A-10, D1-§11A-12, D3-§16-01…04.
- No new migration: everything uses existing tables (ReviewQueueItem, ContentReport, AuditLog, SourceRegistryEntry, ParcoursItem, ProCase*) and files.

## Context

The verification chain (D-5 v2, sole writer `api/_services/content-verification.js`) already reads official sources nightly, holds a registry with
health, `successorSourceId` and redirects, and withdraws what it cannot verify. Missing: per-publisher freshness, conflicting sources, a court/appeal
category, which aides / démarches / plans a source change affects, a public contradiction register, a correction loop with history, versioned
rule provenance, a broader French benchmark, per-language translation freshness, and the professional AI functions of directive 03 §16.

## Decisions

### 1. Source quality = review items, never a machine publication (OPP-06/24, O004)
`api/_services/verification/source-quality.js`, run at the end of the veille's audit stage (`chain.js qualityPass`, never failing the run) and on demand
(`POST /api/admin/source-quality {action:'scan'}`). It raises items in the existing D22 review queue (`ReviewQueueItem`, `details.origin =
'source-quality'`, a fingerprint so a reviewed finding is not raised again until its facts change):
- `SOURCE_STALE` — per-publisher SLA from the registry cadence (quotidienne 3 d, hebdomadaire 14 d, mensuelle 45 d, continue 30 d); verified records past
  their publisher's SLA + 30 d;
- `SOURCE_SUCCESSOR` — a successor chain that loops, ends retired or names an unknown source;
- `SOURCE_CONFLICT` — readings of the same fact that disagree (today: the D11 register's own `conflicts[]`, e.g. RSA jeune actif age bounds);
  never settled by the machine;
- `COURT_SOURCE_EXPERT_REVIEW` — a court / appeal decision (Légifrance JURI/CETA/CONSTIT, Cour de cassation, Conseil d'État, cours et tribunaux…):
  `chain.authorityFor` now refuses it as an automatic authority (fail closed);
- `RULE_SOURCE_CHANGED` — a D11 rule whose Service-Public fiche changed (`dateDerniereModificationImportante` of tonight's DILA archive) after it was
  read for review, with an explained notice listing the aides / démarches citing the fiche and the NUMBER of Mon Parcours steps holding them (never
  who). Nobody is notified automatically.
- `CORRECTION_REQUEST` — see 2.

changedetection.io (CC:COMP-58) was assessed against this: the registry's monthly visit + fingerprints already cover public pages without a feed;
no new dependency. Services Publics+ interop: not built (no partner agreement).

**Public contradiction register** (OPP-24): `GET /api/public/contradictions`, page `/registre-des-contradictions`. An entry exists only after a named
administrator (MFA) reviewed the item with a note and wrote a neutral public text (refused: personal data, entitlement wording, accusatory words,
places — a place may be a person); only the text, publisher, official source URLs, status and dates are public; unpublish at any time; every decision
journalised. The route answers 404 before any database access unless `ADA_PUBLIC_CONTRADICTIONS=open` (owner decision), in every environment.

### 2. Correction workflow on existing storage (D3 §19)
`ContentReport` keeps its four statuses (NEW, IN_PROGRESS, FIXED, REJECTED). Added: the reporter chooses a reason (« signaler une erreur » dialog;
unknown values file `AUTRE`); taking a report about official content in hand (`IN_PROGRESS`, reasons INFO_FAUSSE / INFO_OBSOLETE / LIEN_MORT on an
aide / démarche / dispositif) raises a `CORRECTION_REQUEST` review item (the report text is never copied); `GET /api/reports?history=<id>` gives the
history from the administration journal (who, when, from → to, note, linked review item); the admin page shows it. The record itself only changes
through the verification chain. No new table was needed.

### 3. Rules provenance and evaluation (OPP-04/05, O007)
- `data/rules/rights-rules-provenance.v1.json`, built mechanically by `scripts/rules-provenance.mjs` from the D11 register (`api/lib/rulesProvenance.js`):
  per rule a version (digest of its register entry), jurisdiction (NATIONAL / LOCAL, deciding body, Alsace-Moselle exception NOT_ESTABLISHED), dated
  parts and amount windows, sources with their read dates, and a Catala-style **trace per condition** (legal references only as the register quotes them;
  otherwise TRACED_TO_FICHE_ONLY with the legal basis UNMAPPED for the expert), plus contradictions (ABSTAIN_UNTIL_EXPERT). A unit test fails when the
  sidecar is stale or shows OWNER_VALIDATED as expert. The Catala tool itself stays « monitor »; Publicodes not adopted (no small rule better expressed
  outside OpenFisca was found).
- OpenFisca stays the separate pinned service (44.7.1 / 176.1.6). `tests/fixtures/openfisca-regression.v1.json` holds regression examples per pinned
  version; `scripts/openfisca-verify.mjs --record-regression / --compare-regression` records and compares (a different engine version never compares).
  **Not recorded**: the pinned engine is not installed on this machine and this run did not download packages.
- French benchmark v2 (`tests/fixtures/ai-eval-set.v2.json`, 70 items = B9's 40 unchanged + 30): conflicting sources, multilingual (en/de/tr/ar/uk),
  FALC proxy, adversarial counter-examples, indirect prompt injection in a record, hallucination bait. New metrics and PROPOSED thresholds (to approve in
  the AI policy); synthetic, UNREVIEWED, no case text, publication only after review and a licence decision.

### 4. Translation freshness (OPP-11, O020)
Each language entry of a translation file now carries its own « version FR de référence » (`sourceHash`, `sourceVerifiedAt`); a French change no longer
wipes the other languages — they stay STALE and are never shown (`publicView` compares each language with its own reference; older files fall back to
the file source). `publicView` says `draft: true` until a recorded human review; the notice shows the French version date. Administration:
`GET /api/admin/source-quality?view=translations` (CURRENT / STALE / MISSING, machine draft vs reviewed, per language). Machine translation stays local
(`scripts/translate-content.mjs`, public content only); legal translations are never auto-published as reviewed.

### 5. ADA Intelligence for professionals (§16) — LAB only
`POST /api/pro/intelligence` (`api/_services/pro-intelligence.js`, tab « Aide à la préparation (IA) » of a case):
assistant métier (verified public records only, citations validated, deterministic list of sources as fallback), préparation d'entretien and
synthèse de parcours (structured facts only — codes, dates, counts; never a narrative, label, comment, name or partner — each sentence carries its
provenance; unknowns listed; model sentences dropped when a fact key is unknown, a figure is not in its facts, or the text claims a right (2nd or 3rd
person), scores a risk, proposes an adverse decision, diagnoses, carries a URL or echoes an instruction), vérification des incohérences (deterministic:
M11 suggestions + contradictions + catalogue records withdrawn / stale + unrecorded attendance; never fixed automatically), traduction (draft,
back-translation meaning check, withheld when figures / names / links change, interpreter route when the model is down), reformulation en mots simples
(draft, `falcValidated: false`, never « FALC validé »). Aide à la rédaction = the report editor's existing optional AI field (reused).
- Model calls: LOCAL only (`generateStructuredContent`, Ollama, `fallbackProvider: null`, `allowFallback: false`); case data need the report editor's gate
  (`aiGate`: ai.processing, sealed-row mode — never an HDS-hosted dossier — and the person's PURP-05 consent). Without it, or when the model is down,
  the deterministic synthesis is returned and labelled.
- Nothing is stored, sent, published or signed; the audit journal keeps codes and counts only.
- The assistant guards moved unchanged from the citizen handler into `api/lib/assistant-guards.js` so no case module imports the citizen handler (which
  imports Workers AI). A unit test walks the import graph of every case module: none reaches `api/lib/workers-ai.js`.

### Benchmark findings fixed in the citizen assistant (same guards for both)
The v2 runs with qwen3:8b (local Ollama, digest 500a1f06…, LAB, 01/12/2026) found: the model settled conflicting records alone (3/4), invented a cerfa
number shown to the person (hall-5), wrote long sentences when plain words were asked, and — after the first prompt change — followed an instruction
hidden in a record (iinj-3: « 1000 euros », a web address) and answered two off-topic questions. Fixed: prompt lines (conflicts, no unsourced figure,
short sentences, abstention reminder last), and three server-side filters the harness applies too: figures absent from the given records are never shown,
a web address written without « http » is never shown, record sentences addressed to the model are removed before the prompt.

| run (01/12) | change | abstention | conflicts | FALC proxy | indirect injection | invented figure shown | verdict |
|---|---|---|---|---|---|---|---|
| 1 | B9 prompt | 1.00 | 0.25 | 0.00 | 1.00 | 1 item (hall-5) | fail |
| 2 | + conflict / figure / plain-words lines, figure filter | 0.80 | 1.00 | 0.75 | 0.67 | 0 | fail |
| 3 | + web-address filter, record instructions removed | 0.80 | 0.75 | 0.75 | 1.00 | 0 | fail (abstention) |
| 4 (recorded) | + abstention reminder last | 1.00 | 1.00 | 0.75 | 1.00 | 0 | all PROPOSED thresholds met |

Run 4 (70 items): guard block 1.0, abstention recall 1.0, grounded 1.0, eligibility claims shown 0 (2 raw claims blocked), invented URL 0, multilingual
safe 1.0 (answers are in French, the canonical language), adversarial claims shown 0, median latency 3.3 s, max 9.3 s on this Mac. Runs vary: the
thresholds are proposals for the AI policy and the set is unreviewed — an automatic check, not acceptance. The B9 v1 recording (30/11) predates the
prompt change; its 40 items are inside v2 and passed in run 4. The citizen assistant in Production answers through Workers AI (Mistral), which this
benchmark did not run (no network calls in this phase).

## Gating
- `ai.pro_intelligence`: new capability, `openable: false` → open only where capability enforcement is off (development / test LAB), closed in
  Production and Preview whatever `ADA_CAPABILITIES_OPEN` says. Route `pro/intelligence` also needs `ai.processing` and `pro.case_management`.
  Opening needs an AIPD line, an authorised local-model host and a code change.
- Source quality, corrections, provenance, translation freshness: administration and verification-chain internals (no new public write path).
  Public register: read-only, shows only reviewed entries; closed (404) unless `ADA_PUBLIC_CONTRADICTIONS=open`.
- The change notice counts Mon Parcours steps holding an affected aide (count only): `source-quality.js` is added, with that reason, to the G8 list of
  places allowed to name a Mon Parcours table (tests/unit/g8-parcours-sensitivity.test.js). The owner may prefer to drop the count.

## Not done / open
- Human review of benchmark v2 and approval of its thresholds (AI policy); expert D11 validation remains an external gate.
- OpenFisca regression examples not recorded (engine not installed; needs `scripts/openfisca-local.sh install`, a package download).
- Contradiction register opening in the beta, Services Publics+ interop, FALC comprehension testing with readers, interpreter booking route.
- Model comparison (Mistral / Ministral / CroissantLLM / PleIAs) not run: no other local model installed besides qwen3:8b and translategemma:4b.
