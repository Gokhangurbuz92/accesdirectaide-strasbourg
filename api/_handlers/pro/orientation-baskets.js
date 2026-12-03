// @ts-nocheck
import { sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.js';
import { requireProStructureContext } from '../../_utils/auth.js';
import { withProRdvHandler } from '../../_utils/with-pro-rdv-handler.js';
import { getCanonicalOrigin } from '../../_utils/site-origin.js';
import { addItem, confirmNeed, createBasket, deleteBasket, getBasket, linkCase, listBaskets, removeItem, searchCatalogue, shareToCase, updateBasket, updateItem } from '../../_services/orientation-basket.js';
import { PROTECTED_SELECTIONS_CAPABILITY, capabilityOpen, closedCapabilityOfRoute, sendCapabilityRefusal, withCapability } from '../../_utils/capabilities.js';
import { LEGAL_BASIS_ART9_NOT_RECORDED, art9NotRecorded, requireLegalBasis } from '../../_services/legal-basis.js';

/**
 * R18 (R31) — « Sélections d'orientation » of the caller's organization (rules in api/_services/orientation-basket.js).
 *   GET                -> my selections (administrators: the organization's)      GET ?id=  -> one selection, items re-read from the public catalogue
 *   POST { action: 'search', q, kinds?, needCodes? }  -> search of the verified catalogue (R12 P8-SEL: POST only — keywords never sit in a URL or an access
 *        log; a GET carrying ?q= is refused, SEARCH_BY_POST, and q is never read)
 *   POST { action: 'create', mode, label, needCodes } | { action: 'update', id, label?, needCodes?, status? } | { action: 'add', id, kind, refId, reasonCode?, reason? }
 *        { action: 'item', id, key, followUp?, reasonCode?, reason? } | { action: 'remove', id, key } | { action: 'link_case', id, caseId|null } | { action: 'share', id }
 *        { action: 'confirm_need', id } | { action: 'delete', id }
 * A read (GET) never renews a selection's retention (lastUsedAt): only the POST actions above do (api/_services/orientation-basket.js).
 * R12 (owner decision 02/12/2026, « Sélections » Decision 1 / 2 C): nothing is read or written until the structure (controller) has recorded its legal
 * basis for pro.orientation_selections (403 LEGAL_BASIS_NOT_RECORDED, api/_services/legal-basis.js); a PROTECTED selection — creating, opening or changing
 * one — additionally needs the declared art. 9(2) condition (403 LEGAL_BASIS_ART9_NOT_RECORDED). Deleting stays possible, before the legal-basis gate too (erasure is never held back), and
 * the list shows a protected selection without its working label while the condition is missing.
 */
const ID_ACTIONS = ['update', 'add', 'item', 'remove', 'link_case', 'share', 'confirm_need'];
const PROTECTED_LABEL = 'Sélection protégée';
async function modeOfBasket(id, ctx) {
  const [row] = (await db.execute(sql`SELECT mode FROM "ProOrientationBasket" WHERE id = ${String(id || '')} AND "structureId" = ${ctx.structureId}`)).rows;
  return row?.mode || null;
}

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const ctx = requireProStructureContext(req, res);
  if (!ctx) return undefined;
  const send = (out) => (out.ok === false
    ? res.status(out.status || 400).json({ error: out.code, message: out.message, ...(out.capability ? { capability: out.capability } : {}), ...(out.found ? { found: out.found } : {}) })
    : res.status(out.status || 200).json((({ ok, status, ...b }) => b)(out)));
  const q = req.query || {};
  const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (req.method === 'GET' && q.q !== undefined) return res.status(400).json({ error: 'SEARCH_BY_POST', message: 'La recherche se fait par POST { action: \'search\' } : les mots-clés ne passent jamais dans l’adresse.' });
  const b = req.method === 'POST' ? (req.body || {}) : {};
  // 02/12/2026 (R12): linking to a followed case and sharing into it read the case and write a note the person sees: case work, so they need the case
  // record capability too (the same predicate as the router uses for pro/cases), checked before any database access. Unlinking stays allowed.
  // R12 AIPD review (03/12/2026): both act on a PROTECTED selection (context C), which also needs its own switch pro.selections_protected.
  if ((b.action === 'link_case' && b.caseId) || b.action === 'share') {
    const closed = closedCapabilityOfRoute('pro/cases') || (capabilityOpen(PROTECTED_SELECTIONS_CAPABILITY) ? null : PROTECTED_SELECTIONS_CAPABILITY);
    if (closed) return sendCapabilityRefusal(res, closed);
  }
  // erasure is never held back (RGPD art. 5(1)(c) and 17): deleting one's selection needs no legal-basis declaration — the service still checks that the
  // caller is the author or an administrator of an active membership (load); every other action stays behind the gate below
  if (req.method === 'POST' && b.action === 'delete') return send(await deleteBasket(b.id, ctx));
  const basis = await requireLegalBasis(ctx, 'pro.orientation_selections');
  if (!basis.ok) return send(basis);
  const art9 = Boolean(basis.declaration.art9Condition);
  const art9Refusal = () => send(art9NotRecorded());
  if (req.method === 'GET') {
    if (q.id) {
      if (!art9 && (await modeOfBasket(q.id, ctx)) === 'PROTECTED') return art9Refusal();
      return send(await getBasket(q.id, ctx));
    }
    const out = await listBaskets(ctx, { status: String(q.status || 'ACTIVE') });
    if (out.ok && !art9) out.baskets = out.baskets.map((x) => (x.mode === 'PROTECTED' ? { ...x, label: PROTECTED_LABEL, locked: LEGAL_BASIS_ART9_NOT_RECORDED } : x));
    return send(out);
  }
  if (!art9 && ((b.action === 'create' && String(b.mode || '') === 'PROTECTED') || (ID_ACTIONS.includes(b.action) && (await modeOfBasket(b.id, ctx)) === 'PROTECTED'))) return art9Refusal();
  switch (b.action) {
    case 'search': return send(await searchCatalogue(ctx, { q: String(b.q || ''), kinds: Array.isArray(b.kinds) ? b.kinds.map(String) : list(b.kinds), needCodes: Array.isArray(b.needCodes) ? b.needCodes.map(String) : [] }));
    case 'create': return send(await createBasket(ctx, b));
    case 'confirm_need': return send(await confirmNeed(b.id, ctx));
    case 'update': return send(await updateBasket(b.id, ctx, b));
    case 'add': return send(await addItem(b.id, ctx, b));
    case 'item': return send(await updateItem(b.id, ctx, b));
    case 'remove': return send(await removeItem(b.id, ctx, String(b.key || '')));
    case 'link_case': return send(await linkCase(b.id, ctx, b.caseId || null));
    case 'share': {
      const [s] = (await db.execute(sql`SELECT nom FROM "Structure" WHERE id = ${ctx.structureId}`)).rows;
      return send(await shareToCase(b.id, ctx, { structureName: s?.nom || '', origin: getCanonicalOrigin(req) }));
    }
    default: return res.status(400).json({ error: 'INVALID_ACTION' });
  }
}

// R45 / ENG-LR-6: outside the AIPD — refused before authentication and any database access while the capability is closed (api/_utils/capabilities.js)
export default withCapability('pro.orientation_selections', withProRdvHandler('pro.orientation-baskets', handler));
