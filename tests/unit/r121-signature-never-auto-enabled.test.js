/**
 * R12.1 D1-§8-18 — « Never auto-enable a signature feature that fails the legal matrix or uses a non-approved storage path. »
 *
 * The legal matrix is CONTROL/master/completion/RESEARCH_TO_IMPLEMENTATION_2026-12-01/SIGNATURE_DECISION_MATRIX.md § 2–3 (owner decision D-2026-12-01-04:
 * native acknowledgement and recorded paper signature only; no advanced / qualified signature; no provider). This file pins it to the code, so that a
 * new type, intent, evidence level, provider switch or storage path cannot appear (or open by an environment value) without failing here:
 *   1. the matrix, row by row, equals src/lib/caseDocumentPolicy.js (types, intents, required signers, legal level; the institution form stays unavailable);
 *   2. the evidence levels are the two of the 0066 CHECK — and every INSERT of the service writes one of them as a literal (never a caller's value);
 *   3. no signature provider / QTSP switch is read anywhere in the server code, and no capability is a signature capability of its own;
 *   4. the routes that carry acknowledgements stay closed in Production / Preview whatever ADA_CAPABILITIES_OPEN says, until the HDS attestation exists
 *      (and a malformed or expired attestation opens nothing) — nothing turns them on automatically;
 *   5. storage: deployed (or with the HDS gateway not ready) the paper-scan upload is refused BEFORE any database access — it never falls back to the
 *      LAB ProtectedStore; an intent outside the matrix is refused (with the paper alternative), and a representative is never accepted.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../api/_services/case-documents.js', () => ({
  openVersion: vi.fn(async () => ({ v: { id: 'v1', documentId: 'd1', documentTypeCode: 'COMPTE_RENDU_COORDINATION', status: 'FINALISED', documentStatus: 'ACTIVE', contentSha256: 'a'.repeat(64), prefillProvenance: [{ kind: 'meta', audience: 'CITIZEN', language: 'fr' }] },
    c: { id: 'c1', structureId: 's1', ownerCitizenId: 'u1' } })),
  verifyVersion: vi.fn(async () => ({ ok: true })),
}));

const { DOCUMENT_TYPES, EVIDENCE_LEVELS, INTENTS, UNAVAILABLE_TYPES, SIGNER_KINDS } = await import('../../src/lib/caseDocumentPolicy.js');
const { CAPABILITIES, capabilitiesOfRoute, closedCapabilityOfRoute } = await import('../../api/_utils/capabilities.js');
const ack = await import('../../api/_services/case-acknowledgements.js');

/** SIGNATURE_DECISION_MATRIX.md § 3 — type → { intents permitted natively, required signers per intent, legal level } */
const MATRIX = {
  COMPTE_RENDU_ENTRETIEN: { intents: ['CONFIRM_READ'], required: {}, legal: 'INFORMATIVE' },
  NOTE_SITUATION: { intents: ['CONFIRM_READ'], required: {}, legal: 'INFORMATIVE' },
  RAPPORT_SOCIAL: { intents: ['CONFIRM_READ'], required: {}, legal: 'INFORMATIVE_PERSON_INFORMED' },
  COMPTE_RENDU_COORDINATION: { intents: [], required: {}, legal: 'INTERNAL_NO_ACK' },
  PROJET_ACCOMPAGNEMENT: { intents: ['AGREE_CONTENT', 'CONFIRM_READ'], required: { AGREE_CONTENT: ['CITIZEN', 'PROFESSIONAL'] }, legal: 'AGREEMENT_EVIDENCE_PAPER_IF_FORMAL' },
  BILAN_INTERMEDIAIRE: { intents: ['CONFIRM_READ', 'AGREE_CONTENT'], required: { AGREE_CONTENT: ['CITIZEN'] }, legal: 'AGREEMENT_EVIDENCE' },
  BILAN_FIN: { intents: ['CONFIRM_READ', 'AGREE_CONTENT'], required: { AGREE_CONTENT: ['CITIZEN'] }, legal: 'AGREEMENT_EVIDENCE' },
  DEMANDE_TRANSMISSION: { intents: [], required: {}, legal: 'INTERNAL_NO_ACK' },
  RECAP_CITOYEN: { intents: ['ACKNOWLEDGE_RECEIPT', 'CONFIRM_READ'], required: {}, legal: 'RECEIPT' },
  ATTESTATION_PRESENCE: { intents: ['ACKNOWLEDGE_RECEIPT'], required: {}, legal: 'RECEIPT' },
  OUTIL_SUIVI: { intents: ['CONFIRM_READ'], required: {}, legal: 'INFORMATIVE' },
};
const ACK_ROUTES = ['pro/case-documents', 'citizen/case-documents'];
const PROD = { VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: Object.keys(CAPABILITIES).join(',') };
const PREVIEW = { ...PROD, VERCEL_ENV: 'preview' };

function files(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== 'node_modules' && n !== 'tests') files(p, out); } else if (/\.(js|mjs|ts)$/.test(n) && !/\.test\./.test(n)) out.push(p);
  }
  return out;
}

describe('D1-§8-18 — the signature / acknowledgement features follow the legal matrix and are never auto-enabled', () => {
  it('1. every document type equals its matrix row (intents, required signers, legal level); nothing else is offered', () => {
    expect(Object.keys(DOCUMENT_TYPES).sort()).toEqual(Object.keys(MATRIX).sort());
    for (const [type, row] of Object.entries(MATRIX)) {
      const p = DOCUMENT_TYPES[type];
      expect([...p.intents].sort(), type).toEqual([...row.intents].sort());
      expect(p.requiredSigners, type).toEqual(row.required);
      expect(p.legal, type).toBe(row.legal);
      for (const i of p.intents) expect(INTENTS).toContain(i);
    }
    // the institution's own form: « not available » in the matrix — listed as unavailable, never a type
    expect(UNAVAILABLE_TYPES).toEqual(['FORMULAIRE_INSTITUTION']);
    expect(DOCUMENT_TYPES.FORMULAIRE_INSTITUTION).toBeUndefined();
    expect(SIGNER_KINDS).not.toContain('PARTNER');
  });

  it('2. the evidence levels are exactly the two of the 0066 CHECK, and the service writes them as literals only', () => {
    expect([...EVIDENCE_LEVELS]).toEqual(['NATIVE_ACKNOWLEDGEMENT', 'PAPER_RECORDED']);
    const mig = readFileSync('drizzle/0066_r11_casework_allocation.sql', 'utf8');
    expect(mig).toContain(`CHECK ("evidenceLevel" IN ('NATIVE_ACKNOWLEDGEMENT', 'PAPER_RECORDED'))`);
    const src = readFileSync('api/_services/case-acknowledgements.js', 'utf8');
    const inserts = src.split('INSERT INTO "AcknowledgementRequest"').slice(1).map((s) => s.slice(0, 900));
    expect(inserts.length).toBeGreaterThanOrEqual(3);
    for (const ins of inserts) expect(ins).toMatch(/VALUES \([^)]*'(NATIVE_ACKNOWLEDGEMENT|PAPER_RECORDED)'/s);
    expect(src).not.toMatch(/evidenceLevel[^\n]*input\?\./);
    expect(src).not.toMatch(/\b(QUALIFIED|ADVANCED)_(SIGNATURE|ELECTRONIC)/);
  });

  it('3. no signature provider / QTSP switch exists in the server code, and no capability is a signature capability', () => {
    const offenders = files('api').filter((f) => /process\.env\.[A-Z_]*(SIGNATURE|QTSP|DOCUSEAL|DOCUMENSO|YOUSIGN|DOCUSIGN|ESIGN)|['"`](ADA_)?(SIGNATURE_PROVIDER|QTSP_[A-Z_]+|DOCUSEAL_[A-Z_]+|DOCUMENSO_[A-Z_]+|YOUSIGN_[A-Z_]+)['"`]/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
    expect(Object.keys(CAPABILITIES).filter((n) => /sign/i.test(n))).toEqual([]);
    // the acknowledgement routes are served under the case-management capability only (HDS-bound) — no dedicated switch to flip
    for (const r of ACK_ROUTES) expect(capabilitiesOfRoute(r)).toEqual(['pro.case_management']);
    expect(CAPABILITIES['pro.case_management']).toMatchObject({ aipd: 'out', requiresHds: true });
  });

  it('4. Production / Preview: listing every capability does not open the acknowledgement routes without a valid HDS attestation', () => {
    for (const env of [PROD, PREVIEW, { ...PROD, ADA_HDS_CERTIFIED_HOSTING: 'HDS1:host:CERT-1:2020-01-01:' + 'a'.repeat(64) }, { ...PROD, ADA_HDS_CERTIFIED_HOSTING: 'yes' }]) {
      for (const r of ACK_ROUTES) expect(closedCapabilityOfRoute(r, env), `${r} ${env.VERCEL_ENV} ${env.ADA_HDS_CERTIFIED_HOSTING || ''}`).toBe('pro.case_management');
    }
    // a valid attestation alone still does not open them deployed: the HDS gateway and the ported module are needed too (G14-R3)
    const attested = { ...PROD, ADA_HDS_CERTIFIED_HOSTING: 'HDS1:host:CERT-1:2099-12-31:' + 'a'.repeat(64) };
    for (const r of ACK_ROUTES) expect(closedCapabilityOfRoute(r, attested)).toBe('pro.case_management');
  });

  it('5a. storage: deployed, a paper scan is refused before any database access (never the LAB store as a fallback)', async () => {
    const db = { transaction: vi.fn(() => { throw new Error('database touched'); }), execute: vi.fn(() => { throw new Error('database touched'); }) };
    const scanBase64 = Buffer.from('%PDF-1.4 test').toString('base64');
    for (const env of [{ VERCEL_ENV: 'production' }, { VERCEL_ENV: 'preview' }]) {
      const r = await ack.recordPaper('v1', { signerKind: 'CITIZEN', intent: 'AGREE_CONTENT', signedOn: '2026-01-02', scanBase64, scanMime: 'application/pdf' }, { userId: 'p1' }, { db, env });
      expect(r).toMatchObject({ ok: false, status: 422, code: 'BODY_AT_HDS' });
    }
    expect(db.transaction).not.toHaveBeenCalled();
    expect(db.execute).not.toHaveBeenCalled();
  });

  it('5b. an intent outside the matrix is refused (paper stays possible); a representative is never accepted', async () => {
    const tx = { execute: vi.fn(async () => ({ rows: [] })) };
    const db = { transaction: async (cb) => cb(tx) };
    const r = await ack.requestAcknowledgement('v1', { intent: 'AGREE_CONTENT', signers: [{ kind: 'CITIZEN' }] }, { userId: 'p1', structureId: 's1' }, { db });
    expect(r).toMatchObject({ ok: false, status: 422, code: 'INTENT_NOT_ALLOWED' });
    expect(r.message).toMatch(/papier/);
    expect(tx.execute.mock.calls.some(([q]) => JSON.stringify(q).includes('INSERT INTO'))).toBe(false);
    expect(await ack.representativeAuthority('u1', 'u2')).toMatchObject({ verified: false, reason: 'NO_VERIFIED_AREA_FOR_CASE_DOCUMENTS' });
  });
});
