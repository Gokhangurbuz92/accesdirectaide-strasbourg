# Guide de contribution — Accès Direct Aide

## Setup local

1. Cloner le repo (Node 22 : `.nvmrc`)
2. Copier `.env.example` → `.env.local`
3. Remplir les variables (voir `.env.example` pour la documentation de chaque variable). Minimum local : `DATABASE_URL` (base locale,
   `postgresql://…@127.0.0.1:…/…`), `JWT_SECRET`, `ADA_ENCRYPTION_KEY` et `ADA_VAULT_KEY` (**64 caractères hexadécimaux**, valeurs jetables du LAB),
   `SESSION_SECRET`, `CRON_SECRET`. Attention : `drizzle.config.ts` recharge `.env.local` **par-dessus** l'environnement — une ligne `DATABASE_URL=`
   laissée vide dans `.env.local` annule celle du terminal (clean-room R11-F, 01/12/2026).
4. `npm ci`
5. `npm run dev` (interface) et `npm run dev:api` (API)

`npm run doctor` vérifie une configuration liée à Vercel (il demande `POSTGRES_URL_NON_POOLING` et propose `vercel env pull`) : en local pur, donner à
`POSTGRES_URL_NON_POOLING` la même valeur que `DATABASE_URL`. Ne jamais tirer les variables de Production sur un poste de développement.

### Base de données locale (optionnel)

```bash
docker compose up -d          # PostgreSQL + pgvector
npm run db:migrate            # Appliquer les migrations Drizzle (drizzle/) — lit DATABASE_URL de .env.local
DATABASE_URL=postgresql://…@127.0.0.1:…/… npm run db:seed   # 49 fiches en brouillon, base locale seulement (le script ne lit pas .env.local)
```

En production, la base est hébergée sur **Neon** (PostgreSQL managé). Dans tout environnement déployé, le schéma ne change que par `drizzle-kit migrate` avec les fichiers de `drizzle/` — jamais `drizzle-kit push` (réservé à une base locale jetable).

---

## Conventions

### Commits

Format **conventional commits** :

```
feat: ajouter la recherche hybride
fix: corriger le rate limiting admin
chore: mise à jour des dépendances
docs: documentation monitoring
test: tests intégration review-queue
```

### Branches

- `feature/xxx` — nouvelles fonctionnalités
- `fix/xxx` — corrections de bugs
- `chore/xxx` — maintenance, CI, deps

### Pull Requests

- PR obligatoire vers `main`
- CI doit être **vert** avant merge
- Description claire du changement
- Au moins 1 review si possible

---

## Tests

### Avant chaque commit

```bash
npm test                # Unit + integration (Vitest)
npm run build           # Vérifier le build
npm run lint            # 0 erreurs requises
```

### Commande de vérification complète

```bash
npm run preflight       # lint + typecheck + test + build
```

### Structure des tests

| Dossier | Type | Outil | Base de données |
|---------|------|-------|-----------------|
| `tests/unit/` | Unitaires | Vitest | Non |
| `tests/integration/` | Intégration | Vitest | Oui (test DB) |
| `e2e/` | E2E | Playwright | Oui (serveur requis) |
| `tests/load/` | Charge | k6 | Oui (serveur requis) |

### Écrire un test

- **Unit** : logique pure, pas de DB, mocks si nécessaire
- **Integration** : requêtes API avec DB de test, setup/teardown
- **E2E** : `npx playwright test` (nécessite le serveur local)

```bash
# Exemples
npm test                      # Tous les tests Vitest
npx vitest run tests/unit/    # Seulement les unit tests
npm run test:e2e              # E2E Playwright
npm run test:coverage         # Rapport de couverture
```

---

## Variables d'environnement

Voir `.env.example` pour la liste complète et commentée.

**Règles** :
- Ne JAMAIS commiter de secrets (`.env.local` est dans `.gitignore`)
- Les variables `VITE_*` sont exposées côté client
- Les autres sont server-only
- En production, les secrets sont dans Vercel Environment Variables

---

## RGPD

Le projet suit les principes RGPD :

- **Purge automatique** : données personnelles purgées via le cron `gdpr-purge`
- **Suppression de compte** : `DELETE /api/auth/delete-account`
- **Cookie banner** : consentement obligatoire avant tout tracking
- **Logs** : les données sensibles (NIR, IBAN) sont détectées et bloquées
- **Audit trail** : table `AuditLog` pour tracer les actions admin

---

## CI/CD

Le pipeline GitHub Actions exécute :

1. **Quality & Build** : `npm run lint` → `tsc --noEmit` → `npm test` → `npm run build`
2. **E2E** : Playwright shardé sur plusieurs runners
3. **Secrets scan** : détection de secrets dans le code

Le déploiement se fait automatiquement via **Vercel** à chaque push sur `main`.
