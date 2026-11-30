#!/usr/bin/env node
/**
 * B19 (owner decision 30/11/2026) — copies into the second tombstone store (K3, api/_services/erasure-tombstone-copy.js) the erasure records that exist
 * ONLY in Upstash: the records written while the copy token was refused (20/11/2026 12:55Z, alert « tombstone_copy.write_failed »), which Upstash keeps
 * 40 days only. After the backfill both stores hold them, so a restore keeps replaying that erasure whichever store is read.
 *
 * What it writes: the SAME record (request id, pseudonymous subject id, domains, original completion time, phase), without Upstash's own `copy` flag, under
 * the name the copy gives that record (its original time) — record only, the copy's `last` marker is not moved. What it never does: touch the database,
 * restore personal data, create an erasure request, change Upstash, delete anything, or affect the 24-hour approval. Idempotent: a record already in the
 * copy (same request id, phase and time) is skipped. Output: counts and dates only (never an id).
 *
 *   KV_REST_API_URL=… KV_REST_API_TOKEN=… TOMBSTONE_COPY_*=… node scripts/tombstone-copy-backfill.mjs            DRY RUN (default)
 *   … node scripts/tombstone-copy-backfill.mjs --execute                                                          writes, then reads the copy again
 */
import { isMainModule } from './lib/is-main.mjs';

const RETENTION_MS = 40 * 86400000;
const key = (/** @type {any} */ e) => `${e.requestId}|${e.phase}|${e.completedAt}`;
const day = (/** @type {string} */ iso) => String(iso).slice(0, 16).replace('T', ' ');

/**
 * @param {{ kvSnapshot: () => Promise<{ entries: any[] }>, copy: { snapshot: () => Promise<{ entries: any[], tampered?: number, truncated?: boolean }>, rewrite: (t: any) => Promise<void> } }} deps
 * @param {{ execute?: boolean, now?: number }} [opts]
 */
export async function backfill({ kvSnapshot, copy }, { execute = false, now = Date.now() } = {}) {
  const kv = await kvSnapshot();
  const before = await copy.snapshot();
  if (Number(before.tampered || 0) > 0 || before.truncated) return { ok: false, code: 'COPY_NOT_TRUSTED', tampered: Number(before.tampered || 0), truncated: Boolean(before.truncated) };
  const inCopy = new Set(before.entries.map(key));
  const missing = kv.entries.filter((e) => !inCopy.has(key(e)));
  const plan = missing.map((e) => ({ phase: e.phase, completedAt: e.completedAt, expiresAt: new Date(Date.parse(e.completedAt) + RETENTION_MS).toISOString(),
    kvNote: e.copy || null, expired: now - Date.parse(e.completedAt) >= RETENTION_MS }));
  const out = { ok: true, mode: execute ? 'execute' : 'dry-run', kvRecords: kv.entries.length, copyRecords: before.entries.length, missingInCopy: missing.length,
    missing: plan.map((p) => ({ phase: p.phase, completedAt: day(p.completedAt), upstashExpiresAt: day(p.expiresAt), upstashNote: p.kvNote })), written: 0, verified: 0 };
  if (!execute || !missing.length) return out;
  for (const e of missing) {
    const record = { ...e }; delete record.copy;   // the record as the site writes it to the copy (Upstash's `copy` flag is Upstash's own note)
    await copy.rewrite(record); out.written += 1;
  }
  const after = new Set((await copy.snapshot()).entries.map(key));
  out.verified = missing.filter((e) => after.has(key(e))).length;
  if (out.verified !== missing.length) out.ok = false;
  return out;
}

async function main() {
  const execute = process.argv.includes('--execute');
  if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) { console.log(JSON.stringify({ ok: false, code: 'KV_VARS_MISSING' })); process.exit(2); }
  const C = await import('../api/_services/erasure-tombstone-copy.js');
  const cfg = C.copyConfig(process.env);
  if (!cfg.enabled) { console.log(JSON.stringify({ ok: false, code: cfg.invalid ? `COPY_CONFIG_${cfg.reason}` : 'COPY_VARS_MISSING' })); process.exit(2); }
  const T = await import('../api/_services/erasure-tombstones.js');
  const kvStore = T.createErasureTombstones({ requireRemote: true, copy: null });
  const out = await backfill({ kvSnapshot: () => kvStore.snapshot(), copy: C.createTombstoneCopy(cfg) }, { execute });
  console.log(`TOMBSTONE_BACKFILL ${JSON.stringify(out)}`);
  process.exit(out.ok ? 0 : 1);
}

if (isMainModule(import.meta.url)) main().catch((e) => { console.log(JSON.stringify({ ok: false, code: /^[A-Z][A-Z0-9_]{1,40}$/.test(String(e?.code)) ? e.code : (e?.name || 'ERROR') })); process.exit(1); });
