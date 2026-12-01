# R11 — UX / accessibility / real-browser review

Directive D3 §27 (UX, UI and accessibility on the rendered product), §24 (rendered states), §22 (journeys in a real browser), §37.3 (screenshots).
Independent reviewer, branch `r11-audit-ux`, base `7d2ad226` (R11 integration). Date: 01/12/2026. Findings: AUD-301 … AUD-316 in
`CONTROL/master/completion/AUDIT_2026-12-01/AUDIT_REGISTER.csv`.

> **Automated checks are not an RGAA audit.** axe-core finds only a subset of WCAG failures and cannot judge whether an alternative text, a heading, a
> label or a reading order makes sense, nor how a screen reader announces a change. This report records what a real browser and axe measured, a keyboard
> walk, and layout / language / state checks. A manual RGAA 4.1 audit with NVDA / VoiceOver remains to be done (AUD-314).

## 1. Result

- **44 screens of the seven surfaces, 6 passes each (French desktop, 320 px, 200 % zoom, Arabic RTL, German 320 px, API-down state): 44 / 44 PASS**
  on the final build (`e2e-r11/r11-surfaces.spec.mjs` in guard mode, 3.9 min).
- axe (WCAG 2.0 / 2.1 / 2.2 A + AA tags) — **before: 51 serious nodes** (`target-size`, allocation settings, French + Arabic); **after: 0 violations of any
  impact** on the 132 axe runs (fr-desktop, fr-320, ar-rtl × 44) plus the 10 case-detail tabs.
- Keyboard: on every screen the first Tab stop is the skip link and every one of the 25 stops shows a focus indicator; focus never stuck. The case
  detail's 10 tabs are each selected by keyboard. Before AUD-310 the « Organisation interne » page put the first stop inside the template wizard.
- Reflow: no horizontal scroll at 320 px, at 200 % zoom, or in German at 320 px (before: 3 screens scrolled, AUD-303).
- Arabic: `lang="ar" dir="rtl"` on every screen, no overflow; the R11 code uses logical spacing only (static scan: no `ml-/mr-/pl-/pr-/left-/right-`).
- API down (503 on every product call): 32 / 32 R11 screens explain it (before: the comparison page gave a wrong instruction, the contradiction register
  a wrong failure; the recovery-code card a false « no code », AUD-306/307/302).
- Blueprint Trust: ≈95 raw palette classes of the R11 allocation / operations / recovery / source-quality screens mapped to the tokens (AUD-304); status
  tones still raw — there is no status token yet (AUD-311).
- 10 findings fixed with regression tests (AUD-301 … 310), 6 left open (AUD-311 … 316, §5).

## 2. Environment (synthetic only — nothing in Production, no Preview)

| Item | Value |
|---|---|
| App | `vite build` of this tree, served with the REAL `api/index.js` by `e2e-r47/journeys/serve.mjs` on `127.0.0.1:4175` (never :3000) |
| Capability gate | OFF (`ADA_CAPABILITY_ENFORCEMENT` unset, development LAB) so every R11 surface is reachable — not the Production configuration |
| Database | `ada_hux_ux_test` on the test cluster `127.0.0.1:55434`, all 68 migrations (0000 → 0067) |
| Data | fictional « CDGG Conseil » pilot (`scripts/lab/seed-cdgg-conseil.mjs`); synthetic catalogue « r47q- », 1,600 places (`e2e-r47/quality/seed.mjs`); rotation members (`e2e-r47/quality/load-accounts.mjs`); R11 layer « r11ux- » written through the real API by the new `scripts/lab/r11-ux-seed.mjs`: accompaniment accepted by the person, 2 goals, tasks, contact, démarche, accompaniment agreement finalised + shared + acknowledgement requested, internal note draft, collective action, reception count, CCAS organisation template, two « Mon plan d'action » steps, a support ticket. The synthetic places' audience is stored with the real producers' shape (« Tout public »). |
| Sessions | signed with the run's random secrets (`e2e-r47/quality/mint.mjs`): citizen, the professional owning the caseload, rotated professionals / structure administrators, platform administrator (MFA passed), institution |
| Browser | Google Chrome through Playwright (`R11UX_CHANNEL=chrome`; this Playwright's bundled Chromium build is not installed on this Mac) |
| Re-run | `e2e-r11/run-lab.sh` (fresh DB, build, seeds, server, spec, stops its server, drops the DB); `R11UX_REPORT_ONLY=1` records without failing; `R11UX_SHOTS=<dir>` captures the §37.3 screenshots |

## 3. Checks per screen

1. **fr-desktop** 1280×800: axe (`wcag2a wcag2aa wcag21a wcag21aa wcag22aa`); console errors; unexpected 4xx / any 5xx; raw i18n keys; junk values
   (`undefined`, `NaN`, `Invalid Date`); one `h1`; keyboard walk (25 Tab stops: focus indicator on each, skip link first, focus not stuck); case detail: each
   tab selected by keyboard and re-checked by axe.
2. **fr-320** 320×640 (WCAG 1.4.10): no horizontal scroll, nothing off-screen; axe on the mobile layout; the first dialog / disclosure of the page
   (mobile menu, administration menu, « Écouter la page ») opened by keyboard: a dialog must take the focus, close on Escape and give the focus back; a
   disclosure must update `aria-expanded`. On these screens all three triggers are disclosures and all update `aria-expanded`; no R11 screen opens a modal
   dialog on load (the R11 code adds no dialog).
3. **zoom-200** 640×400 CSS px = 1280×800 at 200 % (WCAG 1.4.4): no horizontal scroll.
4. **ar-rtl** Arabic 1280: `lang="ar" dir="rtl"`, no overflow, no raw key, axe.
5. **de-320** German 320: no overflow, no raw key, no visible French sentence outside a `lang="fr"` fragment (proper nouns — France Travail, Mission
   Locale, Légifrance… — and synthetic data excluded).
6. **degraded** (R11 screens): every product API call answers 503 → an explanation must be shown (no crash, not left loading).

Expected answers declared in the spec, not counted as defects: 401 `/api/auth/me` for a visitor who is not a citizen (the layout asks), 403
`/api/pro/team` for a non-administrator on the dashboard (handled « administrateurs seulement », AUD-316), 404 of the closed contradiction register
(AUD-302). The per-member read limits (429) are waited out and the page reloaded (AUD-313).

## 4. Per screen (before = baseline on `7d2ad226`; after = final build, `6e389a63`)

« Baseline flags » are the categories the baseline run raised; some were harness noise fixed in the harness, not in the product: `de untranslated`
(proper nouns, since excluded), `raw keys` (`tout_public`, a code of the shared synthetic catalogue — real data hold « Tout public »), `api 4xx` on the
institution (the citizen probe) and on the dashboard (AUD-316). The product defects are AUD-301 … 310. The skip-link-first check was added after the
baseline (it found AUD-310).

| Screen | Path | axe before (serious+critical / all) | axe after | Keyboard (stops · no ring · skip link first) | Dialog / disclosure | 320 px | 200 % | Arabic RTL | German 320 | Degraded (API 503) | Baseline flags (before fixes) | Left open |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| public-home | `/` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | — | none |
| public-par-ou-commencer | `/par-ou-commencer` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | — | none |
| public-structures | `/structures` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | de untranslated | none |
| public-structures-comparer | `/structures/comparer?ids=r47q-str-0004,r47q-str-0008` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | api 4xx; raw keys; ar raw keys; de raw keys; degraded | none |
| public-structure-detail | `/structures/r47q-structure-4` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | raw keys; ar raw keys; de raw keys | none |
| public-aides | `/aides` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | — | none |
| public-droits | `/droits` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | — | none |
| public-contradictions | `/registre-des-contradictions` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | api 4xx | none |
| public-observatoire | `/observatoire` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | — | none |
| public-accessibilite | `/accessibilite` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | — | none |
| public-booking | `/rdv/cdgg-conseil/booking` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | — | none |
| citizen-dashboard | `/compte` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | — | none |
| citizen-rendez-vous | `/compte/rendez-vous` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | — | none |
| citizen-accompagnements | `/compte/accompagnements` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | 320; de 320 | none |
| citizen-documents | `/compte/documents-accompagnement` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | — | none |
| citizen-proches | `/compte/proches` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | — | none |
| citizen-code-passage | `/compte/code-passage` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | — | none |
| citizen-parcours | `/compte/parcours` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | — | none |
| citizen-orientations | `/compte/orientations` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | — | none |
| pro-dashboard | `/pro/dashboard` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | api 4xx; de untranslated | none |
| pro-dossiers | `/pro/dossiers` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-case-detail | `/pro/dossiers/<id>` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | 320; de untranslated | none |
| pro-taches | `/pro/taches` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-documents | `/pro/dossiers/documents` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de 320; de untranslated | none |
| pro-document-print | `/pro/dossiers/documents/<id>/imprimer` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | h1 count 0; de untranslated | none |
| pro-trames | `/pro/dossiers/trames` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-agenda | `/pro/rdv/agenda` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-rdv-services | `/pro/rdv/services` | target-size×51 / 2 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | fr-desktop axe target-size (21) .align-top.border-t; ar axe target-size .align-top.border-t; de untranslated | none |
| pro-appointment-detail | `/pro/appointments/r11ux-appt-f1` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-pilotage | `/pro/pilotage` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-organisation | `/pro/organisation` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-espace-de-travail | `/pro/espace-de-travail` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-accueil | `/pro/accueil` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-actions-collectives | `/pro/actions-collectives` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-reunions | `/pro/reunions` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-ressources | `/pro/ressources` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| pro-annuaire | `/pro/annuaire` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | raw keys; ar raw keys; de raw keys; de untranslated | none |
| pro-orientations | `/pro/orientations` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | de untranslated | none |
| admin-dashboard | `/admin/dashboard` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu d'administration: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | — | none |
| admin-observability | `/admin/observability` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu d'administration: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | — | none |
| admin-support | `/admin/support` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu d'administration: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | — | none |
| admin-sources | `/admin/sources` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Ouvrir le menu d'administration: disclosure, aria-expanded=true | ok | ok | rtl | ok | explained | de untranslated | none |
| admin-parametres | `/admin/parametres` | 0 / 0 rules | 0 / 0 rules | 24 · 0 · yes | Ouvrir le menu d'administration: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | degraded | none |
| institution | `/institution` | 0 / 0 rules | 0 / 0 rules | 25 · 0 · yes | Écouter la page: disclosure, aria-expanded=true | ok | ok | rtl | ok | n/a | api 4xx | none |

## 5. Findings

| Id | Severity | Screen(s) | Finding | Status |
|---|---|---|---|---|
| AUD-301 | medium | /structures/comparer | Record-page rewrite answered 404 « Page introuvable » (noindex) for an R11 application page | fixed `6fa70cce` |
| AUD-302 | low | /registre-des-contradictions | Closed register (owner decision) shown as « n'a pas pu être chargé » after ~7 s of retries | fixed `6fa70cce` |
| AUD-303 | medium | /compte/accompagnements, case detail, documents list | Horizontal scroll at 320 px (selects sized to a sentence / an e-mail) | fixed `6fa70cce` |
| AUD-304 | low | allocation, ops overview, recovery codes, source quality, case detail | Raw palette classes instead of Blueprint Trust tokens | fixed `6fa70cce` (status tones: AUD-311) |
| AUD-305 | medium | /pro/rdv/services | Team-matrix checkboxes and inputs under 24 px (WCAG 2.5.8, axe serious) | fixed `6fa70cce` |
| AUD-306 | medium | /admin/parametres › Sécurité | Failed read of recovery-code state said « Aucun code de secours » | fixed `6fa70cce` |
| AUD-307 | low | /structures/comparer | API failure shown as « choisissez au moins deux lieux » | fixed `6fa70cce` |
| AUD-308 | low | document print view | No h1 while loading / on error | fixed `6fa70cce` |
| AUD-309 | low | /pro/annuaire | Producers' French texts without `lang="fr"` (WCAG 3.1.2) | fixed `6fa70cce` |
| AUD-310 | medium | /pro/organisation | Wizard took the focus on page load: skip link and navigation skipped | fixed `6e389a63` |
| AUD-311 | low | R11 allocation / ops / source quality | No status tokens in Blueprint Trust; amber / emerald / sky still raw | open (design-system decision) |
| AUD-312 | low | /pro/dashboard | « Mon bureau du jour » above the page h1; counters repeated | open (layout choice) |
| AUD-313 | medium | professional console | Per-member read limits reached when several R11 screens open within a minute | open (measure real navigation) |
| AUD-314 | medium | all | No manual RGAA / screen-reader audit yet | open |
| AUD-315 | low | mobile, all surfaces | Floating « Masquer l'écran » / assistant buttons cover text at 390 px (pre-existing) | open |
| AUD-316 | low | /pro/dashboard | `/api/pro/team` requested by non-administrators (403 each load) | open |

Regression tests: `tests/unit/r11-ux-a11y-review.test.jsx` (27 tests; AUD-310's fails without its fix) and the browser spec itself.

## 6. Screenshots (D3 §37.3)

51 real screenshots (desktop 1440 and mobile 390 for 22 screens, Arabic RTL ×4 at 1280, FALC ×3) in
`STRASBOURG_FULL_PRODUCT_PLAN/CONTROL/master/completion/FINAL_ACCEPTANCE_2026-12-01/screenshots/` with `INDEX.md`. Synthetic LAB data only.

## 7. Limits

- Capability gate OFF: the screens are reviewed as a development LAB shows them; in Production closed functions show their « pas encore ouverte » state.
- Chrome only (no Firefox / Safari / mobile WebKit); no real device; reduced motion forced on; forced colours and high-contrast / dark display modes are
  covered by the existing `e2e-a11y` CI slice, not re-run here.
- Six languages are covered by `scripts/i18n-check.mjs` (keys) — this review rendered French, Arabic and German only.
- Synthetic volumes; no timing / performance measurement (functional reviewer's scope).
