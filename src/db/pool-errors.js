// Sentry ACCESDIRECTAIDE-WEB-3 (07/12/2026): a pooled connection closed by the database while idle (Neon, or a frozen serverless instance) makes pg emit
// 'error' on the Pool. Without a listener Node turns it into an uncaughtException and the invocation dies. pg already removes the broken client from the
// pool; the next query opens a fresh one. Log only the error code, never the message (it may carry request data).
/** @param {{ on: (...args: any[]) => unknown }} pool (pg Pool: its overloaded on() is typed per event) @param {(line: string) => void} [log] */
export function attachPoolErrorHandler(pool, log = (line) => console.warn(line)) {
  pool.on('error', (/** @type {any} */ err) => {
    log(`[db] idle client error (code ${String(err?.code || 'unknown').slice(0, 40)}); client discarded, pool continues`);
  });
  return pool;
}
