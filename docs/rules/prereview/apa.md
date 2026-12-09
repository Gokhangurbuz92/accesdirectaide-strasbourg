# Pré-analyse D11 — APA à domicile (allocation personnalisée d'autonomie) (`apa`)

> **Pré-analyse automatique — ne vaut pas validation.** Document produit par `scripts/d11-prereview.mjs` (outil automatique, pas une personne). Il prépare la relecture ; il ne décide rien et ne modifie aucun statut. Seule une personne qualifiée nommée peut valider une règle, par le formulaire D11 (`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md`, `node scripts/d11-review.mjs apply <formulaire> --write`). L'organisme compétent décide toujours de la demande.

- Statut dans le registre : **OWNER_VALIDATED** (relu par le responsable du traitement ; pas une validation d'expert)
- Date de référence de la pré-analyse : 09/12/2026 — sources officielles relues automatiquement le 09/12/2026 (`sources-snapshot.json`)
- Registre analysé : `data/rules/rights-rules.v1.json` (SHA-256 `c4def1298ff75258…`)
- Points détectés : 1 BLOQUANT · 2 À VÉRIFIER · 5 INFO

## Résumé en français simple

Cette fiche décrit les conditions publiées pour « APA à domicile (allocation personnalisée d'autonomie) », telles qu'ADA les a lues sur les pages officielles citées ci-dessous. Elle compte 4 conditions : âge, perte d'autonomie, résidence, exclusions. L'organisme qui décide : Département — dans le Bas-Rhin, la Collectivité européenne d'Alsace (adresse de la Direction de l'Autonomie non vérifiée sur alsace.eu). ADA ne dit jamais si une personne a droit à l'aide : elle indique ce qu'il faut vérifier, et l'organisme décide.

## Sources citées

| Identifiant | Adresse | Date propre enregistrée | Consultée le (registre) | Dernière relecture automatique |
|---|---|---|---|---|
| F10009 | https://www.service-public.gouv.fr/particuliers/vosdroits/F10009 | 01/06/2026 | 22/11/2026 | HTTP 200 le 09/12/2026 · « Vérifié le » 01/12/2026 · empreinte `8208f89e8378` |

## Conditions

### âge (`age`)

- Texte du registre : 60 ans ou plus
- Source : F10009 — https://www.service-public.gouv.fr/particuliers/vosdroits/F10009 — date propre 01/06/2026 — lue le 22/11/2026
- Seuils / montants : 60
- Lecture machine : `ageAtLeast` (écrite par l'équipe ADA, jamais utilisée pour le public tant que la règle n'est pas validée par une personne experte)

### perte d'autonomie (`dependency`)

- Texte du registre : perte d'autonomie GIR 1 à 4 (grille AGGIR)
- Source : F10009 — https://www.service-public.gouv.fr/particuliers/vosdroits/F10009 — date propre 01/06/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### résidence (`residence`)

- Texte du registre : à domicile : résidence stable et régulière en France ; étrangers : carte de résident ou titre de séjour ; en établissement : établissement situé en France hébergeant au moins 25 personnes âgées dépendantes, sinon APA à domicile (F10009)
- Source : F10009 — https://www.service-public.gouv.fr/particuliers/vosdroits/F10009 — date propre 01/06/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### exclusions (`exclusion`)

- Texte du registre : non cumulable notamment avec la PCH, la majoration pour aide constante d'une tierce personne, la PCRTP (choix possible entre les deux), l'allocation simple d'aide sociale, les aides des caisses de retraite et l'aide financière pour rémunérer une aide à domicile (F10009)
- Source : F10009 — https://www.service-public.gouv.fr/particuliers/vosdroits/F10009 — date propre 01/06/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

## Base légale citée

- CASF L232-1, L232-11
- CASF R232-1 à R232-9
- CASF L232-12 à L232-20
- CASF D232-9-1, D232-9-2
- CASF R232-10 à D232-11-1
- CASF L232-22 à L232-28

## Points détectés

### BLOQUANT (1)

- `SOURCE_REVISEE` — https://www.service-public.gouv.fr/particuliers/vosdroits/F10009 : page révisée — « Vérifié le » 01/12/2026 (relu le 09/12/2026) au lieu de 01/06/2026 dans le registre : relire la règle

### À VÉRIFIER (2)

- `AMBIGUITE_OUVERTE` — ambiguïté 1 (décision prudente du responsable, pas d'un expert) : Montants mensuels maximum de l'APA à domicile selon F10009 (vérifiée le 01/06/2026) : GIR 1 2 080,33 €, GIR 2 1 682,30 €, GIR 3 1 215,99 €, GIR 4 811,52 €, sans date d'effet sur la page ; la page solidarites.gouv.fr de revalorisation au 1er avril 2026 n'en donne pas ; le chiffre divergent (GIR 1 1 914,04 €) n'est pas daté — aucun montant APA n'est utilisé par ADA (information seulement) ; APA en établissement : règles différentes
- `AMBIGUITE_OUVERTE` — ambiguïté 2 (décision prudente du responsable, pas d'un expert) : Livret de la CeA de janvier 2023 : document historique, jamais une source d'autorité ; procédure 2026 de la Collectivité européenne d'Alsace non lue

### INFO (5)

- `ALSACE_MOSELLE` — aucune mention Alsace-Moselle / Collectivité européenne d'Alsace : l'absence de mention dans la source lue ne prouve pas l'absence d'exception locale
- `CONDITION_NON_LISIBLE` — condition « dependency » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « exclusion » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « residence » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `STATUT` — statut OWNER_VALIDATED : aucune validation par une personne experte nommée ; cette pré-analyse ne change pas le statut

## Avis de l’expert

> Pré-analyse automatique — ne vaut pas validation. Ce cadre est à remplir à la main par la personne qualifiée nommée. L'avis ne prend effet que s'il est reporté dans le formulaire D11 et appliqué par `scripts/d11-review.mjs` ; une signature d'IA ou de système y est refusée.

- Nom et prénom : ____________________
- Qualification / fonction : ____________________
- Date : ____________________
- Avis par condition (accord / correction / refus) : ____________________
- Décision sur chaque ambiguïté : ____________________
- Signature : ____________________
