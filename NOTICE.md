# Notices — Accès Direct Aide

The product's own code and texts: see [`COPYRIGHT.md`](COPYRIGHT.md) (all rights reserved since 17/11/2026; earlier versions carried an MIT file).

**Third-party software shipped with the site** keeps its own licence. The full list — name, version, licence and the licence text of every package of
the production dependency tree — is [`public/licences-tiers.txt`](public/licences-tiers.txt), served at `/licences-tiers.txt`
(regenerate: `node scripts/licence-inventory.mjs --notices`). Dual-licensed packages are used under: `jszip` MIT, `dompurify` Apache-2.0, `rgbcolor` MIT.
`@vercel/analytics` (MPL-2.0) and `@vercel/speed-insights` are no longer dependencies (R13, ADR-024); `public/licences-tiers.txt` still lists them until its next regeneration on a clean install.

**Fonts.** Inter 4.001 — © 2016 The Inter Project Authors, SIL Open Font License 1.1 ([`public/fonts/LICENSE.txt`](public/fonts/LICENSE.txt)).

**Audio.** Simplified-page audio: Piper voice « fr_FR-siwis-medium », SIWIS French Speech Synthesis Database (University of Edinburgh), CC BY 4.0.

**Maps.** © OpenStreetMap contributors — data under the Open Database License (ODbL), https://www.openstreetmap.org/copyright.

**Public data reused** (each record shows its source and date):
- Service-Public.fr and Annuaire de l'administration (DILA), FINESS+ (Agence du numérique en santé), data·inclusion (GIP de l'inclusion),
  opendata.strasbourg.eu (Ville et Eurométropole de Strasbourg), Aides-territoires — Licence Ouverte 2.0 (Etalab),
  https://www.data.gouv.fr/pages/legal/licences/etalab-2-0
- Répertoire SIRENE — Insee, www.insee.fr (Licence Ouverte 2.0), through the API Recherche d'entreprises (DINUM).
- OpenFisca-France (AGPL-3.0), run unmodified on the publisher's server: https://github.com/openfisca/openfisca-france

Reuse does not imply any endorsement by the administrations that publish these data.

Inventory and open points: [`docs/ops/Q09_LICENCES.md`](docs/ops/Q09_LICENCES.md).
