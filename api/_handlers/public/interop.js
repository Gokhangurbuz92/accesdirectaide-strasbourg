/**
 * R12.1 (D1-§11B-06, D1-§12-08) — GET /api/public/interop: versioned interop exports of the public directory (read-only, anonymous, open data).
 *   ?format=data-inclusion | hsds | cpsv-ap   (required)
 *   ?country=FR [&territory=FR-67]            jurisdiction (default France); an uncovered one is 404 JURISDICTION_NOT_COVERED (no French record served for it)
 *   ?page=N                                   500 places per page (1-based); the answer says whether more pages exist
 *   Accept-Version: 1 (or ?v=1)               api/lib/api-versioning.js; an unknown version is 406
 * Any other parameter is refused (400 QUERY_PARAMETER_NOT_ACCEPTED). Only places that publicVisibility shows to the public are read (same rule as the
 * directory), with the columns the export needs — never an e-mail or a telephone. CLOSED unless ADA_INTEROP_EXPORT=open: while closed it answers 404 as if
 * the route did not exist and reads nothing. Rate-limited (PUBLIC_INTEROP, 30 / minute / address).
 */
import { checkRateLimit, getClientIp, getRateLimitStatus } from '../../_utils/rateLimit.js';
import logger from '../../_utils/logger.js';
import { applyVersionHeaders, negotiateApiVersion } from '../../lib/api-versioning.js';
import { INTEROP_FORMATS, buildInteropExport, interopOpen, resolveJurisdiction } from '../../lib/interop-export.js';

export const PAGE_SIZE = 500;
const ACCEPTED = new Set(['format', 'country', 'territory', 'page', 'v']);

/** the visible places of one page (production reader) @param {number} page */
async function loadVisibleStructures(page) {
  const [{ db }, { Structure }, { visibleWhere }, { asc }] = await Promise.all([
    import('../../../src/db/index.js'), import('../../../src/db/schema.js'), import('../../lib/publicVisibility.js'), import('drizzle-orm'),
  ]);
  const S = /** @type {any} */ (Structure);
  return db.select({ id: S.id, nom: S.nom, siret: S.siret, type_structure: S.type_structure, description_courte: S.description_courte, adresse: S.adresse,
    code_postal: S.code_postal, ville: S.ville, departement: S.departement, latitude: S.latitude, longitude: S.longitude, site_web: S.site_web, services: S.services,
    services_externes: S.services_externes, source_url: S.source_url, source_url_exact: S.source_url_exact, source_annuaire: S.source_annuaire,
    date_verification: S.date_verification, updatedAt: S.updatedAt })
    .from(S).where(visibleWhere(S, 'structure')).orderBy(asc(S.id)).limit(PAGE_SIZE + 1).offset((page - 1) * PAGE_SIZE);
}

/**
 * @param {any} req @param {any} res
 * @param {{ env?: Record<string, string | undefined>, load?: (page: number) => Promise<any[]>, rateLimit?: (ip: string) => Promise<any>, now?: Date }} [deps]
 */
export default async function handler(req, res, deps = {}) {
  const env = deps.env || process.env;
  if (!interopOpen(env)) return res.status(404).json({ error: 'Not found' });
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader?.('Allow', 'GET, HEAD'); return res.status(405).json({ error: 'Method not allowed' }); }
  const query = req.query || {};
  const extra = Object.keys(query).filter((k) => !ACCEPTED.has(k));
  const format = String(query.format ?? '');
  const page = query.page === undefined ? 1 : Number(query.page);
  if (extra.length || !INTEROP_FORMATS.includes(format) || !Number.isInteger(page) || page < 1 || page > 1000) {
    return res.status(400).json({ error: 'QUERY_PARAMETER_NOT_ACCEPTED', accepted: { format: INTEROP_FORMATS, country: 'FR', territory: 'FR-67', page: '1..1000', v: '1' } });
  }
  const version = negotiateApiVersion(req);
  if (!version.ok) return res.status(version.status).json({ error: version.error, supported: version.supported });
  const jur = resolveJurisdiction(query);
  if (!jur.ok) return res.status(jur.status).json({ error: jur.error, covered: jur.covered });
  const rl = await (deps.rateLimit || ((/** @type {string} */ ip) => checkRateLimit('PUBLIC_INTEROP', ip)))(getClientIp(req));
  if (rl && rl.allowed === false) return res.status(getRateLimitStatus(/** @type {any} */ (rl))).json(rl.error || { error: 'Trop de demandes.', code: 'RATE_LIMITED' });
  try {
    const rows = await (deps.load || loadVisibleStructures)(page);
    const more = rows.length > PAGE_SIZE;
    const body = buildInteropExport(format, rows.slice(0, PAGE_SIZE), { now: deps.now, jurisdiction: jur });
    applyVersionHeaders(res, version.version);
    res.setHeader?.('Cache-Control', 'public, max-age=300, s-maxage=3600');
    return res.status(200).json({ ...body, page, pageSize: PAGE_SIZE, hasMore: more });
  } catch (error) {
    logger.error({ err: { name: /** @type {any} */ (error)?.name } }, '[Interop] export failed');
    return res.status(500).json({ error: 'INTEROP_UNAVAILABLE' });
  }
}
