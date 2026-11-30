// Q05 / B16 (30/11/2026) — connections per process in the PostgreSQL pool. Default 5 (unchanged). DB_POOL_MAX (an integer 1–20) overrides it, for a LAB
// measurement or a deliberate hosting decision: on serverless hosting every instance has its own pool, so instances × DB_POOL_MAX must stay under the
// database's connection limit (Neon: use the pooled endpoint). Anything else (empty, text, 0, > 20) keeps the default — a typo never opens 500 connections.
export const DEFAULT_POOL_MAX = 5;
export const POOL_MAX_CEILING = 20;

/** @param {Record<string, string | undefined>} env @returns {number} */
export function poolMax(env) {
  const raw = String(env?.DB_POOL_MAX ?? '').trim();
  if (!/^\d+$/.test(raw)) return DEFAULT_POOL_MAX;
  const n = Number(raw);
  return n >= 1 && n <= POOL_MAX_CEILING ? n : DEFAULT_POOL_MAX;
}
