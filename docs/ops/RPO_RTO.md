# Recovery objectives (RPO / RTO) — owner decision D7, 17/11/2026

Owner decision (Paket 5, D7 « EVET », 17/11/2026): **RPO 24 hours**, **RTO 1 business day**, **one Neon restore drill a year**. The owner's text adds:
these are **objectives, not guarantees**, and they are validated **with evidence**. Nothing on this page has been measured on Production unless it says so.

| Objective | Value | Meaning |
|---|---|---|
| RPO (recovery point) | 24 h | at most one day of data may be lost after a disaster that destroys the Production database |
| RTO (recovery time) | 1 business day | the service is back (on a restored database, erasures replayed) within one business day of the decision to restore |
| Drill | once a year | a real restore with Neon's own restore feature, timed and recorded (§ 4) |

*R11-F, 01/12/2026: LAB restore drill re-run at the current migration shape (64 migrations, 141 tables) — restore path 2.2 s (synthetic seed) and 4.8 s
(Production-like, 13.4 MB dump), every check PASS; coverage matrix, DR scenarios and tested-vs-theoretical status in `docs/ops/BACKUP_AND_DR.md`.*

## 1. How the RPO is met

Two independent recovery points exist:

1. **Neon's own history** (restore to a point in time / branch). *30/11/2026: Production is on the **Launch** plan since 24/11 — history « Up to 7 days », billed « $0.20/GB-month » (https://neon.com/docs/introduction/plans, read 30/11/2026); the window configured on the project is an owner console check (`Q13_OPERATIONS.md` § 5). The Free-plan text below is the 17/11 record.* Free plan: **6 hours** of history (stated in the privacy notice, source
   https://neon.com/docs/introduction/plans as read for legal v5). It covers incidents noticed within 6 hours (bad migration, wrong mass update) with a
   loss of minutes. It does **not** cover a lost Neon project or an incident noticed later.
2. **K3 independent backups** (`ops/cloud-backup/README.md`): a Scaleway Serverless Job dumps Production **twice a day** (cron `17 2,14 * * *` UTC in
   `CONTROL/v2/c7/provision/ada-c7-provision.mjs`), encrypts (ADAB2) and signs every object, stores it in the R2 EU bucket `ada-db-backups` (35 days,
   Bucket Lock 30 days). Nominal age of the newest backup: ≤ 12 h, so the 24 h RPO holds even when **one** run fails.
   - Gap to close (owner step, not done here): the producer's freshness alert `BACKUP_MAX_AGE_HOURS` is **36 h** in the job definition and the
     Healthchecks check has a 12 h period + 3 h grace. A missed run is therefore announced after ~15 h by Healthchecks (inside the RPO), but the
     job's own freshness verdict only after 36 h. Setting `BACKUP_MAX_AGE_HOURS=24` in the producer job aligns that verdict with the RPO.

**Erasures (data protection side of the RPO).** A restore must not bring back a person erased after the restored backup. Each backup carries the
erasure ledger (erasures before it); the erasures after it are in the **erasure tombstones**, kept 40 days outside the database (longer than the
35-day backups):
- copy 1: Upstash (`ada:erasure-tombstones:v1`, Frankfurt) — `api/_services/erasure-tombstones.js`;
- copy 2 (D5 b, 17/11/2026, **off until its variables are set AND the approved privacy notice is v7-2026-11-18 or later** — the version that names it;
  otherwise it stays off and the health check warns `tombstone_copy.legal_gate`): one AES-256-GCM-encrypted object per record in a dedicated R2 EU
  bucket — `api/_services/erasure-tombstone-copy.js`, variables `TOMBSTONE_COPY_*`, set by `CONTROL/v2/k3_tombstone_key_setup.sh`.
An erasure is refused only when both copies fail; the restore replays the union and refuses when the two copies disagree without explanation
(`scripts/db-erasure-replay.mjs`, § 3).

## 2. How the RTO is met (procedure, ~half a day of work if nothing else fails — NOT timed on Production)

1. Decide: Neon history (incident < 6 h old) or K3 backup (anything else). Freeze writes: close the citizen surfaces (Vercel variable) and redeploy.
2. Neon history: `docs/disaster-recovery.md` § 2 (new branch at a time before the incident). K3 backup: `ops/cloud-backup/README.md` § 6 (new empty
   Neon database, newest signed dump + ledger, restore, `db-deploy-migrate.mjs --check`).
3. Erasure replay — **always**, whichever source (a Neon branch from before the incident also brings back the people erased since):
   `db-erasure-replay.mjs --ledger … --since-backup … --confirm-target … --kv` with the `TOMBSTONE_COPY_*` variables set (reads both copies), dry run,
   then `--execute`. For a Neon branch, `--since` = the branch's point in time and the newest ledger.
4. Retention purge re-run on the restored database (step 6c re-erases never-confirmed accounts from the data itself).
5. Point Vercel at the restored database, redeploy, `/api/health`, smoke tests; reopen surfaces.
6. Record the incident (GDPR art. 33 assessment within 72 h if personal data were lost or exposed).

Owner-only steps (Neon console, Vercel variables, Cloudflare download) fit within one business day only if the owner is reachable that day: the RTO
assumes it.

## 3. Tombstones — what the restore trusts (D5 b)

| Situation at restore time | Replay `--execute` |
|---|---|
| both copies read, every record in the window (backup time → now, < 39 days) present in both, or its absence explained by the other copy's note (`copy: 'failed'` in Upstash, `kv: 'failed'` in the bucket) | runs on the union |
| Upstash list lost (marker without record), trimmed, or **completely lost** (records only in the bucket) | **refused** — `KV:…` problems |
| bucket stale, emptied, a record missing that Upstash says was written (`copy: 'written'`) | **refused** — `COPY:TOMBSTONE_RECORDS_MISSING` |
| an object that does not authenticate (modified, swapped, forged without the key) | **refused** — `COPY:TOMBSTONE_COPY_TAMPERED` |
| bucket unreadable, or not given although Upstash records show the copy was on | **refused** — `COPY:NOT_READ` |
| operator's decision after checking the alert history (`kv.data_lost`, `tombstone_copy.*`) that one copy alone is complete | `--accept-single-copy kv` or `copy`: only that copy's own problems count; recorded in the output |

Without the copy variables and with no sign the copy was ever on, the replay behaves exactly as before D5 b.

## 4. Drills and evidence

| Drill | When | Evidence | Status 17/11/2026 |
|---|---|---|---|
| K3 restore of the newest backup into a disposable database (verifier job) | monthly (3rd, automatic) | evidence bucket `ada-restore-evidence` + Healthchecks | in service; one Production backup verified 12/11/2026 (evidence outside the repository) |
| Neon restore (point in time → branch), timed end to end through § 2 steps 1–5 on a **branch**, never on Production | **yearly** (owner decision D7) | a dated record: start/end times, branch name, row counts, `/api/health` against the branch from a preview deployment | **not yet executed** |
| Tombstone second copy — genuine recovery test (below) | once after activation, then with the yearly drill | replay dry-run output (counts only) | **not yet executed** — the copy is NOT operationally complete before it |

### Genuine recovery test of the tombstone copy (owner / ops, after `k3_tombstone_key_setup.sh`, the approval of notice v7 and a redeploy)

1. Health check: the next hourly run shows `checks.tombstoneCopy.ok = true` (`/api/cron/health-alert` summary in the logs or admin alerts).
2. Make one real erasure of a **test account** created for this purpose (the normal DSR flow). The bucket now holds 2 objects under
   `erasure-tombstones/t/` and `erasure-tombstones/last.json` (Cloudflare dashboard → bucket → objects: names only, contents are ciphertext).
3. On the owner's computer, with the restore key material (never on a shared machine): restore the newest K3 backup **taken before step 2** into a
   disposable Neon database (`ops/cloud-backup/README.md` § 6, or the verifier with `--keep-restored`), then
   `db-erasure-replay.mjs --ledger <newest ledger> --since-backup <that dump> --confirm-target <host>/<db> --kv` with `KV_REST_API_*` (read) and the
   five `TOMBSTONE_COPY_*` values (the copy key from the keychain item `ada-c7 / tombstone-copy-key`) → dry run must show `tombstoneSource: "kv+copy"`,
   `tombstonesAdded: 1`, `tombstoneProblems: []`, `presentAgain: 1`.
4. Same command with `--copy --accept-single-copy copy` instead of `--kv` (simulates a complete Upstash loss) → same counts.
5. `--execute` on the disposable database, then check the test account is gone there; drop the disposable database.
6. Record the outputs (counts only) with the date. Until then the copy is **configured, not proven**.

## 5. Costs of the second copy (Cloudflare R2, page https://developers.cloudflare.com/r2/pricing/ read 17/11/2026, « Last updated Oct 30, 2026 »)

Free tier per month, Standard storage: 10 GB-month, 1 million Class A operations, 10 million Class B operations; egress free; DeleteObject free.
Class A includes PutObject **and ListObjects**; Class B includes GetObject and HeadObject. Beyond: 0.015 $/GB-month, 4.50 $/million Class A,
0.36 $/million Class B; usage is rounded up to the next billing unit. The free tier is shared with the backup and evidence buckets of the same account.
Expected use of the copy: 2 PUT per erasure record (record + marker; 3 phases at most per erasure) + 1 ListObjects per hourly health check (~744/month)
+ deletions (free) — far below 1 million Class A; storage in kilobytes. **Expected cost 0 $ inside the free tier — an estimate, not a cap:** R2 has no
spending cap, and the R2 plan must already be purchased (it is: K2/K3). Cloudflare's token page (https://developers.cloudflare.com/r2/api/tokens/, read
17/11/2026) names « read, write, and list » for Object Read & Write and does not mention deletion; `ops/cloud-backup/README.md` § 1 states the
permission can delete, but the backup probe never observed a deletion (its bucket lock refuses it first). For this copy, deletion is **checked** by
`scripts/tombstone-copy-probe.mjs` (run by the setup script before anything is stored) and, in service, a refused deletion raises
`tombstone_copy.retention`. If R2 refused deletion, the 40-day retention would rest on the bucket lifecycle rule alone.

## 6. Measured (FA-D11, 18/11/2026) — LAB timings, Production evidence, extrapolation

**LAB, synthetic data** (`node --import tsx scripts/lab/d11-restore-timing.mjs --filler-rows N --out …`; Apple M4, local PostgreSQL 17, loopback
fake bucket; the Production migration shape 0000..0042 + 0045..0052 = 51 history rows, 114 tables). The producer and verifier are the K3 job scripts
(`scripts/cloud-backup.mjs`, `scripts/cloud-restore-verify.mjs`; byte-identical between the K3 pin 297c2b3 and 46afa53). Every run: producer → 20
erasures after the backup → verifier restore into an empty database (signatures, history) → `db-deploy-migrate --check` → replay dry run →
`--execute` → dry run again (0 present again) — all checks PASS.

| Size | Encrypted dump | Producer | Verifier restore | Schema check | Replay dry / execute / dry | Restore path total |
|---|---|---|---|---|---|---|
| Production-like (3 runs) | 14.8 MB (Production 17/11: 14.6 MB) | 1.1 s | 1.69–1.78 s | 0.09–0.10 s | 0.18 / 0.58 / 0.18 s | **2.72–2.86 s** |
| same, 300 erasures to replay | 14.8 MB | 1.1 s | 2.0 s | 0.10 s | 0.22 / 1.77 / 0.22 s | 4.3 s |
| 10 × Production | 144 MB (database 681 MB) | 6.5 s | 12.6 s | 0.14 s | 0.18 / 0.60 / 0.18 s | **13.7 s** |

**Production evidence (real, K3, 12/11/2026, `CONTROL/v2/c7/EVIDENCE_2026-11-12.json`)**: 10.5 MB dump restored and checked in a disposable Neon
database in **25 s** (verifier's own count); the Scaleway job took 170 s wall-clock including the container start. Producer job 181 s wall-clock.

**Extrapolation (assumption: restore time grows at most linearly with the dump size; the LAB 1× → 10× ratio was 7.4× for 9.7× the size).** Over the
network to Neon, 25 s / 10.5 MB ≈ 2.4 s per MB ⇒ today's 14.6 MB ≈ 35 s; a database at the Neon Free storage cap (1 GB) — assuming the LAB ratio of
about 5 : 1 between database size and encrypted dump — ≈ 200 MB ⇒ about 8 minutes. The **technical** part of the RTO is minutes; the RTO is spent
in human steps (decision, new Neon database, Cloudflare download, Vercel variable + redeploy, about 4–5 min per build, smoke tests).

**Where the targets are NOT met today (state 18/11/2026):**
1. RTO 1 business day assumes the owner is reachable that day: there is no second person and no on-call fallback (single owner). Not met when the
   owner is unavailable.
2. RPO 24 h on the erasure side needs the tombstones: with the second copy not activated (D5 b waits for the owner's key setup), a simultaneous loss of
   Upstash (Free: archived after ≥ 30 days of inactivity, deletable after 1 week under the terms) and of the database leaves `--execute` refused
   (`TOMBSTONES_INCOMPLETE`) — the restore can be done, but not reopened lawfully without the owner's recorded decision.
3. The yearly Neon restore drill (D7) and the genuine tombstone-copy recovery test (§ 4) have **not** been executed.
4. A missed producer run is announced by Healthchecks after ~15 h (12 h period + 3 h grace) — inside the RPO; the job's own freshness verdict only
   after 36 h (`BACKUP_MAX_AGE_HOURS`, § 1).
