# Pré-analyse D11 — RSA (revenu de solidarité active) (`rsa`)

> **Pré-analyse automatique — ne vaut pas validation.** Document produit par `scripts/d11-prereview.mjs` (outil automatique, pas une personne). Il prépare la relecture ; il ne décide rien et ne modifie aucun statut. Seule une personne qualifiée nommée peut valider une règle, par le formulaire D11 (`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md`, `node scripts/d11-review.mjs apply <formulaire> --write`). L'organisme compétent décide toujours de la demande.

- Statut dans le registre : **OWNER_VALIDATED** (relu par le responsable du traitement ; pas une validation d'expert)
- Date de référence de la pré-analyse : 09/12/2026 — sources officielles non relues par la pré-analyse (« non vérifié »)
- Registre analysé : `data/rules/rights-rules.v1.json` (SHA-256 `c4def1298ff75258…`)
- Points détectés : 0 BLOQUANT · 13 À VÉRIFIER · 7 INFO

## Résumé en français simple

Cette fiche décrit les conditions publiées pour « RSA (revenu de solidarité active) », telles qu'ADA les a lues sur les pages officielles citées ci-dessous. Elle compte 6 conditions : âge, résidence, ressources, nationalité / titre de séjour, activité, activité (jeunes actifs). L'organisme qui décide : Caf (MSA pour les exploitants agricoles), sur dossier ; département. ADA ne dit jamais si une personne a droit à l'aide : elle indique ce qu'il faut vérifier, et l'organisme décide.

## Sources citées

| Identifiant | Adresse | Date propre enregistrée | Consultée le (registre) | Dernière relecture automatique |
|---|---|---|---|---|
| solidarites.gouv.fr | https://solidarites.gouv.fr/revalorisation-annuelle-des-prestations-sociales-au-1er-avril-2026 | 31/03/2026 | 22/11/2026 | non vérifié |
| LEGIARTI000021642861 | https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000021642861 | en vigueur depuis le 01/01/2010 | 22/11/2026 | non vérifié |
| LEGIARTI000031087746 | https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031087746 | en vigueur depuis le 01/01/2016 | 22/11/2026 | non vérifié |
| LEGIARTI000031087751 | https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031087751 | en vigueur depuis le 01/01/2016 | 22/11/2026 | non vérifié |
| LEGIARTI000033516276 | https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033516276 | en vigueur depuis le 01/01/2017 | 22/11/2026 | non vérifié |
| LEGIARTI000038833721 | https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000038833721 | en vigueur depuis le 01/09/2019 | 22/11/2026 | non vérifié |
| F15553 | https://www.service-public.gouv.fr/particuliers/vosdroits/F15553 | 01/04/2026 | 22/11/2026 | non vérifié |
| F19778 | https://www.service-public.gouv.fr/particuliers/vosdroits/F19778 | 01/04/2026 | 22/11/2026 | non vérifié |
| F286 | https://www.service-public.gouv.fr/particuliers/vosdroits/F286 | 01/04/2026 | 22/11/2026 | non vérifié |

## Conditions

### âge (`age`)

- Texte du registre : au moins 25 ans (F19778 ; CASF L262-4 1° : « plus de vingt-cinq ans ») ; moins de 25 ans : voie générale si la personne assume la charge d'un enfant né ou à naître (CASF L262-4 1°, F15553), ou RSA jeune actif de 18 à 25 ans avec condition d'activité (CASF L262-7-1, F286)
- Source : F19778 — https://www.service-public.gouv.fr/particuliers/vosdroits/F19778 — date propre 01/04/2026 — lue le 22/11/2026
- Seuils / montants : 25
- Lecture machine : `ageAtLeast` (écrite par l'équipe ADA, jamais utilisée pour le public tant que la règle n'est pas validée par une personne experte)

### résidence (`residence`)

- Texte du registre : résider en France de manière stable et effective
- Source : F19778 — https://www.service-public.gouv.fr/particuliers/vosdroits/F19778 — date propre 01/04/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### ressources (`resources`)

- Texte du registre : ressources de l'ensemble du foyer (CASF L262-3) : Caf, moyenne mensuelle des ressources des 3 mois précédant la demande ; MSA, trimestre précédant celui du versement ; déclaration trimestrielle préremplie : mois M-2 à M-4 (F19778) — barème non reproduit, jamais lu par ADA
- Source : F19778 — https://www.service-public.gouv.fr/particuliers/vosdroits/F19778 — date propre 01/04/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### nationalité / titre de séjour (`nationality`)

- Texte du registre : être français, ou titulaire depuis au moins 5 ans d'un titre de séjour autorisant à travailler (CASF L262-4 2°) ; sans condition de durée : réfugiés, protection subsidiaire, apatrides, carte de résident ou titre conférant des droits équivalents ; personne ayant droit à la majoration pour isolement (CASF L262-9) : régularité du séjour (CSS L512-2) ; UE : droit au séjour et au moins 3 mois de présence, ou cas d'activité listés (F19778) — titre de séjour et nationalité ne sont jamais lus par ADA
- Source : F19778 — https://www.service-public.gouv.fr/particuliers/vosdroits/F19778 — date propre 01/04/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### activité (`activity`)

- Texte du registre : élèves, étudiants et stagiaires non rémunérés exclus ; congé parental, sabbatique, sans solde ou disponibilité exclus — ces deux exclusions ne s'appliquent pas à la personne ayant droit à la majoration pour isolement (parent isolé, femme isolée enceinte : CASF L262-4 3° et 4°, L262-9) ; F19778 ne cite cette exception que pour les études
- Source : F19778 — https://www.service-public.gouv.fr/particuliers/vosdroits/F19778 — date propre 01/04/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### activité (jeunes actifs) (`activity_young`)

- Texte du registre : RSA jeune actif (CASF L262-7-1 : « dix-huit ans au moins et vingt-cinq ans au plus ») : activité d'au moins 3 214 heures (F286 : 2 ans à temps plein) au cours des 3 ans précédant la demande (CASF D262-25-1) ; une personne de moins de 25 ans qui assume la charge d'un enfant né ou à naître relève de la voie générale (CASF L262-4 1°), sans cette condition d'activité — F286 l'écrit « sauf si vous êtes parent isolé »
- Source : F286 — https://www.service-public.gouv.fr/particuliers/vosdroits/F286 — date propre 01/04/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

## Base légale citée

- CASF L262-2 à L262-12
- CASF L262-27 à L262-39
- CASF R262-32 à R262-42
- CASF R262-43 à R262-49
- CASF L262-45 à L262-49
- CASF D262-25-1 à D262-25-4 (RSA jeune actif)
- Décret n°2025-293 du 29 mars 2025

## Points détectés

### BLOQUANT (0)

- aucun

### À VÉRIFIER (13)

- `AMBIGUITE_OUVERTE` — ambiguïté 1 (décision prudente du responsable, pas d'un expert) : Bornes d'âge du RSA jeune actif : F286 dit « 18 à 25 ans » puis « 16 à 25 ans » (« 16 à 24 ans » pour les étrangers relevant de la MSA), N19775 dit « 18 à 24 ans » ; CASF L262-7-1 (en vigueur depuis le 01/01/2010, relu le 22/11/2026) dit « dix-huit ans au moins et vingt-cinq ans au plus » : le texte du code prévaut-il, et les 16-17 ans ne relèvent-ils que de la voie « charge d'un enfant né ou à naître » (CASF L262-4 1°) ?
- `AMBIGUITE_OUVERTE` — ambiguïté 2 (décision prudente du responsable, pas d'un expert) : Montant forfaitaire 651,69 € (personne seule) : en vigueur au 1er avril 2026 selon solidarites.gouv.fr (publication du 31/03/2026), revalorisé chaque 1er avril (CASF L262-3) ; F19778 ne le date pas — montant de calcul, jamais un montant dû, jamais utilisé par ADA
- `AMBIGUITE_OUVERTE` — ambiguïté 3 (décision prudente du responsable, pas d'un expert) : Âge exact de 25 ans : F19778 dit « au moins 25 ans », CASF L262-4 1° dit « plus de vingt-cinq ans » : 25 ans révolus suffisent-ils (lecture actuelle : oui, selon F19778) ?
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://solidarites.gouv.fr/revalorisation-annuelle-des-prestations-sociales-au-1er-avril-2026
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000021642861
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031087746
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031087751
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033516276
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000038833721
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.service-public.gouv.fr/particuliers/vosdroits/F15553
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.service-public.gouv.fr/particuliers/vosdroits/F19778
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.service-public.gouv.fr/particuliers/vosdroits/F286
- `SOURCES_CONTRADICTOIRES` — « activity_young » : F286 « Un jeune de 18 à 25 ans » / F286 « âgé de 16 à 25 ans » / N19775 « aux jeunes actifs de 18 à 24 ans »

### INFO (7)

- `ALSACE_MOSELLE` — aucune mention Alsace-Moselle / Collectivité européenne d'Alsace : l'absence de mention dans la source lue ne prouve pas l'absence d'exception locale
- `CONDITION_NON_LISIBLE` — condition « activity » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « activity_young » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « nationality » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « residence » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `CONDITION_NON_LISIBLE` — condition « resources » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
- `STATUT` — statut OWNER_VALIDATED : aucune validation par une personne experte nommée ; cette pré-analyse ne change pas le statut

## Avis de l’expert

> Pré-analyse automatique — ne vaut pas validation. Ce cadre est à remplir à la main par la personne qualifiée nommée. L'avis ne prend effet que s'il est reporté dans le formulaire D11 et appliqué par `scripts/d11-review.mjs` ; une signature d'IA ou de système y est refusée.

- Nom et prénom : ____________________
- Qualification / fonction : ____________________
- Date : ____________________
- Avis par condition (accord / correction / refus) : ____________________
- Décision sur chaque ambiguïté : ____________________
- Signature : ____________________
