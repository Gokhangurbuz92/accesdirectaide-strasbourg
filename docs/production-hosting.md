# Hébergement de production (bêta publique, relevé du 31/10/2026 ; § 1, § 4 et § 7 mis à jour le 10/12/2026)

Relevé fait sur la configuration réelle (API Vercel, base Neon, tests anonymes de `https://www.accesdirectaide.fr/`), sans afficher de secret.
Il complète `deployment.md` (la porte de mise en production) et `disaster-recovery.md`. Mise à jour du 10/12/2026 (Q12) : le § 1 reprend la liste
des sous-traitants de la notice de confidentialité en vigueur (v22, section 6) et l'hébergement HDS chez Scalingo (en service depuis le 24/11/2026) ;
en cas d'écart, la notice fait foi.

## 1. Composants et lieux de traitement

| Composant | Prestataire, offre | Lieu | Ce qui y est |
|---|---|---|---|
| Site et fonctions serveur | Vercel Inc., Pro (projet `accesdirectaide-strasbourg`) | fonctions à Francfort (`fra1`) ; pages et fichiers publics distribués par le réseau mondial de Vercel | code, journaux techniques (adresse IP, 1 jour) |
| Base de données | Neon (contrat Databricks, Inc.), offre Launch souscrite par la place de marché Vercel (depuis le 24/11/2026) | Francfort (`aws-eu-central-1`), PostgreSQL 18 | comptes, rendez-vous, contenus publics vérifiés, journaux (hors périmètre HDS) |
| Limitation de débit, traces d'effacement | Upstash Redis (via Vercel), offre Free | Francfort | compteurs par adresse IP, traces d'effacement, liens de réinitialisation des comptes professionnels (1 heure) |
| Périmètre HDS (Mon Coffre, dossiers partagés, pièces jointes) | Scalingo SAS (France), application `ada-hds-strasbourg`, option HDS, PostgreSQL Business | région `osc-fr1` (France) ; certificat HDS n° 38436 (BYCYB, HDS 2.0, activités 1 à 6, valable jusqu'au 11/09/2028) ; annexe HDS 2.5.0 acceptée le 22/11/2026 | documents chiffrés dans le navigateur ; ADA n'est pas certifié HDS (seul l'hébergeur l'est) |
| Sauvegardes de la base | Scaleway SAS (tâches à Paris) et Cloudflare R2 (juridiction UE) | Paris ; UE | copies chiffrées avant envoi, illisibles par Cloudflare ; contrôle de restauration mensuel |
| E-mails de service | Mailjet (groupe Sinch), offre Free | Google Cloud, Francfort et Saint-Ghislain | adresses et contenu des e-mails de service |
| Boîte de contact, agenda Outlook (professionnels qui le relient) | Microsoft | selon le compte | messages reçus ; plages occupées/libres seulement (Graph, autorisations déléguées) |
| Suivi des erreurs | Sentry (Functional Software, Inc.), région UE, offre Developer | Union européenne | erreurs techniques minimisées, 30 jours au plus |
| Assistant citoyen | Cloudflare, Inc., Workers AI, offre gratuite | lieu de calcul non indiqué par Cloudflare | question et extraits de fiches publiques ; pas de conservation selon Cloudflare |
| Visioconférence des rendez-vous | 8x8, Inc. (« Jitsi as a Service ») | États-Unis | jeton d'accès et flux de l'appel (non enregistré) |
| Calcul indicatif OpenFisca | Scaleway SAS | Paris | réponses au questionnaire, non enregistrées |
| SMS, mesure d'audience | non activés (pas de fournisseur SMS ; mesure d'audience A18 fermée) | — | — |

Un accès depuis les États-Unis ne peut pas être exclu pour les prestataires appartenant à des groupes américains (notice, section 7). Les accords de
traitement (DPA) publics des prestataires et les écrans de compte ont été archivés par l'éditeur le 03/12/2026 (hors dépôt, dossier de contrôle
CR-01 B6).

## 2. Domaines

`www.accesdirectaide.fr` est l'adresse canonique. `accesdirectaide.fr`, `accesdirectaide.com`, `www.accesdirectaide.com`, `accesdirectaide.org`
et `www.accesdirectaide.org` redirigent en 308 vers elle (chemin conservé, certificats valides). Les adresses `*.vercel.app` des déploiements
demandent une connexion Vercel (protection standard). Les enregistrements MX, SPF, DKIM et DMARC (Outlook) ne sont pas gérés par Vercel.

## 3. Isolation Production / Preview

Les variables de la base et de Redis existent aussi pour Preview, mais :
- les déploiements Git sont désactivés (`git.deploymentEnabled: false`) : aucune preview n'est créée par un push ;
- Preview n'a ni `JWT_SECRET` ni `ADA_ENCRYPTION_KEY` : l'API d'une preview refuse de démarrer ;
- toute preview demande une connexion Vercel.

Isolation complète, sans coût : retirer l'environnement Preview des deux connexions de stockage (Vercel → Storage → chaque base → Projects).
Une branche Neon par preview est possible sur l'offre Free, mais n'est utile que le jour où des previews seront réellement utilisées.

## 4. Coûts mesurés (période du 21/10 au 21/11/2026, au 31/10)

> Relevé historique du 31/10/2026 (Neon et Upstash alors en offre gratuite). Les coûts à jour figurent dans `operating-model-and-costs.md` § 3
> (Neon Launch depuis le 24/11/2026, Scalingo HDS environ 34,40 € HT par mois).

Abonnement Pro 20 $ par mois, crédit d'usage inclus 20 $ : 0,27 $ utilisés (stockage des déploiements 0,10 $, CPU et mémoire des fonctions
0,15 $, invocations 0,02 $ ; minutes de build : 288, incluses). Neon et Upstash : offres gratuites. Les builds simultanés à la demande
(`elasticConcurrencyEnabled`) sont désactivés : un build en attend un autre au lieu d'être facturé.

## 5. Temps de réponse sur l'hébergement réel

Depuis Strasbourg, une requête à la fois (7 mesures par page, temps jusqu'au premier octet) :

| Page | médiane | max | budget p95 (`performance-budgets.md`) |
|---|---|---|---|
| accueil (CDN) | 100 ms | 183 ms | — |
| liste des aides (`/api/aides?q=logement`) | 123 ms | 199 ms | 600 ms |
| page d'une aide (`/aides/apl`, rendue par le serveur) | 125 ms | 204 ms | 400 ms |
| annuaire (`/api/structures?q=ehpad`) | 137 ms | 219 ms | 600 ms |

Un test de charge à plusieurs utilisateurs contre la production n'a pas été fait : la limite de 30 requêtes par minute et par adresse le
transformerait en test de la limite, et il consomme du crédit. Il demande l'accord de l'éditeur (adresse source autorisée, créneau).

## 6. Déployer et revenir en arrière

- Déploiement : `scripts/release-production.sh <sha>` depuis un clone propre de `main` lié au projet Vercel. Le script vérifie que le commit
  est la pointe poussée de `origin/main`, exige le succès de la CI GitHub (`.github/workflows/ci.yml`, installée le 01/11/2026 ;
  elle ne déploie jamais), lance la porte locale (installation propre, lint, typecheck, `scripts/unit-gate.mjs`,
  audit des dépendances de production), déploie (le build lance `scripts/release-preflight.mjs` et s'arrête sur un FAIL), puis essaie
  l'adresse publique (en-tête `x-release-sha`, disponibilité, une liste, l'accueil) et revient automatiquement au déploiement précédent si
  l'essai échoue. Voir aussi `operating-model-and-costs.md`.
- R47 : `QA_SUMMARY=<RC5_AUTHZ_QA/runs/<id>/evidence/SUMMARY.json> scripts/release-production.sh <sha>` — la preuve de QA native est
  obligatoire et doit être un PASS complet de exactement ce commit (et cet arbre) ; le garde `scripts/release-guard.mjs` (scan de secrets de
  l'arbre et de tout l'historique du commit) arrête la publication sur toute découverte ; le déploiement part en `--no-wait`, puis
  `vercel inspect` est interrogé jusqu'à READY / ERROR / CANCELED : on ne continue que si le déploiement est READY et que le domaine de
  production sert `x-release-sha` = `<sha>` (une erreur d'autorisation de la CLI dans ce cas n'est qu'un WARN) ; sinon FAIL (code 5) avec
  la commande de retour arrière. Crochet pre-push facultatif, local au clone : `node scripts/install-git-hooks.mjs`.
- Retour arrière : Vercel → Deployments → déploiement précédent → *Instant Rollback* (ou `vercel rollback <url>`), sans rebuild. Les
  migrations sont additives : un retour du code ne demande pas de retour du schéma.
- Vérification après déploiement : en-tête `x-release-sha` de `/api/health`, `/api/health/ready`, une page d'aide, une recherche.

## 7. Veille D-5 v2

Elle tourne depuis le Mac du LAB (aucun port ouvert vers Internet), avec la connexion directe Neon gardée dans `~/.ada-lab/neon-prod.env`
(lisible par le seul compte), hors de la fenêtre 02:45–04:30 réservée aux traitements lourds du LAB. Chaque passage est borné
(`maxMinutes`), verrouillé (une seule veille à la fois, verrou repris après 20 minutes) et reprenable : les fiches les moins récemment
vérifiées passent en premier. Les crons Vercel existent dans la configuration ; pendant la bêta chacun reste refusé tant qu'il n'est pas nommé dans `ADA_BETA_OPEN_JOBS` (et, pour une tâche qui touche des données personnelles, aussi dans `ADA_JOBS_APPROVED`).
