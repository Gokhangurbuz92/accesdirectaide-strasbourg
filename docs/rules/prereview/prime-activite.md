# Pré-analyse D11 — Prime d'activité (`prime-activite`)

> **Pré-analyse automatique — ne vaut pas validation.** Document produit par `scripts/d11-prereview.mjs` (outil automatique, pas une personne). Il prépare la relecture ; il ne décide rien et ne modifie aucun statut. Seule une personne qualifiée nommée peut valider une règle, par le formulaire D11 (`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md`, `node scripts/d11-review.mjs apply <formulaire> --write`). L'organisme compétent décide toujours de la demande.

- Statut dans le registre : **OWNER_VALIDATED** (relu par le responsable du traitement ; pas une validation d'expert)
- Date de référence de la pré-analyse : 09/12/2026 — sources officielles relues automatiquement le 09/12/2026 (`sources-snapshot.json`)
- Registre analysé : `data/rules/rights-rules.v1.json` (SHA-256 `992bccf693e6e8a5…`)
- Points détectés : 0 BLOQUANT · 6 À VÉRIFIER · 5 INFO

## Résumé en français simple

Cette fiche décrit les conditions publiées pour « Prime d'activité », telles qu'ADA les a lues sur les pages officielles citées ci-dessous. Elle compte 4 conditions : âge, activité, résidence, nationalité / titre de séjour. L'organisme qui décide : Caf / MSA. ADA ne dit jamais si une personne a droit à l'aide : elle indique ce qu'il faut vérifier, et l'organisme décide.

## Sources citées

| Identifiant | Adresse | Date propre enregistrée | Consultée le (registre) | Dernière relecture automatique |
|---|---|---|---|---|
| legifrance.gouv.fr | https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031087746 | aucune | 09/12/2026 | HTTP 403 le 09/12/2026 |
| F2882 | https://www.service-public.gouv.fr/particuliers/vosdroits/F2882 | 01/12/2026 | 09/12/2026 | HTTP 200 le 09/12/2026 · « Vérifié le » 01/12/2026 · empreinte `d165ce25dde0` |
| F33375 | https://www.service-public.gouv.fr/particuliers/vosdroits/F33375 | 01/12/2026 | 09/12/2026 | HTTP 200 le 09/12/2026 · « Vérifié le » 01/12/2026 · empreinte `91f4bf039cb5` |

## Conditions

### âge (`age`)

- Texte du registre : 18 ans ou plus
- Source : F2882 — https://www.service-public.gouv.fr/particuliers/vosdroits/F2882 — date propre 01/12/2026 — lue le 09/12/2026
- Seuils / montants : 18
- Lecture machine : `ageAtLeast` (écrite par l'équipe ADA, jamais utilisée pour le public tant que la règle n'est pas validée par une personne experte)

### activité (`activity`)

- Texte du registre : exercer une activité professionnelle avec des revenus modestes ; travailleurs détachés exclus (F2882) ; étudiants, apprentis, stagiaires : revenu d'activité mensuel supérieur à 1 162,80 € (F33375, vérifiée le 01/12/2026, montant sans date d'effet sur la page : jamais lu par ADA), sauf personne vivant seule qui assume la charge d'un ou plusieurs enfants ; la gratification de stage n'est pas un revenu d'activité (F33375)
- Source : F2882 — https://www.service-public.gouv.fr/particuliers/vosdroits/F2882 — date propre 01/12/2026 — lue le 09/12/2026
- Seuils / montants : 1162,80
- Lecture machine : aucune — la condition reste « inconnue »

### résidence (`residence`)

- Texte du registre : résider en France de manière stable et effective
- Source : F2882 — https://www.service-public.gouv.fr/particuliers/vosdroits/F2882 — date propre 01/12/2026 — lue le 09/12/2026
- Lecture machine : aucune — la condition reste « inconnue »

### nationalité / titre de séjour (`nationality`)

- Texte du registre : UE, EEE, Suisse : droit au séjour et au moins 3 mois de résidence au moment de la demande ; hors UE : titre de séjour permettant de travailler depuis au moins 5 ans, ou parent isolé avec un enfant à charge de moins de 3 ans et un titre de séjour, ou autres cas de la fiche (F2882) — liste propre à la prime d'activité, pas identique à celle du RSA ; jamais lu par ADA
- Source : F2882 — https://www.service-public.gouv.fr/particuliers/vosdroits/F2882 — date propre 01/12/2026 — lue le 09/12/2026
- Lecture machine : aucune — la condition reste « inconnue »

## Base légale citée

- CSS L842-1 à L842-8
- CSS R842-1 à R842-5
- CSS R843-1, R843-2
- CSS R844-1 à R844-5
- CSS R845-1 à R845-3
- CSS R846-1 à R846-9
- CSS D843-1 à D843-3
- CSS L845-1 à L845-5
- CSS D846-2
- Décret n°2026-222 du 30 mars 2026

## Points détectés

### BLOQUANT (0)

- aucun

### À VÉRIFIER (6)

- `AMBIGUITE_OUVERTE` — ambiguïté 1 (décision prudente du responsable, pas d'un expert) : Montant forfaitaire 638,28 € (personne seule) : en vigueur au 1er avril 2026 selon solidarites.gouv.fr (31/03/2026) ; 957,42 € (couple, tableau de F2882) sans date d'effet sur la page — montants de calcul, jamais un montant versé, jamais utilisés par ADA
- `AMBIGUITE_OUVERTE` — ambiguïté 2 (décision prudente du responsable, pas d'un expert) : Étudiants, apprentis, stagiaires : F2882 n'en parle pas ; F33375 (vérifiée le 01/12/2026) indique un revenu d'activité mensuel supérieur à 1 162,80 € (1 144,21 € sur la version vérifiée le 01/06/2026), sans date d'effet ni mois de référence sur la page : seuil à dater avant toute lecture automatique
- `AMBIGUITE_OUVERTE` — ambiguïté 3 (décision prudente du responsable, pas d'un expert) : Âge de 18 ans exactement : F2882 (vérifiée le 01/12/2026) « Avoir 18 ans ou plus » ; F33375 (vérifiée le 01/12/2026) « Avoir plus de 18 ans » ; CSS L842-2 1° (LEGIARTI000031087615, jeu LEGI du 18/11/2026) « Etre âgé de plus de dix-huit ans » — décision du propriétaire 09/12/2026 (D-2026-12-09-07), option prudente : 18 ans exactement = à vérifier auprès de la Caf / MSA
- `CHIFFRE_ABSENT_DE_LA_SOURCE` — condition « activity » : 1162,80 introuvable(s) sur la/les page(s) relue(s) (F2882, F33375)
- `MONTANT_NON_DATE` — condition « activity » : un montant est indiqué « sans date d'effet » sur la page — à dater avant toute lecture automatique
- `SOURCE_INJOIGNABLE` — https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031087746 : HTTP 403 le 09/12/2026 (refus du site enregistré, non contourné) — à relire à la main

### INFO (5)

- `ALSACE_MOSELLE` — aucune mention Alsace-Moselle / Collectivité européenne d'Alsace : l'absence de mention dans la source lue ne prouve pas l'absence d'exception locale
- `CONDITION_NON_LISIBLE` — condition « activity » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « nationality » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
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
