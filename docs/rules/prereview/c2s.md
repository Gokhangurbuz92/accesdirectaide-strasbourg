# Pré-analyse D11 — C2S (complémentaire santé solidaire) (`c2s`)

> **Pré-analyse automatique — ne vaut pas validation.** Document produit par `scripts/d11-prereview.mjs` (outil automatique, pas une personne). Il prépare la relecture ; il ne décide rien et ne modifie aucun statut. Seule une personne qualifiée nommée peut valider une règle, par le formulaire D11 (`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md`, `node scripts/d11-review.mjs apply <formulaire> --write`). L'organisme compétent décide toujours de la demande.

- Statut dans le registre : **OWNER_VALIDATED** (relu par le responsable du traitement ; pas une validation d'expert)
- Date de référence de la pré-analyse : 09/12/2026 — sources officielles non relues par la pré-analyse (« non vérifié »)
- Registre analysé : `data/rules/rights-rules.v1.json` (SHA-256 `c4def1298ff75258…`)
- Points détectés : 0 BLOQUANT · 3 À VÉRIFIER · 5 INFO

## Résumé en français simple

Cette fiche décrit les conditions publiées pour « C2S (complémentaire santé solidaire) », telles qu'ADA les a lues sur les pages officielles citées ci-dessous. Elle compte 3 conditions : résidence, ressources, attribution automatique. L'organisme qui décide : CPAM (compte ameli ou cerfa 12504). ADA ne dit jamais si une personne a droit à l'aide : elle indique ce qu'il faut vérifier, et l'organisme décide.

## Sources citées

| Identifiant | Adresse | Date propre enregistrée | Consultée le (registre) | Dernière relecture automatique |
|---|---|---|---|---|
| ameli.fr | https://www.ameli.fr/assure/droits-demarches/difficultes-acces-droits-soins/complementaire-sante/complementaire-sante-beneficiaires | 31/03/2026 | 22/11/2026 | non vérifié |
| F10027 | https://www.service-public.gouv.fr/particuliers/vosdroits/F10027 | 01/07/2026 | 22/11/2026 | non vérifié |

## Conditions

### résidence (`residence`)

- Texte du registre : Français : résider en France sans interruption depuis plus de 3 mois, ou autres situations de la fiche (activité, études…) ; étrangers : titre de séjour valide et résidence ininterrompue depuis plus de 3 mois ; situations particulières avant 3 mois (F10027)
- Source : F10027 — https://www.service-public.gouv.fr/particuliers/vosdroits/F10027 — date propre 01/07/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### ressources (`resources`)

- Texte du registre : ressources du foyer sur 12 mois (cas général : du 13e au 2e mois civil avant la demande ; Alsace-Moselle : les 12 mois précédant la demande) (F10027) ; plafonds annuels au 1er avril 2026 (ameli.fr, page du 31/03/2026 ; mêmes montants dans F10027, cas général et Alsace-Moselle) — métropole : sans participation jusqu'à 10 421 € (1 personne), 15 632 € (2), 18 758 € (3), 21 885 € (4), + 4 169 € par personne en plus ; avec participation jusqu'à 14 069 €, 21 103 €, 25 324 €, 29 544 €, + 5 628 € ; outre-mer et Mayotte : 11 599 €, 17 398 €, 20 878 €, 24 358 €, + 4 640 € / 15 659 €, 23 488 €, 28 185 €, 32 883 €, + 6 263 € ; régime local d'Alsace-Moselle : participation pouvant être réduite (ameli.fr)
- Source : F10027 — https://www.service-public.gouv.fr/particuliers/vosdroits/F10027 — date propre 01/07/2026 — lue le 22/11/2026
- Seuils / montants : 4169 ; 4640 ; 5628 ; 6263 ; 10421 ; 11599 ; 14069 ; 15632 ; 15659 ; 17398 ; 18758 ; 20878 ; 21103 ; 21885 ; 23488 ; 24358 ; 25324 ; 28185 ; 29544 ; 32883
- Lecture machine : `annualResourcesBands` (écrite par l'équipe ADA, jamais utilisée pour le public tant que la règle n'est pas validée par une personne experte)

### attribution automatique (`automatic`)

- Texte du registre : bénéficiaires du RSA : C2S gratuite automatique sauf opposition
- Source : F10027 — https://www.service-public.gouv.fr/particuliers/vosdroits/F10027 — date propre 01/07/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

## Base légale citée

- CSS L861-1 à L861-12
- CSS R861-2 à R861-10
- CSS R111-1 à R111-4
- CSS R861-16 à R861-18
- CSS D861-1 à D861-8

## Points détectés

### BLOQUANT (0)

- aucun

### À VÉRIFIER (3)

- `AMBIGUITE_OUVERTE` — ambiguïté 1 (décision prudente du responsable, pas d'un expert) : Plafonds datés « au 1er avril 2026 » par ameli.fr (page du 31/03/2026) ; F10027 (vérifiée le 01/07/2026) donne les mêmes montants sans date, sauf pour Mayotte (« à compter du 1er avril 2026 ») ; inclusion de la borne haute de la tranche « avec participation » (« compris dans la fourchette ») à confirmer ; régime local d'Alsace-Moselle : participation pouvant être réduite (montant non lu)
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.ameli.fr/assure/droits-demarches/difficultes-acces-droits-soins/complementaire-sante/complementaire-sante-beneficiaires
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.service-public.gouv.fr/particuliers/vosdroits/F10027

### INFO (5)

- `ALSACE_MOSELLE` — une particularité Alsace-Moselle est mentionnée : à confirmer par la personne experte
- `BAREME_DATE` — condition « resources » : barème en vigueur depuis le 01/04/2026, à relire au plus tard le 01/04/2027
- `CONDITION_NON_LISIBLE` — condition « automatic » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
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
