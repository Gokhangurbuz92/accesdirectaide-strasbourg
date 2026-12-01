/**
 * R11-X (docs/adr/R11-crosscutting-mechanisms.md) — pure rules of M01 / §18 (relations holds), M02 (reception counters, codes), M13 (failure
 * classification, bounded read retry, no insecure offline storage) and the closed-in-Production gating of the four new capabilities.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { authorityOf, detectHolds, disclosurePurpose, isHeld } from '../../api/_services/relations.js';
import { bumpCounts, newCode, normaliseCode, RETENTION_DAYS, summarise } from '../../api/_services/reception.js';
import { classifyFailure, retryRead } from '../../src/lib/degradedState.js';
import { capabilitiesOfRoute, capabilityOpen } from '../../api/_utils/capabilities.js';

const today = '2026-12-01';
const lp = (id, over = {}) => ({ id, state: 'VERIFIED', areas: ['RDV'], scopePerson: false, scopeAssets: false, representativeUserId: `rep-${id}`, ...over });

describe('M01 / §18 — holds over carers and representatives (never resolved by the platform)', () => {
  it('two representations of different people over the same area are a CONFLICTING_AUTHORITY hold for an administrator', () => {
    const h = detectHolds({ legal: [lp('a'), lp('b', { state: 'DECLARED' })], trusted: [], guardians: [] });
    expect(h.find((x) => x.code === 'CONFLICTING_AUTHORITY')).toMatchObject({ refs: ['lp:a', 'lp:b'], humanStep: 'ADMIN_REVIEW' });
    expect(isHeld(h, 'lp:a')).toBe(true);
    // different areas, no common scope: no conflict
    expect(detectHolds({ legal: [lp('a'), lp('b', { areas: ['PARCOURS'] })], trusted: [], guardians: [] }).some((x) => x.code === 'CONFLICTING_AUTHORITY')).toBe(false);
  });
  it('a family / trusted person claiming a legal title without a verified decision is held (family tie ≠ representation)', () => {
    const h = detectHolds({ legal: [], trusted: [{ id: 'd1', role: 'TUTEUR', status: 'ACTIVE', delegateUserId: 'u9' }, { id: 'd2', role: 'AIDANT', status: 'ACTIVE' }], guardians: [] });
    expect(h).toEqual([{ code: 'AUTHORITY_CLAIM_UNVERIFIED', refs: ['dg:d1'], humanStep: 'DECLARE_AND_VERIFY_MEASURE' }]);
    // the same title backed by a VERIFIED measure of that very account is not held
    expect(detectHolds({ legal: [lp('m', { representativeUserId: 'u9' })], trusted: [{ id: 'd1', role: 'TUTEUR', status: 'ACTIVE', delegateUserId: 'u9' }], guardians: [] })).toEqual([]);
  });
  it('expired, contested, awaiting verification and separated parents are held with their human step', () => {
    const h = detectHolds({ legal: [lp('e', { state: 'EXPIRED' }), lp('s', { state: 'SUSPENDED' }), lp('d', { state: 'DECLARED', areas: [] })],
      trusted: [{ id: 'x', role: 'AIDANT', status: 'EXPIRED' }], guardians: [{ id: 'g1', role: 'minor' }, { id: 'g2', role: 'minor' }] });
    const codes = h.map((x) => x.code).sort();
    expect(codes).toEqual(['AWAITING_VERIFICATION', 'CONTESTED', 'EXPIRED', 'EXPIRED', 'SEPARATED_PARENTS_PENDING']);
    expect(authorityOf({ state: 'VERIFIED' })).toBe('VERIFIED');
    expect(disclosurePurpose('s1', 'm1')).toBe('RELATION_DISCLOSURE:s1:m1');
  });
});

describe('M02 — anonymous aggregate counters and the person-issued code', () => {
  it('counts never go below zero, empty cells disappear, days beyond the retention are dropped', () => {
    let c = bumpCounts({}, { day: today, unit: '_', key: 'AN:RECEPTION_DESK:INFORMATION', n: 3 }, today).counts;
    const down = bumpCounts(c, { day: today, unit: '_', key: 'AN:RECEPTION_DESK:INFORMATION', n: -5 }, today);
    expect(down.applied).toBe(-3); expect(down.counts).toEqual({});
    c = { '2025-01-01': { _: { 'AN:PERMANENCE:OTHER': 2 } }, ...c };
    const kept = bumpCounts(c, { day: today, unit: 'u1', key: 'ID:PERMANENCE:ADMIN_HELP', n: 1 }, today).counts;
    expect(Object.keys(kept)).toEqual([today]);
    expect(RETENTION_DAYS).toBe(400);
    const s = summarise(kept, '2026-11-01', today);
    expect(s).toMatchObject({ total: 4, anonymous: 3, identified: 1, byChannel: { RECEPTION_DESK: 3, PERMANENCE: 1 }, byUnit: { _: 3, u1: 1 } });
    // nothing but counts: no identity, no time of day
    expect(JSON.stringify(kept)).not.toMatch(/@|T\d\d:/);
  });
  it('codes: 8 characters from an alphabet without confusable characters; spaces / dashes / case tolerated', () => {
    for (let i = 0; i < 200; i += 1) expect(newCode()).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(normaliseCode('abcd-efgh')).toBe('ABCDEFGH');
    expect(normaliseCode('ABCD EFG0')).toBeNull();
    expect(normaliseCode('')).toBeNull();
  });
});

describe('M13 — truthful degraded states', () => {
  it('classifies what really happened, and says when a write was lost', () => {
    expect(classifyFailure(new Error('Pro API network error'))).toMatchObject({ kind: 'OFFLINE', retryable: true });
    expect(classifyFailure({ status: 0, code: 'network' }, { write: true })).toMatchObject({ kind: 'OFFLINE', writeLost: true });
    expect(classifyFailure({ status: 503, payload: { error: 'CAPABILITY_NOT_OPEN' } })).toMatchObject({ kind: 'NOT_OPEN', retryable: false });
    expect(classifyFailure({ status: 503, payload: { error: 'PROTECTED_STORE_REFUSED' } })).toMatchObject({ kind: 'PROTECTED_STORE' });
    expect(classifyFailure({ status: 503, payload: { error: 'PACK_STORE_UNAVAILABLE' } })).toMatchObject({ kind: 'PROTECTED_STORE' });
    expect(classifyFailure({ status: 422, payload: { error: 'NARRATIVE_AT_HDS' } })).toMatchObject({ kind: 'AT_HDS' });
    expect(classifyFailure({ status: 503, payload: { error: 'SERVICE_UNAVAILABLE' } })).toMatchObject({ kind: 'SERVICE_UNAVAILABLE', retryable: true });
    expect(classifyFailure({ status: 500 })).toMatchObject({ kind: 'SERVICE_UNAVAILABLE' });
    expect(classifyFailure({ status: 409, payload: { error: 'CONFLICT' } })).toMatchObject({ kind: 'CONFLICT', retryable: false });
    expect(classifyFailure({ status: 404 })).toMatchObject({ kind: 'NOT_FOUND' });
    expect(classifyFailure({ status: 200 }, { online: false })).toMatchObject({ kind: 'OFFLINE' });
  });
  it('retries a read on an outage only, a bounded number of times', async () => {
    let n = 0;
    const flaky = async () => { n += 1; if (n < 2) throw Object.assign(new Error('x'), { status: 503 }); return 'ok'; };
    await expect(retryRead(flaky, { sleep: async () => {} })).resolves.toBe('ok');
    let m = 0;
    await expect(retryRead(async () => { m += 1; throw Object.assign(new Error('x'), { status: 403 }); }, { tries: 4, sleep: async () => {} })).rejects.toThrow();
    expect(m).toBe(1);
    let k = 0;
    await expect(retryRead(async () => { k += 1; throw Object.assign(new Error('x'), { status: 503 }); }, { tries: 9, sleep: async () => {} })).rejects.toThrow();
    expect(k).toBe(4);
  });
  it('no insecure offline storage: the R11-X screens and helpers never write browser storage', () => {
    const files = ['src/lib/degradedState.js', 'src/components/DegradedNotice.jsx', 'src/pages/CompteProches.jsx', 'src/pages/CompteCodePassage.jsx', 'src/pages/pro/Reception.jsx',
      'src/components/casework/CaseRelationsPanel.jsx', 'src/pages/pro/CollectiveActions.jsx', 'src/pages/pro/CaseReview.jsx', 'src/pages/pro/Resources.jsx', 'src/pages/pro/Directory.jsx'];
    for (const f of files) {
      const code = fs.readFileSync(path.resolve(f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(code, f).not.toMatch(/localStorage|sessionStorage|indexedDB|caches\.open/);
    }
  });
});

describe('gating — the four new processings are closed in Production / Preview, open in the LAB', () => {
  const prod = { VERCEL_ENV: 'production' };
  it.each(['citizen.relations', 'pro.reception', 'pro.collective_actions', 'pro.resource_centre'])('%s', (cap) => {
    expect(capabilityOpen(cap, prod)).toBe(false);
    expect(capabilityOpen(cap, { VERCEL_ENV: 'preview' })).toBe(false);
    expect(capabilityOpen(cap, { NODE_ENV: 'test' })).toBe(true);
  });
  it('routes carry their gates (synthesis / supervision under pro.case_management)', () => {
    expect(capabilitiesOfRoute('citizen/relations')).toEqual(['citizen.relations']);
    expect(capabilitiesOfRoute('pro/relations')).toEqual(['pro.case_management', 'citizen.relations']);
    expect(capabilitiesOfRoute('pro/reception')).toEqual(['pro.account', 'pro.reception']);
    expect(capabilitiesOfRoute('citizen/reception-code')).toEqual(['citizen.account', 'pro.reception']);
    expect(capabilitiesOfRoute('pro/collective')).toEqual(['pro.account', 'pro.collective_actions', 'community.events']);
    expect(capabilitiesOfRoute('pro/case-review')).toEqual(['pro.case_management']);
    expect(capabilitiesOfRoute('pro/resources')).toEqual(['pro.account', 'pro.resource_centre']);
  });
});
