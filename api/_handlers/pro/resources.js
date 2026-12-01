// @ts-nocheck
import { requireProStructureContext } from '../../_utils/auth.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { withCapability } from '../../_utils/capabilities.js';
import { listDirectory, listResources } from '../../_services/pro-resources.js';

/**
 * R11-X — directive 03 §7.8 / §7.9 (api/_services/pro-resources.js). Read only.
 *   GET ?view=resources&kind=LEGISLATION|GUIDANCE|TEMPLATE&q=&page=&lang=   verified official resources and approved trames, with provenance, version,
 *                                                                          verification date (or « inconnue »)
 *   GET ?view=directory&q=&domain=&commune=&page=                          verified services and organisational contacts only (never staff)
 */
const LANGS = ['fr', 'en', 'de', 'tr', 'uk', 'ar'];
async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const q = req.query || {};
  const send = (out) => { const b = { ...out }; delete b.ok; delete b.status; return out.ok === false ? res.status(out.status || 400).json({ error: out.code, message: out.message }) : res.status(out.status || 200).json(b); };
  switch (String(q.view || '')) {
    case 'resources': return send(listResources({ kind: q.kind, q: q.q, page: q.page, lang: LANGS.includes(String(q.lang)) ? String(q.lang) : 'fr' }));
    case 'directory': return send(await listDirectory({ q: q.q, domain: q.domain, commune: q.commune, page: q.page }));
    default: return res.status(400).json({ error: 'INVALID_VIEW' });
  }
}

// no personal data; closed with pro.resource_centre (refused before authentication and any database access while closed)
export default withCapability('pro.resource_centre', withProRdvHandler('pro.resources', handler));
