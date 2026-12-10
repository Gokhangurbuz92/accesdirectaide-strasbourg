/**
 * A18 (owner decision 09/12/2026; docs/adr/ADR-024-first-party-audience-measurement.md) — the browser side of the first-party, cookieless audience
 * measurement. On each route change it sends { p: <route template>, l: <UI language> } to POST /api/public/hit, and NOTHING when:
 *   - the build flag is off (frontendEnv.flags.audienceMeasurement: VITE_AUDIENCE_MEASUREMENT=on, never in mock mode; R13: no longer tied to the beta flag — the server's capability + surface decide, /api/status) — the default;
 *   - the page is in a section that is never measured (src/lib/audienceRoutes.js EXCLUDED_PREFIXES: /compte, /pro, /admin, /institution, /partage, …);
 *   - the browser says Do Not Track or Global Privacy Control, or the person objected on this device (src/lib/audienceObjection.js).
 * No cookie, no localStorage identifier, no fingerprint: the body holds a template of the public allow-list (never an id, a slug or a query string) and
 * one of six language codes. The request carries only the CSRF header the site already uses (the server refuses state-changing requests without it).
 */
import { audienceLang, isExcludedPath, routeTemplate } from './audienceRoutes.js';
import { hasObjectedToAudience } from './audienceObjection.js';

export const HIT_API = '/api/public/hit';

/** Do Not Track or Global Privacy Control is set @param {any} [nav] @param {any} [win] */
export function privacySignal(nav = globalThis.navigator, win = globalThis.window) {
  const dnt = String(nav?.doNotTrack ?? win?.doNotTrack ?? nav?.msDoNotTrack ?? '');
  return dnt === '1' || dnt.toLowerCase() === 'yes' || nav?.globalPrivacyControl === true;
}

/**
 * The body to send for this page, or null when nothing may be sent.
 * @param {string} pathname @param {string} lang
 * @param {{ enabled: boolean, nav?: any, win?: any, objected?: boolean }} opts
 * @returns {{ p: string, l: string } | null}
 */
export function hitFor(pathname, lang, { enabled, nav, win, objected = hasObjectedToAudience() }) {
  if (enabled !== true || objected || privacySignal(nav, win)) return null;
  if (typeof pathname !== 'string' || isExcludedPath(pathname)) return null;
  return { p: routeTemplate(pathname), l: audienceLang(lang) };
}

/**
 * Sends one hit, fire and forget (the page never waits for it nor shows an error). Returns whether a request was sent.
 * @param {string} pathname @param {string} lang
 * @param {{ enabled: boolean, fetchImpl: (url: string, init: RequestInit) => Promise<Response>, nav?: any, win?: any, objected?: boolean }} opts
 */
export async function sendHit(pathname, lang, { fetchImpl, ...opts }) {
  const body = hitFor(pathname, lang, opts);
  if (!body) return false;
  try {
    await fetchImpl(HIT_API, { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return true;
  } catch { return false; }
}
