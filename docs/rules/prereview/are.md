# Pré-analyse D11 — ARE (allocation d'aide au retour à l'emploi) (`are`)

> **Pré-analyse automatique — ne vaut pas validation.** Document produit par `scripts/d11-prereview.mjs` (outil automatique, pas une personne). Il prépare la relecture ; il ne décide rien et ne modifie aucun statut. Seule une personne qualifiée nommée peut valider une règle, par le formulaire D11 (`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md`, `node scripts/d11-review.mjs apply <formulaire> --write`). L'organisme compétent décide toujours de la demande.

- Statut dans le registre : **OWNER_VALIDATED** (relu par le responsable du traitement ; pas une validation d'expert)
- Date de référence de la pré-analyse : 09/12/2026 — sources officielles non relues par la pré-analyse (« non vérifié »)
- Registre analysé : `data/rules/rights-rules.v1.json` (SHA-256 `c4def1298ff75258…`)
- Points détectés : 0 BLOQUANT · 3 À VÉRIFIER · 7 INFO

## Résumé en français simple

Cette fiche décrit les conditions publiées pour « ARE (allocation d'aide au retour à l'emploi) », telles qu'ADA les a lues sur les pages officielles citées ci-dessous. Elle compte 4 conditions : perte d'emploi, durée d'affiliation, inscription, résidence. L'organisme qui décide : France Travail. ADA ne dit jamais si une personne a droit à l'aide : elle indique ce qu'il faut vérifier, et l'organisme décide.

## Sources citées

| Identifiant | Adresse | Date propre enregistrée | Consultée le (registre) | Dernière relecture automatique |
|---|---|---|---|---|
| F38881 | https://www.service-public.gouv.fr/particuliers/vosdroits/F38881 | 23/07/2026 | 22/11/2026 | non vérifié |
| unedic.org | https://www.unedic.org/publications/impact-de-la-mesure-relative-aux-demandeurs-demploi-primo-entrants | 01/04/2026 | 22/11/2026 | non vérifié |

## Conditions

### perte d'emploi (`employment_loss`)

- Texte du registre : perte involontaire d'emploi (licenciement, rupture conventionnelle, fin de CDD, démission légitime)
- Source : F38881 — https://www.service-public.gouv.fr/particuliers/vosdroits/F38881 — date propre 23/07/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### durée d'affiliation (`affiliation`)

- Texte du registre : 6 mois (130 jours ou 910 heures) sur 24 mois (36 mois à partir de 55 ans) (F38881) ; primo-entrants (pas d'indemnisation chômage depuis plus de 20 ans) dont le contrat prend fin à compter du 1er avril 2026 : 5 mois (F38881), soit 108 jours ou 758 heures selon l'Unédic (publication du 01/04/2026)
- Source : F38881 — https://www.service-public.gouv.fr/particuliers/vosdroits/F38881 — date propre 23/07/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »
- Partie datée : en vigueur depuis le 01/04/2026 — primo-entrants inscrits à France Travail : durée d'affiliation modulable à compter du 1er avril 2026

### inscription (`registration`)

- Texte du registre : inscription à France Travail dans les 12 mois suivant la fin du contrat, période qui « peut être prolongée » dans certaines situations (par exemple congé de maladie) ; recherche active d'emploi ; aptitude physique (F38881)
- Source : F38881 — https://www.service-public.gouv.fr/particuliers/vosdroits/F38881 — date propre 23/07/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### résidence (`residence`)

- Texte du registre : résidence stable et régulière en France
- Source : F38881 — https://www.service-public.gouv.fr/particuliers/vosdroits/F38881 — date propre 23/07/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

## Base légale citée

- Code du travail L5421-1 à L5421-4
- Code du travail L5422-1 à L5422-2-2
- Code du travail L5425-1 à L5425-2
- Décrets 2019-797 et 2023-33
- Arrêté du 19 décembre 2024 (convention d'assurance chômage du 15 novembre 2024)

## Points détectés

### BLOQUANT (0)

- aucun

### À VÉRIFIER (3)

- `AMBIGUITE_OUVERTE` — ambiguïté 1 (décision prudente du responsable, pas d'un expert) : unedic.org relu le 22/11/2026 (publication du 01/04/2026) : primo-entrants = 108 jours ou 758 heures, fins de contrat à compter du 1er avril 2026 (règlement général annexé à la convention du 15 novembre 2024, art. 3 § 1er bis ; loi du 24 octobre 2025, art. 9 ; décret n° 2026-214) ; F38881 ne donne que « 5 mois » : textes de la convention et du décret non relus en direct — à confirmer
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.service-public.gouv.fr/particuliers/vosdroits/F38881
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.unedic.org/publications/impact-de-la-mesure-relative-aux-demandeurs-demploi-primo-entrants

### INFO (7)

- `ALSACE_MOSELLE` — aucune mention Alsace-Moselle / Collectivité européenne d'Alsace : l'absence de mention dans la source lue ne prouve pas l'absence d'exception locale
- `CONDITION_NON_LISIBLE` — condition « affiliation » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « employment_loss » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « registration » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « residence » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `PARTIE_DATEE` — condition « affiliation » : partie en vigueur depuis le 01/04/2026 (F38881)
- `STATUT` — statut OWNER_VALIDATED : aucune validation par une personne experte nommée ; cette pré-analyse ne change pas le statut

## Avis de l’expert

> Pré-analyse automatique — ne vaut pas validation. Ce cadre est à remplir à la main par la personne qualifiée nommée. L'avis ne prend effet que s'il est reporté dans le formulaire D11 et appliqué par `scripts/d11-review.mjs` ; une signature d'IA ou de système y est refusée.

- Nom et prénom : ____________________
- Qualification / fonction : ____________________
- Date : ____________________
- Avis par condition (accord / correction / refus) : ____________________
- Décision sur chaque ambiguïté : ____________________
- Signature : ____________________
