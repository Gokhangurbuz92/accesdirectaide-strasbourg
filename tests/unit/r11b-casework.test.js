/**
 * R11 phase B — unit contracts of the case work (no database):
 *   - narrative store modes: LAB sealed-row, deployed refused without the ported module / ready gateway, « hds » refuses every text here;
 *   - gates: pro.case_management stays an out-of-AIPD HDS capability (closed in Production without listing + attestation + gateway + ported module);
 *     its routes are gated; an assisted session never reaches « Mes accompagnements »;
 *   - tickets: the HDS service accepts a case binding (procase / procasecit) and only for the matching type, structure and person;
 *   - codes: next steps (one-off never becomes an accompaniment), episode label (AUD-009 triage), data-quality suggestions, saved views without free text;
 *   - no AI on case work (AUD-011): the case-work modules never import an AI provider.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HDS_SENTINEL, narrativeColumn, narrativeState, openNarrative, requiredNarrativeColumn } from '../../api/_services/casework-narrative.js';
import { CONSENTED_KINDS, NEXT_STEPS, caseKindOf } from '../../api/_services/casework.js';
import { qualitySuggestions } from '../../api/_services/casework-plan.js';
import { cleanSavedView } from '../../api/_services/casework-caseload.js';
import { HDS_MODULES, HDS_NARRATIVE_CAPABILITIES, HDS_PAYLOAD_CAPABILITIES, hdsGatedCapability, hdsModuleReady } from '../../api/_utils/hds-gateway.js';
import { CAPABILITIES, capabilitiesOfRoute, capabilityState } from '../../api/_utils/capabilities.js';
import { assistDecision } from '../../api/_services/assisted-mode.js';
import { generateTicketKeyPair, parseTicketPrivateKey, signHdsTicket } from '../../api/lib/hds-ticket.js';
import { parsePublicKeys, verifyTicket } from '../../services/hds/src/ticket.js';
import { caseBinding } from '../../services/hds/src/casework.js';
import { openText } from '../../api/lib/data-keys.js';

const pair = generateTicketKeyPair();
const GW = { VERCEL_ENV: 'production', HDS_SERVICE_URL: 'https://ada-hds-strasbourg.osc-fr1.scalingo.io', HDS_PRODUCTION_APPROVED: 'true', HDS_TICKET_KID: 'k1', HDS_TICKET_PRIVATE_KEY: pair.privateKeyB64 };

describe('narrative store modes (HDS boundary)', () => {
  it('LAB: sealed in the row; the value is a v2 envelope that opens to the text, never the text', () => {
    expect(narrativeState({ VERCEL_ENV: 'development' })).toMatchObject({ mode: 'sealed-row', ok: true });
    const c = narrativeColumn('case-1', 'résumé factuel', { VERCEL_ENV: 'development' });
    expect(c.ok).toBe(true); expect(c.value).toMatch(/^v2:/); expect(c.value).not.toContain('résumé');
    expect(openNarrative('case-1', c.value, { VERCEL_ENV: 'development' })).toEqual({ text: 'résumé factuel', atHds: false });
    expect(openNarrative('case-2', c.value, { VERCEL_ENV: 'development' }).text, 'another case context does not open it').toBeNull();
  });
  it('deployed without the gateway: refused (503), nothing sealed', () => {
    expect(narrativeState({ VERCEL_ENV: 'production' })).toMatchObject({ mode: 'refused', ok: false });
    expect(narrativeColumn('c', 'x', { VERCEL_ENV: 'production' })).toMatchObject({ ok: false, status: 503 });
    expect(requiredNarrativeColumn('c', 'x', { VERCEL_ENV: 'preview' })).toMatchObject({ ok: false, status: 503 });
  });
  it('deployed with the ported module and a ready gateway: every text refused here (422), the goal keeps only the sealed sentinel', () => {
    expect(narrativeState(GW)).toMatchObject({ mode: 'hds', ok: true, origin: 'https://ada-hds-strasbourg.osc-fr1.scalingo.io' });
    expect(narrativeColumn('c', 'texte', GW)).toMatchObject({ ok: false, status: 422, code: 'NARRATIVE_AT_HDS' });
    expect(narrativeColumn('c', '', GW)).toEqual({ ok: true, value: null });
    const s = requiredNarrativeColumn('c', '', GW);
    expect(s.ok).toBe(true);
    expect(openText(/** @type {any} */ (s).value, { purpose: 'case-note', context: 'case:c' })).toBe(HDS_SENTINEL);
    expect(openNarrative('c', /** @type {any} */ (s).value, GW)).toEqual({ text: null, atHds: true });
  });
});

describe('gates', () => {
  it('pro.case_management: out of the AIPD, HDS attestation; its narrative module is ported; closed in Production', () => {
    expect(CAPABILITIES['pro.case_management']).toMatchObject({ aipd: 'out', requiresHds: true, hdsDependsOnStructure: true });
    expect(HDS_PAYLOAD_CAPABILITIES).not.toContain('pro.case_management');
    // R11 opening review (G-CODE-2 / B10): its narrative lives at the HDS service, so deployed it needs the ready gateway like the payload capabilities
    expect(HDS_NARRATIVE_CAPABILITIES).toEqual(['pro.case_management']);
    expect(hdsGatedCapability('pro.case_management')).toBe(true);
    expect(HDS_MODULES['pro.case_management']).toBe('ported'); expect(hdsModuleReady('pro.case_management')).toBe(true);
    expect(capabilityState('pro.case_management', { VERCEL_ENV: 'production' }).open).toBe(false);
    expect(capabilityState('pro.case_management', { ...GW, ADA_CAPABILITIES_OPEN: 'pro.case_management' }).reason).toBe('HDS_HOSTING_NOT_ATTESTED');
    // even where an owner opened it for a NOT_ESSMS structure, a deployed narrative without the gateway is refused (casework-narrative.js)
    expect(narrativeState({ VERCEL_ENV: 'production', ADA_CAPABILITIES_OPEN: 'pro.case_management' }).mode).toBe('refused');
  });
  it('R11 opening review (G-CODE-2): deployed, the capability gate refuses while the HDS gateway is not ready — whatever the listing, attestation or category', () => {
    const VALID = `HDS1:scalingo:CERT-R11B:2099-12-31:${'0'.repeat(64)}`;
    const listed = { ADA_CAPABILITIES_OPEN: 'pro.case_management', ADA_HDS_CERTIFIED_HOSTING: VALID };
    // gateway absent: refused with the gateway's own reason (the /api/status features.hdsGateway signal is false), even for a NOT_ESSMS structure
    expect(capabilityState('pro.case_management', { VERCEL_ENV: 'production', ...listed })).toEqual({ open: false, reason: 'HDS_SERVICE_URL_ABSENT' });
    expect(capabilityState('pro.case_management', { VERCEL_ENV: 'production', ...listed }, { structureCategory: 'NOT_ESSMS' })).toEqual({ open: false, reason: 'HDS_SERVICE_URL_ABSENT' });
    expect(capabilityState('pro.case_management', { ...GW, ...listed, HDS_PRODUCTION_APPROVED: '' }).reason).toBe('HDS_PRODUCTION_NOT_APPROVED');
    // the attestation must name the provider of the gateway host
    expect(capabilityState('pro.case_management', { ...GW, ...listed, ADA_HDS_CERTIFIED_HOSTING: VALID.replace('scalingo', 'other') }).reason).toBe('HDS_ATTESTATION_PROVIDER_MISMATCH');
    // gateway ready + matching attestation: open (and the narrative mode is « hds »: nothing narrative is written here)
    expect(capabilityState('pro.case_management', { ...GW, ...listed })).toEqual({ open: true, reason: null });
    expect(narrativeState({ ...GW, ...listed }).mode).toBe('hds');
    // the LAB (not deployed) keeps its sealed-row path: the gateway is not required there
    expect(capabilityState('pro.case_management', { VERCEL_ENV: 'development', ...listed }).open).toBe(true);
  });
  it('the new routes are gated by the same capability; an assisted session is refused « Mes accompagnements »', () => {
    expect(capabilitiesOfRoute('pro/casework')).toEqual(['pro.case_management']);
    expect(capabilitiesOfRoute('citizen/accompaniments')).toEqual(['pro.case_management']);
    expect(assistDecision('citizen/accompaniments', 'GET', { areas: ['parcours', 'appointments', 'documents'] }).allow).toBe(false);
  });
});

describe('tickets bound to one case (services/hds)', () => {
  const key = /** @type {any} */ (parseTicketPrivateKey(pair.privateKeyB64));
  const keys = parsePublicKeys(`k1:${pair.publicKeyB64}`);
  const V = { keys, issuer: 'ada-main', audience: 'ada-hds' };
  const t = (who) => signHdsTicket(who, { privateKey: key, kid: 'k1' }).ticket;
  it('accepted object shapes, refused malformed ones', () => {
    expect(verifyTicket(t({ sub: 'p1', typ: 'pro', caps: ['pro.case_management'], str: 'S1', obj: 'procase:c1:S1:citizen-9' }), V).ok).toBe(true);
    expect(verifyTicket(t({ sub: 'citizen-9', typ: 'citizen', caps: ['pro.case_management'], obj: 'procasecit:c1:S1:citizen-9' }), V).ok).toBe(true);
    expect(verifyTicket(t({ sub: 'p1', typ: 'pro', caps: ['pro.case_management'], str: 'S1', obj: 'procase:c1;DROP:S1:x' }), V)).toMatchObject({ ok: false, reason: 'TICKET_OBJECT' });
  });
  it('the binding must match the ticket type, structure and subject', () => {
    expect(caseBinding({ sub: 'p1', typ: 'pro', caps: [], str: 'S1', obj: 'procase:c1:S1:citizen-9' })).toMatchObject({ caseId: 'c1', structureId: 'S1', personId: 'citizen-9', citizen: false });
    expect(caseBinding({ sub: 'p1', typ: 'pro', caps: [], str: 'S2', obj: 'procase:c1:S1:citizen-9' })).toBeNull();
    expect(caseBinding({ sub: 'p1', typ: 'pro', caps: [], str: 'S1', obj: 'procasecit:c1:S1:citizen-9' })).toBeNull();
    expect(caseBinding({ sub: 'citizen-8', typ: 'citizen', caps: [], obj: 'procasecit:c1:S1:citizen-9' })).toBeNull();
    expect(caseBinding({ sub: 'ada-main', typ: 'system', caps: [], obj: 'procase:c1:S1:citizen-9' })).toBeNull();
  });
});

describe('codes and rules', () => {
  it('a one-off next step closes at once; only FOLLOW_UP / ONGOING wait for the person; PENDING_EVALUATION is triage', () => {
    for (const k of ['INFORMATION_ONLY', 'ONE_OFF_INTERVENTION', 'REFERRAL', 'NO_FOLLOW_UP', 'CITIZEN_DECLINES']) { expect(NEXT_STEPS[k].kind).toBe('ONE_OFF'); expect(NEXT_STEPS[k].closeWith).toBeTruthy(); }
    expect(CONSENTED_KINDS).toEqual(['FOLLOW_UP', 'ONGOING']);
    expect(NEXT_STEPS.FOLLOW_UP_PROPOSED.kind).toBe('FOLLOW_UP'); expect(NEXT_STEPS.ONGOING_ACCEPTED.kind).toBe('ONGOING');
    expect(NEXT_STEPS.PENDING_EVALUATION.kind).toBe('TRIAGE');
  });
  it('AUD-009: a case without an episode reads TRIAGE; a live accompaniment wins over a closed one-off', () => {
    expect(caseKindOf([])).toEqual({ kind: 'TRIAGE', status: null, episodeId: null, accepted: false });
    expect(caseKindOf([{ id: 'a', kind: 'ONE_OFF', status: 'CLOSED', sequence: 1 }, { id: 'b', kind: 'FOLLOW_UP', status: 'ACTIVE', sequence: 2, citizenDecision: 'ACCEPTED' }])).toMatchObject({ kind: 'FOLLOW_UP', accepted: true });
  });
  it('M11: suggestions only, never a block; an unanswered proposal and a missing next date are flagged', () => {
    const old = new Date(Date.now() - 20 * 864e5).toISOString();
    const q = qualitySuggestions({ c: { assigneeProUserId: null }, episodes: [{ status: 'PROPOSED', openedAt: old }, { status: 'ACTIVE', openedAt: old }], plan: { goals: [{ status: 'ACTIVE', dueAt: null }] }, contacts: [], tasks: [] });
    expect(q.map((x) => x.code).sort()).toEqual(['GOAL_WITHOUT_DUE_DATE', 'NO_NEXT_DATE', 'NO_ONE_IN_CHARGE', 'PROPOSAL_UNANSWERED']);
  });
  it('saved views keep codes only (no typed name)', () => {
    expect(cleanSavedView({ id: 'view-0001', view: 'waiting', sort: 'opened', kind: 'ONGOING', name: 'Camille' })).toEqual({ id: 'view-0001', view: 'waiting', sort: 'opened', kind: 'ONGOING', page: 'cases' });
    expect(cleanSavedView({ id: 'x', view: 'waiting' })).toBeNull();
    expect(cleanSavedView({ id: 'view-0002', view: 'everything' })).toBeNull();
  });
  it('AUD-011: no case-work module imports an AI provider', () => {
    for (const f of ['casework.js', 'casework-intake.js', 'casework-plan.js', 'casework-tasks.js', 'casework-caseload.js', 'casework-citizen.js', 'casework-narrative.js', 'pro-cases.js']) {
      const src = fs.readFileSync(`api/_services/${f}`, 'utf8');
      expect(src, f).not.toMatch(/workers-ai|ai-provider|gemini|openai|ollama/i);
    }
  });
});
