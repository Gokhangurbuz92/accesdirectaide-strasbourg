# Pré-analyse D11 — AAH (allocation aux adultes handicapés) (`aah`)

> **Pré-analyse automatique — ne vaut pas validation.** Document produit par `scripts/d11-prereview.mjs` (outil automatique, pas une personne). Il prépare la relecture ; il ne décide rien et ne modifie aucun statut. Seule une personne qualifiée nommée peut valider une règle, par le formulaire D11 (`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md`, `node scripts/d11-review.mjs apply <formulaire> --write`). L'organisme compétent décide toujours de la demande.

- Statut dans le registre : **OWNER_VALIDATED** (relu par le responsable du traitement ; pas une validation d'expert)
- Date de référence de la pré-analyse : 09/12/2026 — sources officielles non relues par la pré-analyse (« non vérifié »)
- Registre analysé : `data/rules/rights-rules.v1.json` (SHA-256 `c4def1298ff75258…`)
- Points détectés : 0 BLOQUANT · 4 À VÉRIFIER · 5 INFO

## Résumé en français simple

Cette fiche décrit les conditions publiées pour « AAH (allocation aux adultes handicapés) », telles qu'ADA les a lues sur les pages officielles citées ci-dessous. Elle compte 4 conditions : handicap, âge, résidence, ressources. L'organisme qui décide : CDAPH de la MDPH (silence de 4 mois = rejet) ; versement Caf / MSA. ADA ne dit jamais si une personne a droit à l'aide : elle indique ce qu'il faut vérifier, et l'organisme décide.

## Sources citées

| Identifiant | Adresse | Date propre enregistrée | Consultée le (registre) | Dernière relecture automatique |
|---|---|---|---|---|
| solidarites.gouv.fr | https://solidarites.gouv.fr/revalorisation-annuelle-des-prestations-sociales-au-1er-avril-2026 | 31/03/2026 | 22/11/2026 | non vérifié |
| LEGIARTI000047543983 | https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000047543983 | en vigueur depuis le 01/10/2023 | 22/11/2026 | non vérifié |
| F12242 | https://www.service-public.gouv.fr/particuliers/vosdroits/F12242 | 14/09/2026 | 22/11/2026 | non vérifié |

## Conditions

### handicap (`disability`)

- Texte du registre : taux d'incapacité d'au moins 80 %, ou de 50 à 79 % avec restriction substantielle et durable d'accès à l'emploi (au moins 1 an)
- Source : F12242 — https://www.service-public.gouv.fr/particuliers/vosdroits/F12242 — date propre 14/09/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### âge (`age`)

- Texte du registre : au moins 20 ans (16 ans si plus à charge pour les prestations familiales)
- Source : F12242 — https://www.service-public.gouv.fr/particuliers/vosdroits/F12242 — date propre 14/09/2026 — lue le 22/11/2026
- Seuils / montants : 16 ; 20
- Lecture machine : `ageAtLeast` (écrite par l'équipe ADA, jamais utilisée pour le public tant que la règle n'est pas validée par une personne experte)

### résidence (`residence`)

- Texte du registre : France métropolitaine ou territoires d'outre-mer listés
- Source : F12242 — https://www.service-public.gouv.fr/particuliers/vosdroits/F12242 — date propre 14/09/2026 — lue le 22/11/2026
- Lecture machine : aucune — la condition reste « inconnue »

### ressources (`resources`)

- Texte du registre : revenu net catégoriel de l'avis d'imposition N-2 ; ressources personnelles depuis le 1er octobre 2023 (conjugalisation appliquée par la Caf / MSA si plus favorable) ; plafonds annuels du cas général (hors Mayotte), sans conjugalisation : 12 499 € sans enfant, 18 749 € (1 enfant), 24 998 € (2), 31 248 € (3), 37 497 € (4) (F12242) ; soit 12 fois le montant de l'AAH, majoré de moitié par enfant à charge (CSS D821-2), montant de 1 041,59 € en vigueur au 1er avril 2026 (solidarites.gouv.fr)
- Source : F12242 — https://www.service-public.gouv.fr/particuliers/vosdroits/F12242 — date propre 14/09/2026 — lue le 22/11/2026
- Seuils / montants : 1041,59 ; 12499 ; 18749 ; 24998 ; 31248 ; 37497
- Lecture machine : `annualResourcesCeiling` (écrite par l'équipe ADA, jamais utilisée pour le public tant que la règle n'est pas validée par une personne experte)

## Base légale citée

- CSS L821-1 à L821-8
- CSS R821-1 à R821-9
- CSS D821-1 à D821-11
- CASF R241-33, annexe 2-4

## Points détectés

### BLOQUANT (0)

- aucun

### À VÉRIFIER (4)

- `AMBIGUITE_OUVERTE` — ambiguïté 1 (décision prudente du responsable, pas d'un expert) : Montant maximal 1 041,59 € en vigueur au 1er avril 2026 (solidarites.gouv.fr, 31/03/2026) ; F12242 (vérifiée le 14/09/2026) ne date ni ce montant ni les plafonds ; plafonds lus dans F12242 et cohérents avec CSS D821-2 (12 fois le montant, majoré de moitié par enfant) : date d'effet et arrondi à confirmer ; au-dessus du plafond, ADA ne conclut jamais (conjugalisation possible)
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://solidarites.gouv.fr/revalorisation-annuelle-des-prestations-sociales-au-1er-avril-2026
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000047543983
- `SOURCE_NON_VERIFIEE` — non vérifié : aucune relecture enregistrée par la pré-analyse pour https://www.service-public.gouv.fr/particuliers/vosdroits/F12242

### INFO (5)

- `ALSACE_MOSELLE` — aucune mention Alsace-Moselle / Collectivité européenne d'Alsace : l'absence de mention dans la source lue ne prouve pas l'absence d'exception locale
- `BAREME_DATE` — condition « resources » : barème en vigueur depuis le 01/04/2026, à relire au plus tard le 01/04/2027
- `CONDITION_NON_LISIBLE` — condition « disability » : pas de lecture machine (draftCheck) — elle reste toujours « inconnue » pour ADA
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
