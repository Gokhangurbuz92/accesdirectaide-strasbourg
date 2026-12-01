// @ts-check
/**
 * R11 phase C — the browser side of the case-document bodies when the server answers « hds » (api/_services/case-document-body.js): the canonical bytes
 * go DIRECTLY between this page and the HDS service (services/hds/src/documents.js) with a single-use ticket bound to the case (professional) or to ONE
 * document version (the person). The main API never sees the body; it records the hash the service returns at finalisation. Nothing is cached.
 */
import { hdsRequest } from '@/lib/hdsClient';
import { canonicalJson } from '@/lib/caseDocumentRender';

const CAP = 'pro.case_management';

/** the body of a version (professional: any version of the case; the person: the version her ticket names) @param {{ side: 'pro' | 'citizen', caseId: string, versionId: string }} a */
export async function getDocumentBody(a) {
  const out = await hdsRequest(CAP, `/v1/casework/documents/${encodeURIComponent(a.versionId)}`, { side: a.side, caseId: a.caseId, ...(a.side === 'citizen' ? { doc: a.versionId } : {}) });
  if (!out) return null;
  return { body: JSON.parse(String(out.body)), text: String(out.body), sha256: String(out.sha256), frozen: out.frozen === true };
}

/** store (or replace) a DRAFT body, in its canonical form @param {{ caseId: string, versionId: string, body: any, audience: string }} a */
export async function putDocumentBody(a) {
  return hdsRequest(CAP, `/v1/casework/documents/${encodeURIComponent(a.versionId)}`, { method: 'PUT', side: 'pro', caseId: a.caseId, body: { body: canonicalJson(a.body), audience: a.audience } });
}

/** in « hds » mode the prefill lines carry {{text}} placeholders for texts held at the HDS service @param {any} body @param {Record<string, { line: number, ref: string }[]>} refs @param {Record<string, { body: string }>} texts */
export function fillRefs(body, refs, texts) {
  const out = structuredClone(body);
  for (const [field, list] of Object.entries(refs || {})) {
    const a = out.answers[field];
    if (!a || !Array.isArray(a.value)) continue;
    for (const r of list) if (typeof a.value[r.line] === 'string') a.value[r.line] = a.value[r.line].replace('{{text}}', texts[r.ref]?.body || '—');
  }
  return out;
}
