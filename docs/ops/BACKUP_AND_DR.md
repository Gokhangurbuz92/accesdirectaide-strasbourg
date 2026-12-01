# Backup, restoration and disaster recovery (D4 § 14–18) — R11-F, 01/12/2026

Deliverable categories `BACKUP_AND_RESTORATION_POLICY`, `BACKUP_RESTORATION_TEST_EVIDENCE`, `DISASTER_RECOVERY_PLAN`. Builds on — does not replace —
`docs/ops/RPO_RTO.md` (objectives, owner decision D7), `ops/cloud-backup/README.md` (K3 architecture), `docs/runbooks.md` §§ 2, 4, 9, 10,
`docs/ops/INCIDENT_RUNBOOKS.md` (R1–R6). Nothing here was run against Production.

## 1. Coverage matrix (§ 14)

| Data store / asset | What it holds | Backup | Managed by | Retention | Restore tested? |
|---|---|---|---|---|---|
| Neon PostgreSQL (application DB, schema, migration history, audit, sealed support text, source-verification ledger, content versions) | all non-HDS data | (a) Neon history (Launch: up to 7 days — configured window = owner console check); (b) **K3** encrypted + signed `pg_dump` twice a day to R2 EU | (a) provider; (b) independent (Scaleway Job) | (b) 35 days, bucket lock 30 days | (b) **yes**: monthly automatic verifier on Production backups (first verified 12/11/2026); LAB drill 01/12/2026 (§ 5). (a) Neon point-in-time drill: **not yet** (yearly, owner) |
| Erasures after a backup | who must stay erased | erasure ledger in every backup + tombstones: Upstash (40 days) and, once activated, copy 2 in R2 | independent | 40 days | replay tested in LAB (§ 5); copy 2 genuine test **not yet** (owner activation) |
| Scalingo HDS PostgreSQL (health-category documents as ciphertext + keys metadata) | HDS data | Scalingo Business backups + PITR (provider-managed, stays inside the HDS perimeter — **never** dumped to K3, R2 or a laptop) | provider | per Scalingo plan (owner console check) | **not tested by us** (theoretical procedure) |
| Upstash KV | rate-limit counters, alert log, cooldowns, mail counters, tombstones copy 1 | none (rebuildable) except tombstones (copy 2) | — | — | n/a; loss is detected (`kv.data_lost`) |
| Object storage `STORAGE_*` (non-HDS documents when configured) | documents | provider durability only; **no independent copy** | provider | provider | **gap** — see § 6 |
| Code, migrations, infrastructure config (`vercel.json`, workflows, `services/hds/scalingo.json`) | source | Git (GitHub + every clone) | distributed | full history | yes (clean-room clone, `docs/ops/HANDOVER.md` § 5) |
| Environment values (Vercel, Scaleway Secret Manager, Scalingo) | secrets and configuration | **only in the provider consoles**; names in `.env.example` and this repo | owner | — | **gap** — re-entry from the sealed kit / password manager (§ 4) |
| Backup private key, signing key, tombstone-copy key | ability to read backups | owner offline copy (password manager / keychain) | owner | — | used by the K3 verifier monthly; offline copy = sealed kit |
| Operational documentation | runbooks, registers | this repository (`docs/ops/`) + CONTROL (owner, outside the public repo) | Git | — | — |

A GitHub copy alone or a database dump alone is **not** a platform backup: the restore also needs the environment values and the backup private key (§ 4).

## 2. Security and lifecycle (§ 15)

Encryption: ADAB2 (RSA-OAEP-wrapped AES-256-GCM) — the producer cannot read its own backups; Ed25519 signatures; scoped R2 tokens (producer RW, verifier
RO); bucket lock 30 days against deletion by a compromised token; private key in a separate Scaleway project + owner offline copy. Freshness: Healthchecks
(12 h + 3 h grace) and the job's own verdict (`BACKUP_MAX_AGE_HOURS`, 36 h today — owner action to set 24 h, OD-6). Retention 35 days: backups never keep
personal data beyond it; after any restore the erasure replay and the retention purge run before reopening (`docs/ops/RPO_RTO.md` § 2). No key, secret or
backup content is ever in the repository (gitleaks in CI).

## 3. Recovery objectives (§ 16)

Unchanged owner decision D7: RPO 24 h, RTO 1 business day — **objectives, not guarantees**. Measured technical restore time is seconds to minutes (§ 5);
the RTO is human time. **Not met when the owner is unreachable** (single account holder; owner chose no second administrator, Y05). Recovery sequence:
`docs/ops/RPO_RTO.md` § 2. Dependency-specific: HDS restore is Scalingo's console procedure (owner), never mixed with the K3 path.

## 4. Disaster-recovery scenarios (§ 18)

| Scenario | First move | Procedure | Human decision | Tested |
|---|---|---|---|---|
| Database unavailable | maintenance mode, status page shows it | `docs/runbooks.md` § 2; `docs/ops/INCIDENT_RUNBOOKS.md` R1 | owner: wait vs restore | detection yes (health check, watchdog) |
| Database corruption / bad mass update | freeze writes | Neon history < 7 days → branch; else K3 | owner | K3 path LAB-tested (§ 5) |
| Failed migration | stop the release | `scripts/db-deploy-migrate.mjs --check`; Neon branch from before; `docs/runbooks.md` § 10 | owner | rehearsals `scripts/lab/r44-migration-safety-rehearsal.mjs` |
| Storage failure / accidental object deletion | disable document features (kill switch) | provider support; no independent copy (gap) | owner | no |
| Compromised credentials | rotate, revoke sessions | `docs/secrets-rotation.md`; INCIDENT_RUNBOOKS R5; `docs/ops/SECURITY_AND_CONTINUITY.md` § 2 | owner | partial (session revocation tested in code) |
| Lost administrative access | sealed kit | `docs/ops/SECURITY_AND_CONTINUITY.md` § 5 | owner | procedure only |
| Hosting outage (Vercel) | nothing to restore; watch | INCIDENT_RUNBOOKS R4 | owner: wait or move (exit plan) | no |
| DNS failure / domain compromise | registrar console | `docs/ops/PROVIDER_EXIT_PLANS.md` § DNS | owner | watchdog detects DNS/TLS (R11-F) |
| Failed production deployment | automatic rollback | `scripts/release-production.sh` (exit 4/5), `docs/runbooks.md` § 10 | — | yes (release script) |
| External provider shutdown | exit plan | `docs/ops/PROVIDER_EXIT_PLANS.md` | owner (contract/cost) | LAB rehearsal for PostgreSQL only |
| Infrastructure misconfiguration | release preflight refuses | `scripts/release-preflight.mjs` | — | yes (preflight tests) |

Never: a destructive drill on Production; a restore over the live Production database; a Production restore without the owner's decision and the incident
procedure (`docs/runbooks.md` § 12).

## 5. Restoration test evidence (§ 17)

**LAB drill R11-F, 01/12/2026** — `node --import tsx scripts/lab/d11-restore-timing.mjs --db-prefix ada_r11f_drill --filler-rows N --out …` at commit
373dc608 (code unchanged by R11-F in the backup path). Synthetic data only, local PostgreSQL 17, loopback fake bucket, throwaway keys; the producer and the
verifier are the K3 job scripts (`scripts/cloud-backup.mjs`, `scripts/cloud-restore-verify.mjs`), then `scripts/db-deploy-migrate.mjs --check` and
`scripts/db-erasure-replay.mjs` (dry run, execute, dry run). Disposable databases dropped after each run.

| Run | Source DB | Encrypted dump | Migrations / tables | Producer | Verifier restore | Schema check | Replay dry / execute / dry | Restore path | Checks |
|---|---|---|---|---|---|---|---|---|---|
| synthetic seed | 17.7 MB | 0.56 MB | 64 / 141 | 0.6 s | 0.96 s | 0.11 s | 0.20 / 0.74 / 0.22 s | **2.2 s** | producer, verifier (signatures, migration history), migrate check, replay (20 erasures after the backup re-applied, 0 back), nobody back — **all PASS** |
| Production-like (220 000 filler rows) | 78.3 MB | 13.4 MB (Production 17/11: 14.6 MB) | 64 / 141 | 1.75 s | 2.88 s | 0.20 s | 0.28 / 1.08 / 0.32 s | **4.8 s** | all PASS |

Evidence JSON (counts and durations only): CONTROL `master/completion/OPS_AUTONOMY_2026-12-01/evidence/` (outside the public repository).
Earlier evidence: FA-D11 LAB timings and the real K3 Production restore of 12/11/2026 (25 s) — `docs/ops/RPO_RTO.md` § 6; R45 failure-case rehearsal
(corrupted, wrong key, truncated, non-empty target… all refused) — `scripts/lab/r45-restore-rehearsal.mjs`.

| Procedure | Status |
|---|---|
| K3 backup → restore → schema check → erasure replay | **tested** (LAB 01/12/2026; Production verifier monthly) |
| Neon point-in-time restore to a branch | **theoretical** — yearly drill (D7) not yet run (owner) |
| Tombstone copy 2 recovery | **theoretical** — waits for activation (OD-4) |
| Scalingo HDS restore | **theoretical** — provider procedure, never drilled |
| Object storage restore | **no backup** (gap § 6) |

Post-restore safeguards (verified by the drill): revoked/erased persons are not reintroduced (replay, `afterPresentAgain = 0`); the restored copy sends no
notifications (the verifier never runs the application crons; a Production restore keeps crons closed until reopening — `docs/ops/RPO_RTO.md` § 2 step 1).

## 6. Gaps (owner decisions in `docs/ops/OPS_READINESS.md` § 4)

1. No independent copy of `STORAGE_*` objects (non-HDS documents) — today documents of the health category are in the HDS perimeter; a second copy of the
   non-HDS bucket would be a new storage cost decision.
2. Environment values exist only in consoles — the sealed kit (Y05) must include an encrypted export procedure, not the values in the repository.
3. Neon yearly drill and HDS restore drill not executed (owner consoles).
4. `BACKUP_MAX_AGE_HOURS` 36 h > RPO 24 h (owner sets 24).
