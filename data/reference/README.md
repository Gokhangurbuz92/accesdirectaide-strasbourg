# data/reference — référentiels versionnés

## `life-situations.v1.json` (page « Ma situation », `/situation`)

Chaque situation de vie renvoie à un ou plusieurs sous-domaines du catalogue `social-domains.v1.json` (20 domaines, 86 sous-domaines).
Le test `tests/unit/g14-rg-situation.test.jsx` vérifie que chaque sous-domaine est couvert par au moins une situation, ou figure dans
la liste `uncovered` avec sa raison.

**Exclusion volontaire (une seule) : `transversal/coordination-pro`** — « Coordination des professionnels ». Ce n'est pas un événement de vie
d'une personne : aucune situation vraie ne s'y rattache sans inventer un besoin. Ce sous-domaine relève d'ADA Pro (orientations entre
professionnels, référent de parcours), pas de la page publique. Revu le 24/11/2026 (release 3) : exclusion maintenue.

## `pro-occupations.v1.json` et `pro-org-templates.v1.json` (espace de travail adaptatif ADA Pro, R11-P)

Bibliothèque des fonctions (32), responsabilités (24) et rôles combinés d'ADA Pro, et 15 modèles d'organisation (CCAS, MECS, CHRS, EHPAD, ESAT, SAVS,
SAMSAH, SESSAD, Mission Locale, appui MDPH, France Services, association, service MJPM, insertion/emploi, pluridisciplinaire). Une fonction ou un modèle
ne donne **aucun droit d'accès** : le validateur `src/lib/proWorkspaceLibrary.js` refuse toute clé d'accès, et les services proposés renvoient aux
sous-domaines de `social-domains.v1.json`. Les versions sont enregistrées dans `ProUserFunction.libraryVersion` et `Structure.settings_json.orgTemplate`.
Décision : `docs/adr/R11-pro-workspace-and-org-templates.md`. Projet d'ingénierie, à faire relire par un professionnel du secteur.
