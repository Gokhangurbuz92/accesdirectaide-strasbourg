# Pré-analyse D11 — APL (aide personnalisée au logement) (`apl`)

> **Pré-analyse automatique — ne vaut pas validation.** Document produit par `scripts/d11-prereview.mjs` (outil automatique, pas une personne). Il prépare la relecture ; il ne décide rien et ne modifie aucun statut. Seule une personne qualifiée nommée peut valider une règle, par le formulaire D11 (`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md`, `node scripts/d11-review.mjs apply <formulaire> --write`). L'organisme compétent décide toujours de la demande.

- Statut dans le registre : **OWNER_VALIDATED** (relu par le responsable du traitement ; pas une validation d'expert)
- Date de référence de la pré-analyse : 09/12/2026 — sources officielles non relues par la pré-analyse (« non vérifié »)
- Registre analysé : `data/rules/rights-rules.v1.json` (SHA-256 `c4def1298ff75258…`)
- Points détectés : 0 BLOQUANT · 4 À VÉRIFIER · 7 INFO

## Résumé en français simple

Cette fiche décrit les conditions publiées pour « APL (aide personnalisée au logement) », telles qu'ADA les a lues sur les pages officielles citées ci-dessous. Elle compte 5 conditions : statut d'occupation du logement, logement, ressources, nationalité / titre de séjour, exclusions. L'organisme qui décide : Caf / MSA. ADA ne dit jamais si une personne a droit à l'aide : elle indique ce qu'il faut vérifier, et l'organisme décide.

## Sources citées

| Identifiant | Adresse | Date propre enregistrée | Consultée le (registre) | Dernière relecture automatique |
|---|---|---|---|---|
| A18981 | https://www.service-public.gouv.fr/particuliers/actualites/A18981 | 01/07/2026 | 22/11/2026 | non vérifié |
| F12006 | https://www.service-public.gouv.fr/particuliers/vosdroits/F12006 | 01/07/2026 | 22/11/2026 | non vérifié |

## Conditions

### statut d'occupation du logement (`housing.status`)

- Texte du registre : locataire ou colocataire ; sous-locataire déclaré au propriétaire, sous conditions (voir l'ambiguïté) ; résident d'un établissement conventionné (F12006)
- Source : F12006 — https://www.service-public.gouv.fr/particuliers/vosdroits/F12006 — date propre 01/07/2026 — lue le 22/11/2026
- Lecture machine : `oneOf` (écrite par l'équipe ADA, jamais utilisée pour le public tant que la règle n'est pas validée par une personne experte)

### logement (`housing`)

- Texte du registre : résidence principale, logement décent et conventionné (« Votre propriétaire doit vous l'indiquer » ; la plupart des logements HLM le sont), en France (F12006) — APL seulement, pas l'ALS ni l'ALF
- Source : F12006 — https://www.service-public.gouv.fr/particuliers/vosdroits/F12006 — date propre 01/07/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### ressources (`resources`)

- Texte du registre : ressources des 12 derniers mois, actualisées tous les 3 mois ; patrimoine pris en compte au-delà de 30 000 € (barème : arrêté du 27 septembre 2019, non reproduit sur la page)
- Source : F12006 — https://www.service-public.gouv.fr/particuliers/vosdroits/F12006 — date propre 01/07/2026 — lue le 22/11/2026
- Seuils / montants : 30000
- Lecture machine : aucune — la condition reste « inconnue »

### nationalité / titre de séjour (`nationality`)

- Texte du registre : étrangers : titre de séjour en cours de validité ; étudiants hors UE, EEE ou Suisse, depuis le 1er juillet 2026 : seulement avec une bourse sur critères sociaux, une activité professionnelle ou un contrat d'apprentissage / de professionnalisation (F12006) ; restent couverts les étudiants réfugiés, apatrides et les conjoints d'étudiants extracommunautaires (actualité Service-Public A18981 du 01/07/2026, décret n° 2026-552 du 27 juin 2026)
- Source : F12006 — https://www.service-public.gouv.fr/particuliers/vosdroits/F12006 — date propre 01/07/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »
- Partie datée : en vigueur depuis le 01/07/2026 — étudiants ressortissants d'un pays hors UE, EEE ou Suisse avec un titre de séjour délivré pour les études : règle particulière en vigueur depuis le 1er juillet 2026 (conditions détaillées sur la fiche)

### exclusions (`exclusion`)

- Texte du registre : pas d'aide si le propriétaire est un ascendant ou un descendant de vous-même, de votre conjoint ou partenaire de Pacs ; autres cas : détention de parts de propriété ou d'usufruit du logement (F12006)
- Source : F12006 — https://www.service-public.gouv.fr/particuliers/vosdroits/F12006 — date propre 01/07/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

## Base légale citée

- CCH R831-1 à R831-3
- CCH R832-23 à D832-28
- CCH R822-3 à R822-17
- CCH D832-1 à D832-4
- CCH R822-23 à R822-25
- CCH R823-1 à D823-9
- CCH R823-10 à D823-15
- Arrêté du 27 septembre 2019

## Points détectés

### BLOQUANT (0)

- aucun

### À VÉRIFIER (4)

- `AMBIGUITE_OUVERTE` — ambiguïté 1 (décision prudente du responsable, pas d'un expert) : Sous-location : le texte principal de F12006 (vérifiée le 01/07/2026) dit « à condition d'avoir moins de 30 ans » (ou d'être hébergé chez un accueillant familial) ; la question-réponse et l'infographie disent « moins de 30 ans ou plus de 60 ans ou être en situation de handicap » (règles non applicables à la sous-location de l'intégralité du logement) : texte réglementaire du CCH à identifier ; ADA ne lit jamais la sous-location
- `AMBIGUITE_OUVERTE` — ambiguïté 2 (décision prudente du responsable, pas d'un expert) : Plafonds non publiés sur la page
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.service-public.gouv.fr/particuliers/actualites/A18981
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.service-public.gouv.fr/particuliers/vosdroits/F12006

### INFO (7)

- `ALSACE_MOSELLE` — aucune mention Alsace-Moselle / Collectivité européenne d'Alsace : l'absence de mention dans la source lue ne prouve pas l'absence d'exception locale
- `CONDITION_NON_LISIBLE` — condition « exclusion » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « housing » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « nationality » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « resources » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `PARTIE_DATEE` — condition « nationality » : partie en vigueur depuis le 01/07/2026 (F12006)
- `STATUT` — statut OWNER_VALIDATED : aucune validation par une personne experte nommée ; cette pré-analyse ne change pas le statut

## Avis de l’expert

> Pré-analyse automatique — ne vaut pas validation. Ce cadre est à remplir à la main par la personne qualifiée nommée. L'avis ne prend effet que s'il est reporté dans le formulaire D11 et appliqué par `scripts/d11-review.mjs` ; une signature d'IA ou de système y est refusée.

- Nom et prénom : ____________________
- Qualification / fonction : ____________________
- Date : ____________________
- Avis par condition (accord / correction / refus) : ____________________
- Décision sur chaque ambiguïté : ____________________
- Signature : ____________________
