# e2e-a11y — accessibility checks

Two layers. Neither is an RGAA audit: they are automated and scripted checks that find regressions. They say nothing about real users and never
change the accessibility declaration (« non conforme »).

## 1. CI slice (`*.pw.mjs` here)

`playwright.a11y-ci.config.mjs`: mocked API, `vite preview` of the build, a public sample. Every finding fails the CI job.

## 2. Full sweep (`sweep/`) — `npm run a11y:sweep`

Every route of `src/pages/index.jsx` (public, `/compte/*`, `/pro/*`, `/admin/*`, `/institution`, `/partage`…) in `fr en tr ar de uk`, against the LAB
server `e2e-r47/admin/serve.mjs` (built app + real API, synthetic sessions, loopback mocks) on a **disposable** database and its own ports
(default 5196 / 5296). Never port 3000, never Production. The script stops only the server PID it started and drops its database.

Per route × language: axe-core (`wcag2a wcag2aa wcag21a wcag21aa wcag22aa`), and scripted checks mapped to RGAA 4.1.2 themes:

| Check | RGAA | Languages |
|---|---|---|
| `<title>` present, meaningful, distinct | 8.5, 8.6 | all |
| `html lang`, `dir="rtl"` for Arabic | 8.3, 8.4 | all |
| one `h1`, no skipped heading level | 9.1 | all |
| landmarks (main, banner, contentinfo, nav) | 12.6 | all |
| images: alt / decorative | 1.1, 1.2 | all |
| fields named, no placeholder-only label | 11.1, 11.2 | all |
| link purpose (no unnamed link, no ambiguous generic text) | 6.1, 6.2 | all |
| reduced motion | 13.8 | all |
| reflow 320 px, text spacing at 320 px | 10.11, 10.12 | all |
| skip link first, visible, moves focus | 12.7 | full |
| keyboard walk to the end: every interactive element reached, visible focus (outline / box-shadow), no trap | 12.8, 10.7, 12.9 | full |
| zoom 200 % (640 × 450 CSS px), text spacing at 1280 px | 10.4, 10.12 | full |
| forced colours: icon-only controls keep the system text colour | 3.2 / 10.x | full |
| result counts in a live region | 7.5 | fr |
| forms submitted empty: errors tied to their field / announced | 11.10, 11.11 | fr |

« full » languages: `SWEEP_FULL_LANGS` (default `fr,ar`; the release sweep uses all six).

```sh
npm run a11y:sweep                                            # build (all surfaces open) + every route × 6 languages
SWEEP_DIST=dist-lab/sweep SWEEP_LANGS=fr SWEEP_ONLY=/,/aides npm run a11y:sweep   # iterate on a few routes
SWEEP_FULL_LANGS=fr,en,tr,ar,de,uk SWEEP_SHOTS=/path/shots SWEEP_OUT=/path/sweep.json npm run a11y:sweep
```

Output: `SWEEP_OUT` (JSON, default `test-results/rgaa-sweep/sweep.json`) and the Markdown report `SWEEP_MD` written by `sweep/report.mjs`.
The sweep reports, it does not fail on a finding (the regression tests for fixed issues live in the CI slice and in `tests/unit`).
Needs the local PostgreSQL 17 on 127.0.0.1:55434 (as the other LAB suites) and the installed Chrome (`A11Y_CHANNEL`, default `chrome`).
The route list is read from the router (`sweep/routes.mjs`, guarded by `tests/unit/r13-a11y-sweep-routes.test.js`).
