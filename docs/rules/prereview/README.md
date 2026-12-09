# Pré-analyse D11 des règles de droits — index

> **Pré-analyse automatique — ne vaut pas validation.** Ces dossiers préparent la relecture par une personne qualifiée nommée (`docs/rules/D11_PROCEDURE_VALIDATION_EXPERTE.md`). Ils ne valident rien, ne modifient aucun statut et ne remplacent pas cette personne (décision D-2026-12-09-03). Régénérer : `npm run d11:prereview` (hors ligne) ou `npm run d11:prereview -- --online`.

- Date de référence : 09/12/2026 — sources officielles non relues par la pré-analyse (« non vérifié »)
- Registre : `data/rules/rights-rules.v1.json` (SHA-256 `c4def1298ff75258…`)
- Relecture des sources (`sources-snapshot.json`) : aucune (sources « non vérifiées »)

| Règle | Statut | BLOQUANT | À VÉRIFIER | INFO | Dossier |
|---|---|---|---|---|---|
| RSA (revenu de solidarité active) | OWNER_VALIDATED | 0 | 13 | 7 | [rsa.md](rsa.md) |
| Prime d'activité | OWNER_VALIDATED | 0 | 6 | 5 | [prime-activite.md](prime-activite.md) |
| APL (aide personnalisée au logement) | OWNER_VALIDATED | 0 | 4 | 7 | [apl.md](apl.md) |
| AAH (allocation aux adultes handicapés) | OWNER_VALIDATED | 0 | 4 | 5 | [aah.md](aah.md) |
| APA à domicile (allocation personnalisée d'autonomie) | OWNER_VALIDATED | 0 | 3 | 5 | [apa.md](apa.md) |
| ARE (allocation d'aide au retour à l'emploi) | OWNER_VALIDATED | 0 | 3 | 7 | [are.md](are.md) |
| C2S (complémentaire santé solidaire) | OWNER_VALIDATED | 0 | 3 | 5 | [c2s.md](c2s.md) |
| FAJ — fonds d'aide aux jeunes (Eurométropole de Strasbourg) | OWNER_VALIDATED | 0 | 7 | 3 | [faj-strasbourg.md](faj-strasbourg.md) |

Gravité : **BLOQUANT** = à corriger dans le registre avant toute relecture experte ; **À VÉRIFIER** = question pour la personne experte ou relecture manuelle d'une source ; **INFO** = contexte.
