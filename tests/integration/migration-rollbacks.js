// Shared by the migration up → down → up tests (not a test file itself).
// drizzle's migrator re-applies only what is later than the NEWEST recorded migration: to roll migration N back and see it re-applied,
// every migration journaled after N must be rolled back first, newest first. Listing drizzle/rollback/ instead of pinning the files by hand
// keeps those tests true when a new migration (with its rollback) is added; a later migration WITHOUT a rollback still fails them (its row
// stays the newest, so `up` re-applies nothing), and g14-migrations-0060-0062-db checks one rollback per later journal entry.
import fs from 'node:fs';

/** @param {number} n migration number (e.g. 55) @returns {string[]} drizzle/rollback/NNNN_down.sql of every migration after n, newest first */
export function rollbacksAfter(n) {
  return fs.readdirSync('drizzle/rollback')
    .filter((f) => /^\d{4}_down\.sql$/.test(f) && Number(f.slice(0, 4)) > n)
    .sort().reverse()
    .map((f) => `drizzle/rollback/${f}`);
}
