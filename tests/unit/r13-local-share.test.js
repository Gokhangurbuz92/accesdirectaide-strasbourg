/**
 * R13 C12 — « Partager sans compte »: the summary travels inside the link fragment (src/lib/localShare.js), built from the same sanitised contract as
 * POST /api/share/create, and is re-validated as untrusted input when /partage decodes it.
 */
import { inflateRawSync } from 'node:zlib';
import { deflateSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildAssessment } from '../../api/lib/assessmentContract.js';
import { UNSUPPORTED_RIGHTS } from '../../api/lib/diagnosticAssessment.js';
import { sanitizeResultsForStorage as apiSanitize } from '../../api/lib/shareResults.js';
import { sanitizeResultsForStorage } from '../../src/lib/rules/shareResults.js';
import { shareableResults } from '../../src/lib/assessmentLabels.js';
import { localShareOpened } from '../../src/lib/publicBeta.js';
import {
  LOCAL_SHARE_PATH, MAX_DECODED_BYTES, MAX_FRAGMENT_CHARS, QR_MAX_URL_CHARS, decodeLocalShare, encodeLocalShare, localShareUrl, qrAvailable,
} from '../../src/lib/localShare.js';

const NOW = new Date('2026-12-09T10:00:00Z');
const ANSWERS = { birthDate: '1992-03-10', householdSize: 1, territory: '67000', income: { salary: 1234 }, housing: { status: 'tenant', rent: 480 } };
const SITUATION = { birthDate: '1992-03-10', salary: 1234, rent: 480, housingStatus: 'tenant', householdSize: 1, zipCode: '67000', employmentStatus: 'employee' };
const results = () => ({
  assessment: { ...buildAssessment({ answers: ANSWERS, unsupportedRights: UNSUPPORTED_RIGHTS }), referenceDate: '2026-12-01' },
  provenance: { source: 'moteur-local', engineVersion: 'ada-rules-2026.12', referenceDate: '2026-12-01' },
  period: '2026-12',
  meta: { source: 'local', engineVersion: 'ada-rules-2026.12', referenceDate: '2026-12-01', requestId: 'req-123' },
});
const b64url = (bytes) => Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const craft = (doc) => `v1.${b64url(deflateSync(strToU8(JSON.stringify(doc))))}`;
const inflateFragment = (fragment) => JSON.parse(Buffer.from(inflateRawSync(Buffer.from(fragment.slice(3), 'base64url'))).toString('utf8'));

describe('the API keeps the same sanitiser', () => {
  it('api/lib/shareResults re-exports the shared pure module', () => {
    expect(apiSanitize).toBe(sanitizeResultsForStorage);
  });
  it('localShareOpened: open outside the beta, CLOSED in a beta build unless it names « local_share » (audit 09/12/2026)', () => {
    const sub = { accountsScope: 'booking', proSelfRegistration: false, accountsExtras: [] };
    expect(localShareOpened(false, [], sub)).toBe(true);
    expect(localShareOpened(true, [], sub)).toBe(false);
    expect(localShareOpened(true, ['diagnostic', 'documents', 'accounts'], { ...sub, accountsScope: 'full' })).toBe(false);
    expect(localShareOpened(true, ['local_share'], sub)).toBe(true);
  });
});

describe('encode / decode round trip', () => {
  it('decodes to the sanitised contract, with creation date and engine/reference date', () => {
    const enc = encodeLocalShare(shareableResults(results()), { now: NOW });
    expect(enc.ok).toBe(true);
    expect(enc.fragment.startsWith('v1.')).toBe(true);
    expect(enc.fragment).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    const dec = decodeLocalShare(`#${enc.fragment}`, { now: NOW });
    expect(dec.ok).toBe(true);
    expect(dec.value.createdAt).toBe('2026-12-09T10:00:00.000Z');
    expect(dec.value.referenceDate).toBe('2026-12-01');
    expect(dec.value.engineVersion).toBe('ada-rules-2026.12');
    const expected = sanitizeResultsForStorage(shareableResults(results())).value;
    expect(dec.value.results.assessment.items).toEqual(expected.assessment.items);   // the « why » texts left out on encode are recomputed identically
    expect(dec.value.results.meta.requestId).toBeUndefined();                       // no link to a server log
  });

  it('never encodes situation, amounts, totals or eligible flags', () => {
    const r = { ...results(), situation: SITUATION, rights: [{ id: 'rsa', eligible: true, amount: 612 }], totalMonthly: 612 };
    const enc = encodeLocalShare(r, { now: NOW });
    const doc = inflateFragment(enc.fragment);
    const text = JSON.stringify(doc);
    expect(Object.keys(doc).sort()).toEqual(['createdAt', 'results', 'v']);
    expect(doc.results.situation).toBeUndefined();
    expect(text).not.toMatch(/"situation"|1234|"salary"|"rent"|"zipCode"|1992-03-10|"rights"|totalMonthly|"eligible"|req-123/);
    for (const it of doc.results.assessment.items) expect(it.amount).toBeNull();
  });

  it('a result without a usable assessment is not shared', () => {
    expect(encodeLocalShare({}, { now: NOW }).ok).toBe(false);
    expect(encodeLocalShare(null, { now: NOW }).ok).toBe(false);
  });
});

describe('untrusted fragment', () => {
  const good = () => inflateFragment(encodeLocalShare(results(), { now: NOW }).fragment);

  it('a crafted `situation` key is dropped on decode', () => {
    const doc = good(); doc.situation = SITUATION; doc.results.situation = SITUATION;
    const dec = decodeLocalShare(craft(doc), { now: NOW });
    expect(dec.ok).toBe(true);
    expect(JSON.stringify(dec.value)).not.toMatch(/"situation"|1234|"salary"/);
  });

  it('tampered, truncated or wrong-version payloads are rejected without throwing', () => {
    const { fragment } = encodeLocalShare(results(), { now: NOW });
    for (const bad of ['', '#', 'v1.', 'v2.' + fragment.slice(3), 'v1', fragment.slice(0, fragment.length - 20), `${fragment.slice(0, 40)}A${fragment.slice(41)}`, 'v1.@@@', 'v1.%3Cscript%3E', 'v1.' + b64url(strToU8('not deflate')), undefined, 42, {}]) {
      const dec = decodeLocalShare(bad, { now: NOW });
      expect(dec.ok).toBe(false);
    }
    expect(decodeLocalShare(craft({ hello: 'world' }), { now: NOW }).ok).toBe(false);
    expect(decodeLocalShare(`v1.${b64url(deflateSync(new Uint8Array([0xff, 0xfe, 0x00])))}`, { now: NOW }).ok).toBe(false);   // not UTF-8 JSON
  });

  it('an authoritative state, an amount or an unknown state is rejected', () => {
    const a = good(); a.results.assessment.items[0].state = 'ELIGIBLE_WHERE_AUTHORITY_VERIFIED';
    expect(decodeLocalShare(craft(a), { now: NOW }).ok).toBe(false);
    const b = good(); b.results.assessment.items[0].state = 'WHATEVER';
    expect(decodeLocalShare(craft(b), { now: NOW }).ok).toBe(false);
    const c = good(); c.results.assessment.items[0].amount = 612;
    const dc = decodeLocalShare(craft(c), { now: NOW });   // the sanitiser rebuilds the item: the amount never survives
    expect(dc.ok && dc.value.results.assessment.items[0].amount).toBe(null);
  });

  it('forbidden wording is rejected in every text field, not only the explanations', () => {
    for (const patch of [
      (it) => { it.explanation = 'Vous avez droit au RSA.'; },
      (it) => { it.label = 'RSA — vous êtes éligible'; },
      (it) => { it.whoToAsk = 'Montant estimé : 600 €'; },
      (it) => { it.provenance.display.source = 'Source : CAF — vous êtes éligible'; },
      (it) => { it.provenance.display.rule = 'Règle : 612 € par mois'; },
      (it) => { it.explanationFalc = 'Vous pouvez recevoir 612,50 euros.'; },
      (it) => { it.missingFacts = ['non applicable']; },
    ]) {
      const doc = good(); patch(doc.results.assessment.items[0]);
      expect(decodeLocalShare(craft(doc), { now: NOW }).ok).toBe(false);
    }
  });

  it('a code that is not a plain identifier, a missing or future creation date is rejected', () => {
    const a = good(); a.results.assessment.items[0].code = '../../admin<script>';
    expect(decodeLocalShare(craft(a), { now: NOW }).ok).toBe(false);
    const b = good(); delete b.createdAt;
    expect(decodeLocalShare(craft(b), { now: NOW }).ok).toBe(false);
    const c = good(); c.createdAt = '2030-01-01T00:00:00.000Z';
    expect(decodeLocalShare(craft(c), { now: NOW }).ok).toBe(false);
  });

  it('oversized payloads are rejected: long fragment, and a small fragment that inflates past the cap', () => {
    expect(decodeLocalShare(`v1.${'A'.repeat(MAX_FRAGMENT_CHARS + 1)}`, { now: NOW })).toEqual({ ok: false, reason: 'too_large' });
    const doc = good(); doc.padding = ' '.repeat(MAX_DECODED_BYTES * 20);   // compresses to a few hundred bytes
    const bomb = craft(doc);
    expect(bomb.length).toBeLessThan(5000);
    expect(decodeLocalShare(bomb, { now: NOW })).toEqual({ ok: false, reason: 'too_large' });
  });

  it('decoding never calls the network', () => {
    const f = globalThis.fetch; let called = 0;
    globalThis.fetch = () => { called += 1; throw new Error('no'); };
    try {
      decodeLocalShare(encodeLocalShare(results(), { now: NOW }).fragment, { now: NOW });
      decodeLocalShare('v1.garbage', { now: NOW });
    } finally { globalThis.fetch = f; }
    expect(called).toBe(0);
  });
});

describe('QR threshold', () => {
  it('a QR is offered only up to QR_MAX_URL_CHARS characters', () => {
    expect(QR_MAX_URL_CHARS).toBe(1800);
    expect(qrAvailable(`https://x${'a'.repeat(QR_MAX_URL_CHARS - 9)}`)).toBe(true);
    expect(qrAvailable(`https://x${'a'.repeat(QR_MAX_URL_CHARS - 8)}`)).toBe(false);
    expect(qrAvailable('')).toBe(false);
  });
  it('builds the link under /partage with the payload in the fragment only', () => {
    const { fragment } = encodeLocalShare(results(), { now: NOW });
    const url = localShareUrl('https://accesdirectaide.example', fragment);
    expect(LOCAL_SHARE_PATH).toBe('/partage');
    const u = new URL(url);
    expect(u.pathname).toBe('/partage');
    expect(u.search).toBe('');
    expect(u.hash).toBe(`#${fragment}`);
  });
});
