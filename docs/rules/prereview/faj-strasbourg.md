# Pré-analyse D11 — FAJ — fonds d'aide aux jeunes (Eurométropole de Strasbourg) (`faj-strasbourg`)

> **Pré-analyse automatique — ne vaut pas validation.** Document produit par `scripts/d11-prereview.mjs` (outil automatique, pas une personne). Il prépare la relecture ; il ne décide rien et ne modifie aucun statut. Seule une personne qualifiée nommée peut valider une règle, par le formulaire D11 (`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md`, `node scripts/d11-review.mjs apply <formulaire> --write`). L'organisme compétent décide toujours de la demande.

- Statut dans le registre : **OWNER_VALIDATED** (relu par le responsable du traitement ; pas une validation d'expert)
- Date de référence de la pré-analyse : 09/12/2026 — sources officielles non relues par la pré-analyse (« non vérifié »)
- Registre analysé : `data/rules/rights-rules.v1.json` (SHA-256 `c4def1298ff75258…`)
- Points détectés : 0 BLOQUANT · 7 À VÉRIFIER · 3 INFO

## Résumé en français simple

Cette fiche décrit les conditions publiées pour « FAJ — fonds d'aide aux jeunes (Eurométropole de Strasbourg) », telles qu'ADA les a lues sur les pages officielles citées ci-dessous. Elle compte 3 conditions : âge, territoire, nature de l'aide. L'organisme qui décide : Eurométropole de Strasbourg (géré par la Mission locale ; demande via une Mission locale, une association ou un service social). ADA ne dit jamais si une personne a droit à l'aide : elle indique ce qu'il faut vérifier, et l'organisme décide.

## Sources citées

| Identifiant | Adresse | Date propre enregistrée | Consultée le (registre) | Dernière relecture automatique |
|---|---|---|---|---|
| strasbourg.eu | https://www.strasbourg.eu/fond-aide-jeunes | aucune | 22/11/2026 | non vérifié |
| strasbourg.eu | https://www.strasbourg.eu/fr/fond-aide-jeunes | aucune | 21/10/2026 | non vérifié |

## Conditions

### âge (`age`)

- Texte du registre : 16 à 25 ans
- Source : strasbourg.eu — https://www.strasbourg.eu/fond-aide-jeunes — date propre non indiquée — lue le 22/11/2026
- Seuils / montants : 16 ; 25
- Lecture machine : `ageBetween` (écrite par l'équipe ADA, jamais utilisée pour le public tant que la règle n'est pas validée par une personne experte)

### territoire (`territory`)

- Texte du registre : résider dans l'Eurométropole de Strasbourg (hors Eurométropole : règlement FAJ de la Collectivité européenne d'Alsace, texte non lu)
- Source : strasbourg.eu — https://www.strasbourg.eu/fond-aide-jeunes — date propre non indiquée — lue le 22/11/2026
- Lecture machine : `territoryScope` (écrite par l'équipe ADA, jamais utilisée pour le public tant que la règle n'est pas validée par une personne experte)

### nature de l'aide (`nature`)

- Texte du registre : aide ponctuelle, complémentaire des autres dispositifs ; ne constitue pas un revenu (information, pas une condition lue par ADA) ; ressources et résidence : à vérifier auprès de la Mission locale
- Source : strasbourg.eu — https://www.strasbourg.eu/fond-aide-jeunes — date propre non indiquée — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

## Base légale citée

- aucune

## Points détectés

### BLOQUANT (0)

- aucun

### À VÉRIFIER (7)

- `AMBIGUITE_OUVERTE` — ambiguïté 1 (décision prudente du responsable, pas d'un expert) : Aucun plafond de ressources, règle de nationalité, barème ni article de loi sur la page ; date de mise à jour absente ; règlement du FAJ'EMS (Eurométropole, compétence transférée en 2017, gestion Mission locale) à obtenir avec sa version et sa date
- `BASE_LEGALE_ABSENTE` — aucune base légale citée (règlement local non lu ?)
- `SEUIL_SANS_DATE_DE_SOURCE` — condition « age » : seuils / montants (16 ; 25) cités sur une page sans date propre (strasbourg.eu) ; consultée le 22/11/2026
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.strasbourg.eu/fond-aide-jeunes
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.strasbourg.eu/fr/fond-aide-jeunes
- `SOURCE_SANS_DATE` — la page ne porte pas de date propre (« Vérifié le » / publication) dans le registre : https://www.strasbourg.eu/fond-aide-jeunes (consultée le 22/11/2026)
- `SOURCE_SANS_DATE` — la page ne porte pas de date propre (« Vérifié le » / publication) dans le registre : https://www.strasbourg.eu/fr/fond-aide-jeunes (consultée le 21/10/2026)

### INFO (3)

- `ALSACE_MOSELLE` — aucune mention Alsace-Moselle / Collectivité européenne d'Alsace : l'absence de mention dans la source lue ne prouve pas l'absence d'exception locale
- `CONDITION_NON_LISIBLE` — condition « nature » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `STATUT` — statut OWNER_VALIDATED : aucune validation par une personne experte nommée ; cette pré-analyse ne change pas le statut

## Avis de l’expert

> Pré-analyse automatique — ne vaut pas validation. Ce cadre est à remplir à la main par la personne qualifiée nommée. L'avis ne prend effet que s'il est reporté dans le formulaire D11 et appliqué par `scripts/d11-review.mjs` ; une signature d'IA ou de système y est refusée.

- Nom et prénom : ____________________
- Qualification / fonction : ____________________
- Date : ____________________
- Avis par condition (accord / correction / refus) : ____________________
- Décision sur chaque ambiguïté : ____________________
- Signature : ____________________
