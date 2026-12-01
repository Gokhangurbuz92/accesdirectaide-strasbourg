// @ts-nocheck
import logger from '../../_utils/logger.js';
import { requireProAuth, requireProStructureContext } from '../../_utils/auth.js';
import { withCapability } from '../../_utils/capabilities.js';
import { withProRateLimit } from '../../_utils/pro-rate-limit.js';
import { assistant, falc, functionsDescriptor, inconsistencies, recordReview, synthesize, translate } from '../../_services/pro-intelligence.js';

/**
 * R11-E2 (directive 03 §16; directive 01 §7.3, §11D) — ADA Intelligence for professionals (LAB only: capability ai.pro_intelligence is never openable
 * in Production or Preview; ai.processing and pro.case_management are required too). Every result is a DRAFT for the professional's review: nothing is
 * stored, sent, published or signed. Local model only (api/_services/pro-intelligence.js).
 *   GET  ?view=functions
 *   POST { action: 'assistant', question }
 *   POST { action: 'interview_prep' | 'pathway_summary' | 'inconsistencies', caseId }
 *   POST { action: 'translate', text, lang } | { action: 'falc', text }
 *   POST { action: 'review', caseId?, function, decision: 'used_after_review' | 'discarded', inputHash? }
 * Texts never ride in an address and are never logged.
 */
async function handler(req, res) {
  res.setHeader?.('Cache-Control', 'no-store');
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  const send = (out) => { const b = { ...out }; delete b.ok; delete b.status; return out.ok === false ? res.status(out.status || 400).json({ error: out.code, message: out.message }) : res.status(out.status || 200).json(b); };
  try {
    if (req.method === 'GET') return req.query?.view === 'functions' ? res.status(200).json(functionsDescriptor()) : res.status(400).json({ error: 'INVALID_VIEW' });
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    switch (b.action) {
      case 'assistant': return send(await assistant(b.question, ctx));
      case 'interview_prep': case 'pathway_summary': return send(await synthesize(b.action, b.caseId, ctx));
      case 'inconsistencies': return send(await inconsistencies(b.caseId, ctx));
      case 'translate': return send(await translate(b.text, String(b.lang || ''), ctx));
      case 'falc': return send(await falc(b.text, ctx));
      case 'review': return send(await recordReview(b.caseId || null, b, ctx));
      default: return res.status(400).json({ error: 'INVALID_ACTION' });
    }
  } catch (error) {
    logger.error({ err: { name: error?.name } }, '[ProIntelligence] failed');
    return res.status(500).json({ error: 'INTELLIGENCE_FAILED' });
  }
}

export default withCapability(['ai.processing', 'ai.pro_intelligence', 'pro.case_management'], requireProAuth(withProRateLimit('pro.intelligence', handler, { action: 'PRO_AI', methods: ['POST'] })));
