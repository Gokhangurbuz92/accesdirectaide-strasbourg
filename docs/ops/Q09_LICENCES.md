# Q09 — licence inventory and terms (B16, 30/11/2026)

Engineering inventory, **not a legal opinion**. It refreshes the 12/11 handover draft (`CONTROL/master/handover/LICENCE_INVENTORY.md`) and the C9 review
(17/11) on `7ed844fb`. Data and service pages were read on **30/11/2026** (URL in each row). The product's own code is « all rights reserved »
(`COPYRIGHT.md`, owner decision C9 of 17/11/2026); versions before that commit carried an MIT file and keep it for whoever obtained them.

## 1. npm dependencies — `node scripts/licence-inventory.mjs --dev --notices`

| Tree | Packages | Licences | Needs a person |
|---|---|---|---|
| Production (`npm ls --omit=dev`, what the functions and the browser bundle can contain) — `docs/reports/licences-production.json` | 578 | MIT 406, Apache-2.0 120, ISC 24, BSD-2 13, BSD-3 4, (MIT AND Zlib) 2, 0BSD 2, BlueOak-1.0.0 1, MIT AND ISC 1, MPL-2.0 1, 3 dual licences (elected, below), own workspace 1 | **`@vercel/analytics` 1.6.1 — MPL-2.0** |
| Build / test only (never shipped) — `docs/reports/licences-dev.json` | 523 | MIT 429, Apache-2.0 35, ISC 24, BSD 18, BlueOak 6, MIT-0 2, CC0 2, MPL-2.0 2, FSL-1.1-MIT 2, LGPL-3.0 1, CC-BY-4.0 1, Python-2.0 1 | none blocking: tools are used, not distributed (see § 4) |

**Dual-licence elections recorded in the tool** (`ELECTIONS` in `scripts/licence-inventory.mjs`): `jszip` → **MIT** (offered: MIT OR GPL-3.0-or-later),
`dompurify` → **Apache-2.0** (MPL-2.0 OR Apache-2.0), `rgbcolor` → **MIT** (MIT OR a custom « feel free » note). No strong-copyleft obligation remains in
the production tree once these are recorded.

**Fixed today:**
- **Third-party notices shipped with the site.** The browser bundle redistributes MIT / BSD / ISC / Apache code whose licences require the copyright
  and licence notice to accompany copies; nothing carried them. `public/licences-tiers.txt` (served at `/licences-tiers.txt`) now lists every production
  package with its licence and prints each distinct licence text once (577 packages, 243 texts; 31 packages publish no licence file in their npm
  package — their repository URL is given). Guarded by `tests/unit/b16-third-party-notices.test.js` (every non-dev lockfile package listed, elections
  stated, no local path). `NOTICE.md` at the root points to it.
- The tool now flags **MPL** (it missed `@vercel/analytics` before), skips **extraneous** local packages (a stray `@img/sharp-wasm32`, LGPL, was counted
  as production on 06/11 — it is not in the lockfile), and reports the dev tree.
- **Regenerate at every release** (`--notices`): the file reflects the installed tree.

## 2. Fonts, icons, images, audio, video

| Asset | Licence | Attribution | Status |
|---|---|---|---|
| Inter 4.001 (`public/fonts/Inter-*.woff2`) | SIL OFL 1.1 | full text `public/fonts/LICENSE.txt` (upstream v4.1 file, byte-identical, C9) | OK |
| Icons: `lucide-react` 0.475 | ISC | in `/licences-tiers.txt` | OK |
| UI primitives: Radix UI | MIT | in `/licences-tiers.txt` | OK |
| Map: Leaflet (BSD-2-Clause) + OpenStreetMap tiles | Leaflet BSD-2; OSM data **ODbL** | OSM policy (read 30/11, https://operations.osmfoundation.org/policies/tiles/, https://www.openstreetmap.org/copyright): « © OpenStreetMap contributors » visible on the map, make clear the data is under ODbL, valid Referer, no bulk download / offline, no SLA | attribution present (`map.provider_notice`); **heavy-use risk**: the policy may block access without notice — a self-hosted or paid tile provider is an owner decision if traffic grows |
| FALC audio (`public/audio/falc/*.m4a`) | voice Piper « fr_FR-siwis-medium », SIWIS database CC BY 4.0 (checked 23/11, `src/content/falc/falcAudio.js`) | shown under every player | OK; Piper (GPL-3.0) is a build tool, not shipped |
| Brand logos (`public/brand`, `public/assets/branding`, `logo.svg`, `favicon.svg`, `og-*`), hero image and video (`public/hero`) | the publisher's own works per the repository; **origin of the hero video/image and logo drafts is not recorded** (added in the first commit 66f3040, 29/10/2026) | — | **owner to confirm** they were created by or for the publisher (or under which licence) |
| PWA icons (`public/icons`) | generated from the logo by `scripts/pwa-icons.mjs` | — | follows the logo |

## 3. Data sources

| Source | Licence (read 30/11/2026) | What the licence asks | In the product |
|---|---|---|---|
| Service-Public.fr fiches, Annuaire de l'administration (DILA) | Licence Ouverte 2.0 (Etalab) | source (licensor name) + date of last update; no implied endorsement | source + date on each fiche; « aucune caution » in the legal notice |
| SIRENE — API Recherche d'entreprises (INSEE / DINUM) | LO 2.0 (data.gouv.fr dataservice page footer); rate limit « 7 appels / seconde » (https://www.data.gouv.fr/dataservices/api-recherche-dentreprises) | **for SIRENE specifically: the URL www.insee.fr + the date of last update** (LO 2.0 text, https://github.com/etalab/licence-ouverte/blob/master/LO.md) | date shown on each structure; **fixed today**: the sources page now names « répertoire SIRENE de l'Insee, www.insee.fr » |
| FINESS+ (Agence du numérique en santé) | « Licence Ouverte / Open Licence version 2.0 » (https://www.data.gouv.fr/datasets/finess-structures-1, updated 30/11/2026) | source + date | source + date per record |
| data·inclusion (GIP de l'inclusion) | « Licence Ouverte / Open Licence version 2.0 » (https://www.data.gouv.fr/datasets/referentiel-de-loffre-dinsertion-sociale-et-professionnelle-data-inclusion, updated 30/11/2026) | source + date; each service attributed to its producer | `/sources` page, producer per service |
| opendata.strasbourg.eu `mediation_numerique_lieux` | « Licence Ouverte v2.0 (Etalab) », publisher Ville et Eurométropole de Strasbourg (dataset metadata API, read 30/11/2026) | source + date | weekly ingestion (`cron/ingest-structures`); strasbourg.eu **web pages** stay « authorisation-required » (`reuse.js`) — different from this open dataset |
| Aides-territoires | site content « licence etalab-2.0 » (https://aides-territoires.beta.gouv.fr/mentions-légales, 30/11); API page answers 401 without a key | link + date per item (owner answer 13/11) | institution-funding only, never shown as aid for individuals |
| OpenFisca-France (calculation engine, server) | AGPL-3.0, run unmodified, source linked on `/sources` | AGPL network clause applies to modified versions | OK while unmodified |
| `sources/manifest.json` | **not read by any code** | — | its « Open License 2.0 » for **caf.fr** and the other disabled hosts is **not verified** (the live reuse policy `api/_services/verification/reuse.js` is fail-closed for hosts without a recorded licence) — treat the manifest as legacy |

**Fixed today — dead licence link.** Every « Licence Ouverte » link pointed to `https://www.etalab.gouv.fr/licence-ouverte-open-licence/`, which now
answers 301 to the data.gouv.fr **home page** (checked 30/11): the attribution linked to nothing. Replaced in `src/pages/Sources.jsx`,
`src/pages/Observatoire.jsx`, `src/lib/newsSource.js`, `src/config/officialServices.generated.json`, `api/_services/verification/{sources,chain}.js`,
`api/lib/geography/COGIngestion.js`, `scripts/{postal-qpv-reference-build,build-official-services}.mjs`, `scripts/lib/datainclusion-import.mjs` by the
official page `https://www.data.gouv.fr/pages/legal/licences/etalab-2-0` (200, « Licence Ouverte 2.0 »). Rows already stored in the database
(`SourceRegistryEntry.licenceUrl`) take the new link at the next source sync.

## 4. Needs an external (legal) assessment — not decidable by engineering

1. **`@vercel/analytics` (MPL-2.0)**, unmodified, loaded only when audience measurement is switched on (ADR-022): MPL § 3.2 asks that recipients of the
   executable form be told how to get the source — `/licences-tiers.txt` gives the repository URL. Confirm that this is sufficient, or remove the package.
2. **The dual-licence elections** (§ 1): confirm and keep them recorded.
3. **Build-only tools**: `@sentry/cli` (FSL-1.1-MIT — « Functional Source License », a non-compete licence that becomes MIT after two years),
   `axe-core` (MPL-2.0), `libvips` binaries (LGPL-3.0), `caniuse-lite` data (CC-BY-4.0): used, not distributed — confirm nothing of them ends in the
   shipped bundle (the production tree says so).
4. **Brand and hero media origin** (§ 2): who made them and under which terms.
5. **OSM tiles at real traffic**: the tile policy is best effort and may block heavy use; decide a provider before growth.
6. **CAF and other hosts listed « Open License 2.0 » in `sources/manifest.json`**: not verified; either delete the manifest or verify each host.
7. The **outgoing licence of the platform's own open data** (Observatoire export, gate `export-licence`): still to choose (owner).
