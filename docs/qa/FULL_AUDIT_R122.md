# Full audit R12.2 (branch r122-B, base 20c5f759 = Production)

Date: 07/12/2026. Scope: wiring (API routes, frontend routes, API clients, links, capabilities), i18n / RTL, legal texts vs code, errors and states, live read-only checks of https://www.accesdirectaide.fr (plain GET, ≤ 1 request/s, no login).

Severity: CRITICAL / HIGH / MEDIUM / LOW / INFO. Status: FIXED / NEEDS_OWNER / NEEDS_LEGAL / NOT_FIXED (with reason).
Approved legal texts (src/config/legal-drafts.js: notice v21, cgu-pro v16, conditions-structures v13, cgu-citoyen v14) were NOT edited.

## Summary

| Severity | FIXED | NEEDS_LEGAL | NEEDS_OWNER | NOT_FIXED | Total |
|---|---|---|---|---|---|
| CRITICAL | 0 | 0 | 0 | 0 | 0 |
| HIGH | 2 | 0 | 0 | 0 | 2 |
| MEDIUM | 5 | 5 | 2 | 0 | 12 |
| LOW | 10 | 3 | 0 | 3 | 16 |
| INFO | 0 | 1 | 1 | 7 | 9 |
| **Total** | **17** | **9** | **3** | **10** | **39** |

No CRITICAL finding. Clean checks are listed at the end.

## A. Wiring, capabilities, live behaviour

| ID | Area | Evidence | Sev | Status |
|---|---|---|---|---|
| A-01 | Public page closed state | `src/pages/ContradictionsRegister.jsx:14-16` expected 404 for "closed"; live `GET /api/public/contradictions` answers **503 PUBLIC_BETA_RESTRICTED** (route not on the beta allowlist, `api/_utils/public-beta.js`). Live page showed « Le registre n’a pas pu être chargé. » (role=alert) after 3 requests. | MEDIUM | FIXED: a 503 PUBLIC_BETA_RESTRICTED / CAPABILITY_NOT_OPEN (via `classifyFailure` NOT_OPEN) is the « pas encore ouvert » state, no retry. Test added in `tests/unit/r11-ux-a11y-review.test.jsx`. |
| A-02 | Pro guide vs Production | `src/pages/pro/Guide.jsx` `buildClosed` listed Dossiers suivis, Sélections d’orientation, Orientations, Orientations sociales as « pas encore ouvert » unconditionally. Live: `/api/pro/social-referrals`, `/api/pro/referrals`, `/api/pro/selections`, `/api/pro/reception` answer 401 (capability gate passed), `/api/pro/cases` 503 CAPABILITY_NOT_OPEN. | MEDIUM | FIXED (minimal diff for the r122-C merge): the list derives from `modules` of GET /api/pro/me (`moduleOpen`); unknown state (public guide, older server) shows no list and no TOC entry. Test G-01 added in `tests/unit/pro-guide-2026-11-24.test.jsx`. |
| A-03 | Pro guide FAQ | `src/pages/pro/Guide.jsx` FAQ `proguide:faq.q16` asks why « Dossiers suivis » ou « Orientations » are marked « pas encore ouvert »; Orientations is served live. | LOW | NOT_FIXED: phrased as a question about the marking (true whenever marked); left untouched to ease the r122-C merge of Guide.jsx. Reword after merge. |
| A-04 | Capability state of expansions | Live `GET /api/testimonials`, `/api/stories`, `/api/employment`, `/api/events` answer 200 (capability gates passed), while `api/_utils/capabilities.js:124-143` comments say their surfaces are ones « that nothing opens » (AIPD line to sign). | MEDIUM | NEEDS_OWNER: confirm the Production opening of community.testimonials / stories / employment / events is intended and that their AIPD lines are signed; then update the comments. |
| A-05 | Citizen assistant open | Live `GET /api/status`: « L’assistant citoyen est ouvert » ⇒ surface `assistant` + `ai.citizen_assistant` open (`api/_handlers/public-status.js:96-109`), provider Cloudflare Workers AI. The audit brief said « ai.* stay closed ». | INFO | NEEDS_OWNER (confirmation only): `ai.processing`, `ai.pro_intelligence` stay closed; nothing was opened by this audit. |
| A-06 | Dead attachment link | `src/components/Messaging/ChatWindow.jsx` built `GET /api/download?id=…&token=…`; `api/_handlers/download.js:42` accepts POST only (405) and the token was put in a URL. Unreachable today (`api/_handlers/pro/messages.js:29` returns `attachments: []`). | MEDIUM | FIXED: dead block removed. |
| A-07 | Stale Base44 clients | `src/api/client.js` (`UpdateLog` → /api/update-logs, `Source` → /api/sources, `integrations.Core.InvokeLLM` → POST /api/integrations/core/invoke), `src/api/entities.js`, `src/api/integrations.js` (exported undefined Contact, AppointmentRequest, SendEmail). No route, no importer. | LOW | FIXED: removed; allowlist entry removed from `tests/unit/frontend-api-route-contract.test.js`. |
| A-08 | E-mail links | `api/lib/email-service.js:216,235` linked `/compte/rdv` (404 page). | LOW | FIXED: `/compte/rendez-vous`. |
| A-09 | favicon | `src/lib/brand-config.js:49` pointed to `/favicon.ico`; live `GET /favicon.ico` = 404 (`public/` has `favicon.svg`). | LOW | FIXED in code; live 404 NOT_FIXED (needs a `/favicon.ico` file or a `vercel.json` rewrite — deploy config, left to owner/release). |
| A-10 | Soft 404 | Live `GET /page-inexistante-xyz` = 200 text/html with `canonical` = `/` (SPA fallback); the client then renders ServiceError 404. | LOW | NOT_FIXED: needs a server-side 404 for unknown paths (middleware/vercel routing change, release scope). |
| A-11 | Dev page | `src/pages/SentryTestPage.jsx:19` calls `/api/ratelimit-test` (no route; live 503). Behind the diagnostics flag; says unavailable. | INFO | NOT_FIXED (dev only, allowed by the route-contract test). |
| A-12 | Dead file | `src/pages/pro/StorybookExplorer.jsx` mounted nowhere, refers to `/pro/storybook`. | INFO | NOT_FIXED (dead file; removal is a cleanup outside a fix diff). |
| A-13 | Uncalled routes | No frontend caller: public/interop, territory/qpv, social-referrals/receipt, pro/outlook/availability, pro/consent, pro/system-maintenance, pro/agent-discovery, pro/agent-scheduler, pro/health-check, tts, public/assistant/orient, aids, drees, search-pro, admin/validate-publication, admin/rag-health, admin/dashboard, admin/orchestrator. | INFO | NOT_FIXED: machine / partner / closed / legacy endpoints by design. |
| A-14 | Anonymous 401 noise | Every page load probes `GET /api/auth/me` → 401, logged by the browser as « Failed to load resource » on each navigation for anonymous visitors. | INFO | NOT_FIXED (by design: identity probe of every session kind; a 204 « anonymous » answer would be an API contract change). |
| A-15 | Gate check: missing generated file | `api/_handlers/version.js:42` imports `api/_utils/build-info.js` (gitignored, made by `postinstall`); missing in a worktree without `npm install` ⇒ `typecheck:strict:baseline` regression TS2307. | INFO | NOT_FIXED in code (environment): regenerated with `node scripts/generate-build-info.js`. |

## I. i18n / RTL

| ID | Area | Evidence | Sev | Status |
|---|---|---|---|---|
| I-05 | Hardcoded French | `src/pages/AuthRdvAccess.jsx:205-206` (resend verification messages literal French). | LOW | FIXED: existing keys `account:verify.mail_unavailable`, `account:verify.resent`. |
| I-06 | RTL floating buttons | `src/components/chat/ChatAssistant.jsx:301,317`, `src/components/ui/HideScreenButton.jsx:79` physical `right-*` overlapped the InstallApp card (`start-6`) in Arabic. | LOW | FIXED: logical `end-*`; stale allowlist entry removed in `tests/unit/fa-rtl-logical-spacing.test.js`. |
| I-07 | RTL chevron | `src/components/home/CategoriesSection.jsx:54` hover translate undid `.rtl-flip`. | LOW | FIXED (`rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5`). |
| I-08 | RTL spacing | SecureChat.jsx:158-159,227; VisioWindow.jsx:84; AuthRdvAccess.jsx:392; VaultRecovery.jsx:33; SuitabilityCheck.jsx:42; CompteDossiersChiffres.jsx:143; Login.jsx:49,61; Sources.jsx:57,89 — physical ml/mr/pl/border-l/rounded-t[lr]. | LOW | FIXED (logical ms/me/ps/border-s/rounded-s[se]). |
| I-09 | RTL arrows | EmptyState.jsx:68, Orientation.jsx:37, UserPassport.jsx:123, PublicBooking.jsx:612,629,772 not mirrored. | LOW | FIXED (`rtl-flip`, aria-hidden). |
| I-10 | Wrong territory examples | `src/pages/SuggestStructure.jsx` placeholders « CCAS de Lyon », 75001 Paris, 04…; locales `structures.json` `suggest.name_placeholder`. | LOW | FIXED (Strasbourg, 67000, 03…; 5 locales; exceptions file updated). |
| I-12 | Server French text unmarked | UserPassport.jsx:62, pro/Login.jsx:60, pro/RegisterPro.jsx:65,108 show the server's French message with no `lang="fr"` and no translation. | LOW | NOT_FIXED: one product decision needed (server text vs translated fallback) for all of them; SuggestStructure.jsx:149 shows the pattern. |
| I-13 | Unmounted components | HeroSection, SearchBar, QuickAccessCards, AideCard, AssistantFeatureSection, home/Hero, navigation/Breadcrumbs, features/falc/FalcToggle.tsx, organisms/AidDetailLayout, pro/StorybookExplorer, ui/pagination, ui/breadcrumb, ui/sidebar: hardcoded FR/EN and physical classes, imported only by stories. | INFO | NOT_FIXED (dead code; removal outside a fix diff). |
| I-14 | Unused keys | `scripts/i18n-check.mjs`: ~788 unused keys per target language. | INFO | NOT_FIXED (cleanup, no user impact). |

## L. Legal texts vs code

| ID | Area | Evidence | Sev | Status |
|---|---|---|---|---|
| L-01 | Privacy summary: purge | Live `/politique-confidentialite`: « … tâche automatique quotidienne … pas encore activée : rien n’est supprimé automatiquement » (`legal:privacy.retention.introDaily`, `src/pages/Confidentialite.jsx`). Notice v21 `retention.p1_v21` says the daily purge runs the 8 `approvedSteps` (`api/_services/retention-policy.js:184-221`). | HIGH | FIXED: with notice v21 in force the page shows the approved paragraph `retention.p1_v21` verbatim (existing translations); older notice ⇒ old sentence. Test `tests/unit/r122-legal-code-consistency.test.jsx`. |
| L-02 | Privacy summary: assistant | Live page: « vos questions ne sont envoyées à aucun fournisseur d’IA extérieur », « conversations … gardées 90 jours », « Ce que nous ne faisons jamais : … fournisseur d’IA extérieur ». Code: Workers AI, no conversation stored; notice v21 P19 + `retention.assistant_g14c` say the same as the code. | HIGH | FIXED: when the assistant is open in the build and the notice in force has P19, the page shows the approved P19 / retention paragraphs and hides the « never » line. |
| L-08 | Citizen terms version recorded | `api/_utils/terms-acceptance.js:25` recorded `cgu-citoyen@v7` (shared LEGAL_DRAFTS_VERSION) outside Production while the sign-up shows v14. | MEDIUM | FIXED: `latestDraftVersionOf('cgu-citoyen')` (same rule as pro-terms.js); Production path unchanged. Tests updated (`v7-legal-tombstone-copy`, `release-b-terms-phone`). |
| L-09 | docs/rgpd.md | Said purge weekly, policy not approved, appointments anonymised 730 days after creation. Code: daily 03:00 UTC (`vercel.json`), 8 approved steps, 365 days after appointment date. | MEDIUM | FIXED (doc). |
| L-07 | Cookies page | `src/pages/Cookies.jsx` listed `falc-mode-preference`, `ada_pro_prefs`, `ada_admin_prefs` (written by no code). | LOW | FIXED (names removed). |
| L-03 | 60-day withdrawal | Notice v21 `retention.content_v14` and CGU citoyen v14 `publishing.i3_v12` promise unreviewed texts are withdrawn after 60 days; no testimonial/story step in `approvedSteps`; testimonials/stories are open live (A-04). | MEDIUM | NEEDS_LEGAL (and owner: implement + approve the step, or amend the text). |
| L-04 | Mon Parcours deletion | CGU citoyen v14 `account.parcours_v10`: finished step erased after 24 months; notice v21 `retention.parcours_v20`: not yet active; no Parcours step approved. Texts contradict each other. | MEDIUM | NEEDS_LEGAL. |
| L-05 | Privacy summary retention | `legal:privacy.data.reading.securityLogs` « journaux de sécurité … gardés 365 jours » and table row « Journal d’audit 365 jours »: the audit-log step is not approved ⇒ kept without limit. Table `retentionApplied` still lists « Conversations avec l’assistant 90 jours » / « Mesures de qualité de l’IA 90 jours » though no conversation is stored. | MEDIUM | FIXED (r122-E): with notice v21 in force the page shows the approved § 4 paragraphs `retention.i10` (security logs) and `retention.assistant_g14c` (in the text and in place of the audit / conversations / AI-quality rows; existing translations). Test `tests/unit/r122-legal-code-consistency.test.jsx`. |
| L-06 | Storage not disclosed | Cookies page omits: localStorage `pro_login_via`, `ada_offline_parcours`; IndexedDB `ada-offline-parcours`, `ada-passeport-social-v1`; sessionStorage `ada_pending_verify_email`, `ada_email_unavailable`, `ada_pro_mfa_enrolment`, `ada_pending_invite`, `ada_account_lang_applied`; cookies `ada_fc_flow`, `ada_fc_idt`, `ada_pc_state`, `ada_pc_idt`, `ada_pc_handoff`, `__ada_outlook_state`. | MEDIUM | FIXED (r122-E): /cookies lists every cookie, local/session storage key, IndexedDB database and service-worker cache the code writes (also `ada_fc`, `ada_wizard_state`, `ada_share_owner_*`, `ada:terms-change-seen:*`, `ada_news_saved_v1`, `ada_news_reader_v1`, caches), all strictly necessary/functional, purposes and durations from the code, 6 languages. Inventory + source guard in `tests/unit/r122-legal-code-consistency.test.jsx`. |
| L-10 | Processor list | `legal:privacy.measurement.betaProcessors*` omits Cloudflare Workers AI, Scaleway (OpenFisca), 8x8, Scalingo, Microsoft (listed in notice v21 § 6); names « Neon, LLC (groupe Databricks) » vs notice « Neon (contrat Databricks, Inc.) ». | LOW | FIXED (r122-E): with notice v21 in force the summary shows the approved § 6 processor paragraphs, `processors.p1` and `transfers.p1` word for word (existing translations) + the existing OpenStreetMap sentence. Test `tests/unit/r122-legal-code-consistency.test.jsx`. |
| L-11 | CGU assistant | CGU citoyen `ai.*` section describes the assistant with no « when open » qualifier (true today, wrong if closed again). | LOW | FIXED (r122-E) in the /cgu summary only (« lorsque l’assistant est ouvert », 6 languages); approved CGU untouched. Test `tests/unit/r122-legal-code-consistency.test.jsx`. |
| L-12 | Draft label | Live summary legal pages show « Version projet du 4 novembre 2026 — relecture juridique en cours » (`src/config/legal-documents.js:10-17`) while notice v21 is approved. | LOW | NEEDS_LEGAL. |
| L-15 | CGU summary vs booking | `src/pages/CGU.jsx:82` `legal:terms.service.accountsOpen`: « La prise de rendez-vous n’est pas encore ouverte » while live `/api/status` says online appointment requests are open. | MEDIUM | FIXED (r122-E): accounts + appointments open in the build (`bookingOpened`) ⇒ « La demande de rendez-vous est ouverte, depuis un compte personnel. » (sentences reused from existing translations). Test `tests/unit/r122-legal-code-consistency.test.jsx`. |
| L-13 | REGISTRE_RGPD.json | Dated 2026-11-24: Vercel « crons fermés »; Coffre « S3/R2 … prévu » (Scalingo HDS active); Workers AI « prévu » (assistant open); assistant described as local Ollama. | MEDIUM | NEEDS_OWNER. |
| L-14 | Purge env | Notice v21 says 8 deletions active; true only if Production sets `GDPR_PURGE_ENABLED`, `GDPR_PURGE_POLICY_VERSION=d0212-2026-12-02-a7-365d`, `GDPR_PURGE_APPROVED_STEPS` (8 ids). Not visible to agents. | INFO | NEEDS_LEGAL / owner check (read-only env check). |

## Checked and clean

- 283 routes of `api/routes.js`: every handler file exists; no route shadowed by an earlier prefix.
- ~460 frontend `/api/...` calls reach a route with an accepted method (prefix handlers' sub-paths read by hand); all internal links (nav, footer, config, content, e-mails, sitemap, prerender) resolve to routes of `src/pages/index.jsx`, except A-08/A-12.
- `ROUTE_CAPABILITIES`: every capability name exists, every key matches a route; every capability is referenced.
- Closed capabilities in the UI: FALC generation hidden in the beta; diagnostic/assistant screens follow `SCREEN_SURFACES`; pro menu and screens follow `/api/pro/me` `modules`; reactive « pas encore ouvert » states on 503.
- i18n: `scripts/i18n-check.mjs` ok (0 missing / mismatched), hardcoded scan 0 unapproved, dynamic key families present in all 5 locales, `<html lang/dir>` switch verified live (`?lang=ar` ⇒ `dir=rtl`).
- Live: public pages 200, public APIs (aides, demarches, structures, guides, dispositifs, actualites, glossaire, taxonomy, territory/postal, public/indicators, public/observatoire, diagnostic/estimate-availability, docs/openapi.json, status) answer as the code expects; no JS console error on /, /aides, /structures besides the A-14 probe.
- Legal consistent: citizen session 7 d, lockout 15 min after 5 failures, link lifetimes, pro session 12 h, MFA enrolment 72 h, invitation 7 d, pro login 5/15 min, phone collection closed, 18+ enforced server-side, CSP connect-src limited to OSM, Scalingo HDS, EU Sentry, 8x8.

## Gate (this branch, after fixes)

See the commit message of the audit commit for the exact command results.
