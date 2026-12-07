// D3-§29-01 (07/12/2026): per-request time limit for every Upstash REST client (KV, rate limit, search cache, log store, OpenFisca quota, admin).
// A signal FACTORY: @upstash/redis rethrows the abort only when `signal` is a function — a shared AbortSignal would turn the abort into a silent null
// result. No imports: safe from any module (log-store is used by the logger).
export const KV_REQUEST_TIMEOUT_MS = 5000;
/** @param {{ url: string | undefined, token: string | undefined }} c */
export function kvClientOptions(c) {
  return { url: c.url, token: c.token, signal: () => AbortSignal.timeout(KV_REQUEST_TIMEOUT_MS) };
}
