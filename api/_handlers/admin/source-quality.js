// @ts-nocheck
import logger from '../../_utils/logger.js';
import { db } from '../../../src/db/index.js';
import { adminGate } from '../../_utils/admin-gate.js';
import { listQuality, reviewItem, setPublication, runSourceQuality } from '../../_services/verification/source-quality.js';

/**
 * R11-E2 (OPP-06/24, O004; D3 §19) — the source-quality items of the review queue (raised by the veille's audit stage) and the public contradiction register.
 *   GET  ?status=open|resolved|dismissed|all          the items (origin source-quality), with their explained notice
 *   POST { action: 'review', id, decision: 'resolved'|'dismissed', note }               a named administrator (MFA) decides; journalised
 *   POST { action: 'publish', id, text, publisher?, resolution? } | { action: 'unpublish', id }   the public register (reviewed, neutral, non-personal only)
 *   GET  ?view=translations                           OPP-11 / O020: per record and language, the French reference of the translation, STALE / MISSING / CURRENT, machine draft or reviewed
 *   POST { action: 'scan' }                                                            runs the pass now (no archive: register conflicts, freshness, successors, courts)
 * Nothing here publishes or withdraws a record; the chain's sole writer stays content-verification.js.
 */
export default async function handler(req, res) {
  res.setHeader?.('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      if (!(await adminGate(req, res))) return undefined;
      if (req.query?.view === 'translations') return res.status(200).json(await translationsFreshness());
      const status = ['open', 'resolved', 'dismissed', 'all'].includes(String(req.query?.status || 'open')) ? String(req.query?.status || 'open') : 'open';
      return res.status(200).json({ items: await listQuality(db, { status }) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const admin = await adminGate(req, res, { write: true });
    if (!admin) return undefined;
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const send = (out) => (out.ok ? res.status(out.status || 200).json(out) : res.status(out.status || 400).json({ error: out.code }));
    switch (b.action) {
      case 'review': return send(await reviewItem(db, b.id, { decision: b.decision, note: b.note }, admin));
      case 'publish': return send(await setPublication(db, b.id, { publish: true, text: b.text, publisher: b.publisher, resolution: b.resolution }, admin));
      case 'unpublish': return send(await setPublication(db, b.id, { publish: false }, admin));
      case 'scan': {
        const fs = await import('node:fs'); const path = await import('node:path');
        let register = null;
        try { register = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/rules/rights-rules.v1.json'), 'utf8')); } catch { register = null; }
        return res.status(200).json({ ok: true, summary: await runSourceQuality({ db, register }) });
      }
      default: return res.status(400).json({ error: 'INVALID_ACTION' });
    }
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[SourceQuality] failed');
    return res.status(500).json({ error: 'SOURCE_QUALITY_FAILED' });
  }
}

/** R11-E2 (OPP-11 / O020): every translation file against its CURRENT French record (published records only; a withdrawn record has no translation) */
async function translationsFreshness() {
  const fs = await import('node:fs'); const path = await import('node:path');
  const { eq } = await import('drizzle-orm');
  const { KINDS, translationFreshness } = await import('../../lib/contentTranslation.js');
  const { TARGET_LANGUAGES } = await import('../../../src/i18n/languages.js');
  const { TABLES, publicRecord, translationFile } = await import('../translations.js');
  const out = []; const totals = { CURRENT: 0, STALE: 0, MISSING: 0, machineDraft: 0, reviewed: 0 };
  for (const kind of KINDS) {
    const dir = path.join(process.cwd(), 'data', 'translations', kind);
    const slugs = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).slice(0, 500) : [];
    for (const slug of slugs) {
      const t = TABLES[kind].table;
      const [row] = await db.select().from(t).where(eq(t.slug, slug)).limit(1);
      const record = publicRecord(kind, row);
      if (!record) { out.push({ kind, slug, published: false }); continue; }
      const languages = translationFreshness(translationFile(kind, slug), kind, record, TARGET_LANGUAGES);
      for (const l of Object.values(languages)) { totals[l.state] += 1; if (l.state !== 'MISSING') totals[l.machineDraft ? 'machineDraft' : 'reviewed'] += 1; }
      out.push({ kind, slug, published: true, languages });
    }
  }
  return { totals, records: out, note: 'Une traduction automatique reste un brouillon tant qu’aucune relecture humaine n’est enregistrée ; une traduction STALE n’est jamais affichée.' };
}
