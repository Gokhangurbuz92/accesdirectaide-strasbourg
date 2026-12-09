# Nouvelle approbation par le propriétaire — prime d'activité et APA (09/12/2026)

> Document préparé par ADA engineering (analyse assistée par IA). Il ne valide rien et ne change aucun statut. Les deux règles restent `OWNER_VALIDATED`
> avec l'approbation du 22/11/2026 tant que le propriétaire n'a pas répondu ci-dessous puis signé le formulaire D11. L'organisme (Caf / MSA ;
> Collectivité européenne d'Alsace pour l'APA) décide toujours de la demande. Détail champ par champ : `data/rules/proposals/2026-12-09-sp-revision.json`.

## 1. Ce qui a changé sur les pages officielles (lues le 09/12/2026)

| Page | « Vérifié le » | Changement relevé |
|---|---|---|
| F2882 (prime d'activité) — https://www.service-public.gouv.fr/particuliers/vosdroits/F2882 | 01/06/2026 → **01/12/2026** | aucun changement des conditions ni des montants forfaitaires (638,28 € ; 957,42 €) |
| F33375 (prime d'activité, étudiants / apprentis / stagiaires) — https://www.service-public.gouv.fr/particuliers/vosdroits/F33375 | 01/06/2026 → **01/12/2026** | seuil de revenu d'activité mensuel **1 144,21 € → 1 162,80 €** (« supérieur à 1 162,80 € »), toujours sans date d'effet sur la page |
| F10009 (APA) — https://www.service-public.gouv.fr/particuliers/vosdroits/F10009 | 01/06/2026 → **01/12/2026** | aucun changement des conditions (60 ans, GIR 1 à 4, résidence, non-cumul) ni des montants GIR |

Légifrance a refusé la lecture automatique (HTTP 403, 09/12/2026) : consigné, non contourné. La base légale a été relue dans le jeu DILA LEGI local (18/11/2026).

## 2. Effet sur ce que voit le public aujourd'hui

- **Aucun résultat actuel n'est faux à cause de ces révisions** : pour ces deux droits, ADA ne lit que l'âge (18 ans, 60 ans), inchangé. Le seuil étudiant et
  les montants ne sont jamais lus ni affichés dans un résultat (décision n° 7 du 22/11/2026).
- Une question nouvelle, indépendante de la révision (voir 3-C) : 18 ans exactement pour la prime d'activité.

## 3. Décisions demandées (répondre dans la conversation, par exemple « 3-A oui, 3-B oui, 3-C option A, 3-D oui »)

- **3-A — Prime d'activité** : approuvez-vous la correction du registre (dates F2882 / F33375 au 01/12/2026 ; seuil 1 144,21 € remplacé par
  1 162,80 € dans le texte de la condition « activité », l'ambiguïté 2 et le cas `prime-age-20-activity-unread`) ; le seuil reste **information seulement,
  jamais évalué** (option prudente de la question 7 maintenue) ? — oui / non
- **3-B — APA** : approuvez-vous la seule mise à jour de date (F10009 au 01/12/2026), sans autre changement ? — oui / non
- **3-C — Prime d'activité, 18 ans exactement** : F2882 dit « Avoir 18 ans ou plus » ; F33375 dit « Avoir plus de 18 ans » ; l'article L842-2 1° du code
  de la sécurité sociale (LEGIARTI000031087615, jeu LEGI du 18/11/2026) dit « Etre âgé de plus de dix-huit ans ». Aujourd'hui ADA lit 18 ans exactement
  comme « rempli ».
  - **option A (prudente)** : 18 ans exactement → « à vérifier auprès de la Caf / MSA », comme votre décision n° 2 pour le RSA à 25 ans ;
  - **option B** : garder la lecture actuelle (18 ans = rempli).
- **3-D — Comportement d'attente** : pendant la période entre la correction du registre et votre nouvelle signature, acceptez-vous que les deux règles
  passent automatiquement en « à vérifier auprès de l'organisme » (contrôle `SOURCE_REVISED_AFTER_REVIEW`, déjà dans le code) ? — oui / non

## 4. Ce qui se passe après votre réponse

1. ADA engineering applique au registre uniquement ce que vous avez approuvé (proposition `2026-12-09-sp-revision.json`) — les règles tombent alors en
   « à vérifier » (si 3-D oui) jusqu'à votre signature.
2. Formulaire : `node scripts/d11-review.mjs form > D11_FORMULAIRE_2026-12-09.csv`, garder les lignes `prime-activite` et `apa`, et les remplir à votre
   nom (`validation_kind=owner`, `reviewer_name`, `reviewer_role`, `review_date` = date de signature, `ACCEPT` / `DECIDED` sur chaque ligne).
   Un formulaire prérempli (identité vide) peut être préparé hors dépôt, comme le 22/11/2026.
3. Contrôle à blanc : `node scripts/d11-review.mjs apply D11_FORMULAIRE_2026-12-09.csv` ; puis, si tout est accepté :
   `node scripts/d11-review.mjs apply D11_FORMULAIRE_2026-12-09.csv --write`, `npm run d11:prereview`, tests D11.
4. Aucune mise en Production sans votre accord explicite.

Signature (dans la conversation) : nom, fonction, date.
