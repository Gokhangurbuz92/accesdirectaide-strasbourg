/**
 * A18 (owner decision 09/12/2026; docs/adr/ADR-024-first-party-audience-measurement.md) — POST /api/public/hit: the first-party, cookieless page count.
 *
 * Body: exactly { "p": "<route template>", "l": "<UI language>" } (at most HIT_MAX_BYTES) — any other field is refused (400 FIELD_NOT_ALLOWED, names
 * only). The path is reduced again on the server: a template of the allow-list is kept, anything else (an id, a raw address, an unknown page) becomes
 * 'other'; the language is one of the six site languages or 'other'. Nothing else is read from the request but the address used by the rate limiter
 * (PUBLIC_AUDIENCE_HIT, 60 / minute; the limiter keeps its key for one minute, as for every route) — never stored, never logged here, no user agent,
 * no cookie set or read. Stored: « +1 for (UTC day, template, language) » (api/_services/audience.js). Answers 204 with no body.
 * CLOSED (503 CAPABILITY_NOT_OPEN) while the capability public.audience_measurement is closed (route map api/_utils/capabilities.js, and again here).
 */
import { checkRateLimit, getClientIp, getRateLimitStatus } from '../../_utils/rateLimit.js';
import { requireCapability } from '../../_utils/capabilities.js';
import { OTHER, audienceLang, isAudienceTemplate, routeTemplate } from '../../../src/lib/audienceRoutes.js';

export const HIT_CAPABILITY = 'public.audience_measurement';
export const HIT_MAX_BYTES = 256;
const FIELDS = new Set(['p', 'l']);

/** the stored path of a submitted value: a template as such, a raw address reduced, anything else 'other' @param {unknown} v */
export function storedPath(v) {
  if (isAudienceTemplate(v)) return /** @type {string} */ (v);
  return typeof v === 'string' ? routeTemplate(v) : OTHER;
}

/** @param {any} req @param {any} res @param {{ record?: (path: string, lang: string) => Promise<number>, env?: Record<string, string | undefined> }} [deps] */
export default async function handler(req, res, deps = {}) {
  res.setHeader?.('Cache-Control', 'no-store');
  if (!requireCapability(res, HIT_CAPABILITY, deps.env || process.env)) return undefined;
  if (req.method !== 'POST') { res.setHeader?.('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  const declared = Number(req.headers?.['content-length'] || 0);
  let body = req.body;
  if (typeof body === 'string') { if (body.length > HIT_MAX_BYTES) return res.status(413).json({ error: 'PAYLOAD_TOO_LARGE' }); try { body = JSON.parse(body); } catch { body = null; } }
  if (declared > HIT_MAX_BYTES) return res.status(413).json({ error: 'PAYLOAD_TOO_LARGE' });
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'INVALID_BODY' });
  if (JSON.stringify(body).length > HIT_MAX_BYTES) return res.status(413).json({ error: 'PAYLOAD_TOO_LARGE' });
  const extra = Object.keys(body).filter((k) => !FIELDS.has(k));
  if (extra.length) return res.status(400).json({ error: 'FIELD_NOT_ALLOWED', fields: extra.slice(0, 10).map((k) => String(k).slice(0, 40)) });
  const rl = await checkRateLimit('PUBLIC_AUDIENCE_HIT', getClientIp(req));
  if (rl && rl.allowed === false) return res.status(getRateLimitStatus(/** @type {any} */ (rl))).json(rl.error || { error: 'Trop de demandes.', code: 'RATE_LIMITED' });
  const record = deps.record || (async (/** @type {string} */ p, /** @type {string} */ l) => (await import('../../_services/audience.js')).recordHit(p, l));
  await record(storedPath(body.p), audienceLang(body.l));
  return res.status(204).end();
}
