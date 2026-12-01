// @ts-check
/**
 * R11 phase B — the browser side of the case-work narrative (api/_services/casework-narrative.js). The server says which mode serves each answer:
 *   « sealed-row »  (LAB) the texts travel with the form to the main API, which seals them in its rows;
 *   « hds »         (deployed, module ported) the main API refuses every text: the form first records the codes, receives a `narrativeRef`, then this
 *                   module stores the text DIRECTLY at the HDS service with a single-use ticket bound to that one case (src/lib/hdsClient.js);
 *   « refused »     nothing narrative is offered.
 * Nothing is cached in the browser; nothing rides in an address.
 */
import { hdsRequest } from '@/lib/hdsClient';

const CAP = 'pro.case_management';

/** store one text at the HDS service @param {{ side: 'pro' | 'citizen', caseId: string, ref: string, visibility?: 'INTERNAL' | 'CITIZEN', body: string }} a */
export async function putNarrative(a) {
  const text = String(a.body || '').trim();
  if (!text) return null;
  return hdsRequest(CAP, '/v1/casework/narratives', { method: 'POST', side: a.side, caseId: a.caseId, body: { ref: a.ref, visibility: a.visibility || 'INTERNAL', body: text } });
}

/** the texts of one case (the person: the ones written for them) as a map ref → { body, visibility, at } @param {{ side: 'pro' | 'citizen', caseId: string }} a */
export async function listNarratives(a) {
  const out = await hdsRequest(CAP, '/v1/casework/narratives', { side: a.side, caseId: a.caseId });
  /** @type {Record<string, { body: string, visibility: string, at: string, author: string }>} */
  const map = {};
  for (const x of out?.items || []) map[x.ref] = { body: x.body, visibility: x.visibility, at: x.at, author: x.author };
  return map;
}

/**
 * send a case-work action: in « hds » mode the text is removed from the request and stored at the HDS service under the reference the server returns.
 * @param {(body: any) => Promise<any>} post @param {any} body @param {{ mode: string, side: 'pro' | 'citizen', caseId?: string, textField: string, visibility?: 'INTERNAL' | 'CITIZEN' }} o
 */
export async function postWithNarrative(post, body, o) {
  const text = String(body?.[o.textField] || '').trim();
  if (o.mode !== 'hds') return post(body);
  const out = await post({ ...body, [o.textField]: undefined });
  const caseId = o.caseId || out?.caseId;
  if (text && out?.narrativeRef && caseId) await putNarrative({ side: o.side, caseId, ref: out.narrativeRef, visibility: o.visibility, body: text });
  return out;
}
