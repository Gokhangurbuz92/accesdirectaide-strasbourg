// @ts-check
/**
 * R12.1 (D1-§12-08) — API version negotiation for the versioned public contracts (first: GET /api/public/interop). Pure.
 *
 * Rules (backward compatibility):
 *   - a client asks with the `Accept-Version` header (or `?v=` where a header cannot be set); nothing asked = the current version;
 *   - within a major version fields may be ADDED, never removed or renamed (contract tests freeze each version's fields, e.g. INTEROP_V1_CONTRACT);
 *   - a breaking change is a new major version served next to the old one; the old one is announced with `Deprecation: true` and a `Sunset` date
 *     before it is removed;
 *   - an unknown version is refused (406 API_VERSION_NOT_SUPPORTED with the supported list) — never answered silently with another shape.
 * The rest of the API (session-bound routes of the web app and the mobile shells, which share one deployment) is versioned by the deployment itself;
 * api/index.js is byte-pinned by the S1B scope guard, so negotiation is applied per handler, not in the router.
 */

export const API_VERSIONS = Object.freeze({ current: '1', supported: Object.freeze(['1']), deprecated: Object.freeze(/** @type {Record<string, string>} */ ({})) });

/** '1', 'v1', '1.0' → '1'; anything else → null @param {unknown} v */
function normalize(v) {
  const m = /^v?(\d{1,3})(?:\.0)?$/i.exec(String(v ?? '').trim());
  return m ? String(Number(m[1])) : null;
}

/**
 * @param {{ headers?: Record<string, unknown>, query?: Record<string, unknown> }} req
 * @param {{ supported?: readonly string[], current?: string }} [versions]
 * @returns {{ ok: true, version: string } | { ok: false, status: 406, error: 'API_VERSION_NOT_SUPPORTED', supported: string[] }}
 */
export function negotiateApiVersion(req, versions = API_VERSIONS) {
  const supported = versions.supported || API_VERSIONS.supported;
  const raw = req?.headers?.['accept-version'] ?? req?.query?.v;
  if (raw === undefined || raw === null || raw === '') return { ok: true, version: versions.current || API_VERSIONS.current };
  const v = normalize(Array.isArray(raw) ? raw[0] : raw);
  if (v && supported.includes(v)) return { ok: true, version: v };
  return { ok: false, status: 406, error: 'API_VERSION_NOT_SUPPORTED', supported: [...supported] };
}

/**
 * @param {{ setHeader?: (k: string, v: string) => unknown }} res @param {string} version
 * @param {{ deprecated?: Record<string, string> }} [versions] deprecated: version → sunset date (YYYY-MM-DD)
 */
export function applyVersionHeaders(res, version, versions = API_VERSIONS) {
  res.setHeader?.('X-ADA-API-Version', version);
  res.setHeader?.('Vary', 'Accept-Version');
  const sunset = versions.deprecated?.[version];
  if (sunset) {
    res.setHeader?.('Deprecation', 'true');
    res.setHeader?.('Sunset', new Date(`${sunset}T00:00:00Z`).toUTCString());
  }
}
