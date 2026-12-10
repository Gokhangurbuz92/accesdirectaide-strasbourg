# ADR 024: First-party, cookieless, aggregate audience measurement (supersedes ADR-022)

## Status
**Proposed** (A18, owner decision 09/12/2026). Supersedes `docs/ADR-022-audience-measurement.md` (the « Vercel Web Analytics behind
`VITE_AUDIENCE_MEASUREMENT` » option). Engineering is in place and **closed**. Opening needs: the owner-signed AIPD extension (capability
`public.audience_measurement` has `aipd: 'out'`), the updated privacy notice / cookie page (owner-approved text: today they describe the old
provider when the flag is on), migration 0073 applied, then `ADA_CAPABILITIES_OPEN` (+ the `audience` surface during the beta) and the build flag.

## Context
The site serves people looking for social rights: a visited page can itself be sensitive. The CNIL exempts audience-measurement trackers from consent
only if they are strictly limited to measuring the audience of the site for its publisher: aggregate statistics, no cross-site tracking, no combination
with other processing, no data passed to third parties for their own purposes, limited retention (data at most 25 months), information and objection.
A third-party analytics service needs that assessment per provider; a first-party aggregate counter can be built to meet it by construction.

## Decision
1. **No third-party script.** `src/App.jsx` no longer mounts Vercel Web Analytics / Speed Insights (dependencies kept, unused; the `track()` calls left
   in three pages are no-ops without the script and should be removed in a later clean-up).
2. **Browser** (`src/components/navigation/AudienceHit.jsx`, `src/lib/audienceMeasurement.js`): on each route change, `POST /api/public/hit` with
   `{ p: <route template>, l: <UI language> }` — e.g. `/aides/:slug`, never an id, slug, query string or fragment. Nothing is sent when the build flag
   is off (`VITE_AUDIENCE_MEASUREMENT=on`, default off, never in mock mode; R13 10/12/2026: no longer forced off by the beta flag — the browser also waits for `/api/status` `features.audienceMeasurement`, i.e. capability + `audience` surface), on `/compte`, `/pro`, `/admin`, `/institution`, `/partage`,
   `/share`, `/passport` (and `/passeport-social`, `/r`, `/auth`, `/login`, `/appointments` token links), with Do Not Track or Global Privacy Control,
   or after the person's objection (`src/lib/audienceObjection.js`, kept on the device). `fetch(keepalive)` is used instead of `navigator.sendBeacon`:
   the API's CSRF double-submit check (byte-pinned `api/_utils/csrf.js`) needs a header that `sendBeacon` cannot set. The `__csrf` cookie is the
   site's existing strictly-necessary security cookie, never read for measurement.
3. **Server** (`api/_handlers/public/hit.js`): POST only, body ≤ 256 bytes, exactly `p` and `l`, rate-limited (`PUBLIC_AUDIENCE_HIT`, 60/min; the
   limiter's one-minute key is the only use of the address), no auth, no IP / user-agent read or logged. The path is re-reduced against the allow-list
   (`src/lib/audienceRoutes.js`, checked against the router by a test); unknown → `other`; language ∈ fr en tr ar de uk, else `other`.
4. **Storage** (migration `0073_a18_audience_daily_counter`, additive): `"AudienceDailyCounter"(day date, path varchar(120), lang varchar(5), hits int,
   PRIMARY KEY (day, path, lang))` with CHECK constraints refusing any other shape. Aggregate counters only; no identifier of any kind.
5. **Read side** (`GET /api/admin/audience[?days=][&format=csv]`): named administrator with MFA; by day / route / language; every cell and marginal
   below 5 suppressed (k ≥ 5) in JSON and CSV, secondary suppression of a marginal with a single suppressed cell, no grand total. Counts are page views,
   never persons.
6. **Gate**: capability `public.audience_measurement` (closed by default, `aipd: 'out'`) on both routes (route map → 503 `CAPABILITY_NOT_OPEN`, and in
   the handler); surface `audience` during the beta.
7. **Retention**: purge step `audienceCountersDeleted` (`AUDIENCE_COUNTER_DAYS` = 396 days ≈ 13 months, below the 25-month ceiling), decided, not
   approved — dry run until its `approvedSteps` record.

## Consequences
- Out of scope of this code: the host's own access logs (platform level) — to be described in the AIPD extension.
- Tests: `tests/unit/a18-first-party-audience.test.js`, `tests/unit/a18-audience-client.test.jsx`, `tests/integration/a18-audience-counter-db.test.js`.
