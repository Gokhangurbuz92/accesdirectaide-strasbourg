/**
 * D17 (owner decision 09/12/2026, AIPD-EXT-D17-PLAN § 2 and § 8 V2) — « Utiliser mon plan (Mon Parcours) » on the server side:
 *   - the capability ai.citizen_plan_context is closed by default (aipd out, surface assistant) and the option also needs citizen.parcours and the assistant;
 *   - closed: a request carrying context.plan is refused 400 PLAN_CONTEXT_NOT_OPEN before retrieval or any model call (nothing forwarded);
 *   - open: only { code of the reviewed step list, OPEN state } survives (any other field, free text, unknown code, closed state is dropped), at most 20;
 *   - the model prompt carries planPersonnelReadOnly and the plan rules ONLY when a valid plan is attached; the grounding rules stay;
 *   - nothing of the plan reaches a log line or a metric row.
 * Retrieval and the local model are mocked; the guards, the validation and the prompt are the real handler code.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ aides: vi.fn(), generate: vi.fn(), logged: /** @type {unknown[]} */ ([]) }));
vi.mock('../../api/_utils/logger.js', () => {
  const rec = (/** @type {string} */ level) => (...args) => { mocks.logged.push([level, ...args]); };
  const make = () => ({ info: rec('info'), warn: rec('warn'), error: rec('error'), debug: rec('debug'), child: (/** @type {unknown} */ b) => { mocks.logged.push(['child', b]); return make(); } });
  return { default: make() };
});
vi.mock('@sentry/node', () => ({ captureMessage: vi.fn() }));
vi.mock('../../api/_utils/rateLimit.js', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }), getClientIp: vi.fn().mockReturnValue('127.0.0.1') }));
vi.mock('../../api/lib/hybrid-search.js', () => ({ searchAidesHybrid: mocks.aides }));
vi.mock('../../api/lib/search-query.js', () => ({ searchDemarches: vi.fn().mockResolvedValue({ items: [] }), searchStructures: vi.fn().mockResolvedValue({ items: [] }) }));
vi.mock('../../api/lib/ai-foundation.js', () => ({ generateCitizenLocalStructuredContent: mocks.generate, generateCitizenLocalQueryEmbedding: vi.fn().mockResolvedValue({ embedding: null, embeddingModel: null }) }));
vi.mock('../../api/lib/geography/AssistantTerritoryResolver.js', () => ({ resolveAssistantTerritory: vi.fn().mockResolvedValue({ status: 'RESOLVED', territory: { id: 't', type: 'COMMUNE', officialCode: '67482', label: 'Strasbourg', territoryIds: ['t'] } }) }));

import handler, { ASSISTANT_SYSTEM_INSTRUCTION, assistantSystemInstruction, buildModelPrompt } from '../../api/_handlers/assistant/chat.js';
import { PLAN_CONTEXT_CAPABILITY, PLAN_MAX_ITEMS, PLAN_OPEN_STATUSES, planContextOpen, sanitizePlanContext } from '../../api/lib/assistant-plan-context.js';
import { CAPABILITIES, capabilityState } from '../../api/_utils/capabilities.js';
import { PARCOURS_STATUSES } from '../../api/_services/mon-espace.js';
import { _setLocalMetricsSink } from '../../api/lib/local-ai-metrics.js';

const ENV_KEYS = ['ADA_CAPABILITY_ENFORCEMENT', 'ADA_CAPABILITIES_OPEN', 'ADA_PUBLIC_BETA_RESTRICTED', 'VERCEL_ENV'];
const OPEN = { ADA_CAPABILITY_ENFORCEMENT: '1', ADA_CAPABILITIES_OPEN: 'ai.citizen_assistant,citizen.parcours,ai.citizen_plan_context' };
const CLOSED = { ADA_CAPABILITY_ENFORCEMENT: '1', ADA_CAPABILITIES_OPEN: 'ai.citizen_assistant,citizen.parcours' };

const record = { id: 'd17-aide', slug: 'd17-aide', titre: 'Aide au logement (fictive)', summary_falc: 'Aide pour payer le loyer. Demande à la CAF.', provenance: { sourceUrl: 'https://www.caf.fr/d17', verifiedAt: '2026-10-01' } };
const call = async (body) => { const out = { statusCode: 200, body: null }; out.status = (c) => { out.statusCode = c; return out; }; out.json = (b) => { out.body = b; return out; }; await handler({ method: 'POST', body, headers: {}, requestId: 'd17' }, out); return out; };
const PLAN = [
  { code: 'AIDE_LOGEMENT_DEMANDE', status: 'SUBMITTED', note: 'Mon voisin M. Dupont m’aide', title: 'texte libre', dueDate: '2026-12-31', structure: 'CAF du Bas-Rhin', email: 'x@example.org' },
  { code: 'LOGEMENT_SOCIAL_DEMANDE', status: 'CLOSED' },                         // a closed step is never sent
  { code: 'Je suis malade, aidez-moi', status: 'IN_PROGRESS' },                 // free text in place of a code
  { code: 'NOT_IN_THE_LIST_ZZZ', status: 'IN_PROGRESS' },                       // well-formed but not on the reviewed list
  { code: 'FSL_DEMANDE', status: 'ELIGIBLE' },                                   // not a Mon Parcours state
  { code: 'FSL_DEMANDE', status: 'DOCUMENTS_REQUIRED' },
];

let saved;
let metricRows;
beforeEach(() => {
  vi.clearAllMocks(); mocks.logged.length = 0; metricRows = [];
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  _setLocalMetricsSink(async (row) => { metricRows.push(row); });
  mocks.aides.mockResolvedValue({ items: [record] });
  mocks.generate.mockImplementation(async ({ prompt }) => ({ content: { answer: 'Selon la fiche, la demande se fait auprès de la CAF.', citedSourceIds: JSON.parse(prompt).verifiedRecords.map((r) => r.sourceId).slice(0, 1), abstain: false } }));
});
afterEach(() => { for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } _setLocalMetricsSink(null); });
const setEnv = (env) => Object.assign(process.env, env);

describe('D17 capability ai.citizen_plan_context', () => {
  it('is registered closed by default, outside the AIPD, on the assistant surface', () => {
    expect(CAPABILITIES[PLAN_CONTEXT_CAPABILITY]).toMatchObject({ aipd: 'out', requiresHds: false, surface: 'assistant' });
    expect(capabilityState(PLAN_CONTEXT_CAPABILITY, { VERCEL_ENV: 'production' })).toEqual({ open: false, reason: 'NOT_LISTED_IN_ADA_CAPABILITIES_OPEN' });
    expect(capabilityState(PLAN_CONTEXT_CAPABILITY, { ADA_PUBLIC_BETA_RESTRICTED: 'true', ADA_BETA_OPEN_SURFACES: 'accounts', ADA_CAPABILITIES_OPEN: PLAN_CONTEXT_CAPABILITY }).reason).toBe('SURFACE_CLOSED');
  });
  it('the option needs its own name AND citizen.parcours AND the assistant', () => {
    expect(planContextOpen(OPEN)).toBe(true);
    expect(planContextOpen(CLOSED)).toBe(false);
    expect(planContextOpen({ ...OPEN, ADA_CAPABILITIES_OPEN: 'ai.citizen_assistant,ai.citizen_plan_context' })).toBe(false);
    expect(planContextOpen({ ...OPEN, ADA_CAPABILITIES_OPEN: 'citizen.parcours,ai.citizen_plan_context' })).toBe(false);
    expect(planContextOpen({ VERCEL_ENV: 'production' })).toBe(false);
  });
});

describe('D17 allow-list of the plan', () => {
  it('keeps only a reviewed step code and an open state; drops every other field, free text and closed state', () => {
    const r = sanitizePlanContext(PLAN);
    expect(r).toEqual({ ok: true, plan: [
      { code: 'AIDE_LOGEMENT_DEMANDE', status: 'SUBMITTED', label: expect.any(String) },
      { code: 'FSL_DEMANDE', status: 'DOCUMENTS_REQUIRED', label: expect.any(String) },
    ] });
    expect(JSON.stringify(r)).not.toMatch(/Dupont|texte libre|2026-12-31|CAF du Bas-Rhin|example\.org|malade|ELIGIBLE|CLOSED/);
  });
  it('the open states are PARCOURS_STATUSES without the three final ones', () => {
    expect([...PLAN_OPEN_STATUSES]).toEqual(PARCOURS_STATUSES.filter((s) => !['CLOSED', 'DECISION_POSITIVE', 'DECISION_NEGATIVE'].includes(s)));
  });
  it('more than 20 items, or not a list, is refused', () => {
    expect(PLAN_MAX_ITEMS).toBe(20);
    expect(sanitizePlanContext(Array.from({ length: 21 }, () => ({ code: 'FSL_DEMANDE', status: 'READY' }))).ok).toBe(false);
    expect(sanitizePlanContext({ code: 'FSL_DEMANDE', status: 'READY' }).ok).toBe(false);
    expect(sanitizePlanContext('FSL_DEMANDE').ok).toBe(false);
    expect(sanitizePlanContext(Array.from({ length: 20 }, () => ({ code: 'FSL_DEMANDE', status: 'READY' }))).ok).toBe(true);
  });
});

describe('D17 handler', () => {
  it('closed: context.plan is refused 400 PLAN_CONTEXT_NOT_OPEN and nothing is retrieved or sent to a model', async () => {
    setEnv(CLOSED);
    const r = await call({ message: 'Où en est ma demande ?', context: { territory: 'Strasbourg', plan: PLAN } });
    expect(r.statusCode).toBe(400); expect(r.body.error).toBe('PLAN_CONTEXT_NOT_OPEN');
    expect(mocks.aides).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
  });
  it('closed: a question without a plan is still answered', async () => {
    setEnv(CLOSED);
    const r = await call({ message: 'Comment demander l’aide au logement ?', context: { territory: 'Strasbourg' } });
    expect(r.statusCode).toBe(200); expect(mocks.generate).toHaveBeenCalledTimes(1);
  });
  it('open: the prompt carries only code, label and open state, with the plan rules; the grounding rules stay', async () => {
    setEnv(OPEN);
    const r = await call({ message: 'Comment demander l’aide au logement ?', context: { territory: 'Strasbourg', plan: PLAN } });
    expect(r.statusCode).toBe(200);
    const { prompt, systemInstruction } = mocks.generate.mock.calls[0][0];
    const p = JSON.parse(prompt);
    expect(p.planPersonnelReadOnly.map((x) => [x.code, x.status])).toEqual([['AIDE_LOGEMENT_DEMANDE', 'SUBMITTED'], ['FSL_DEMANDE', 'DOCUMENTS_REQUIRED']]);
    for (const x of p.planPersonnelReadOnly) expect(Object.keys(x).sort()).toEqual(['code', 'label', 'status']);
    expect(prompt).not.toMatch(/Dupont|texte libre|2026-12-31|CAF du Bas-Rhin|example\.org|malade/);
    expect(systemInstruction).toMatch(/suivi personnel/); expect(systemInstruction).toMatch(/ni une decision/);
    expect(systemInstruction).toMatch(/seul l organisme concerne decide/);
    expect(systemInstruction).toMatch(/Utilise exclusivement les verifiedRecords fournis/);
    expect(systemInstruction.split('\n').at(-1)).toMatch(/^Rappel final/);
    expect(r.body).not.toHaveProperty('plan');
  });
  it('open: more than 20 items is refused 400 before anything is sent', async () => {
    setEnv(OPEN);
    const r = await call({ message: 'Bonjour', context: { territory: 'Strasbourg', plan: Array.from({ length: 21 }, () => ({ code: 'FSL_DEMANDE', status: 'READY' })) } });
    expect(r.statusCode).toBe(400); expect(r.body.error).toBe('invalid_context');
    expect(mocks.aides).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled();
  });
  it('no plan, or a plan with no valid item: no plan block and the unchanged instruction', async () => {
    setEnv(OPEN);
    await call({ message: 'Comment demander l’aide au logement ?', context: { territory: 'Strasbourg' } });
    await call({ message: 'Comment demander l’aide au logement ?', context: { territory: 'Strasbourg', plan: [{ code: 'texte libre', status: 'READY' }] } });
    for (const c of mocks.generate.mock.calls) {
      expect(JSON.parse(c[0].prompt)).not.toHaveProperty('planPersonnelReadOnly');
      expect(c[0].systemInstruction).toBe(ASSISTANT_SYSTEM_INSTRUCTION);
    }
    expect(assistantSystemInstruction()).toBe(ASSISTANT_SYSTEM_INSTRUCTION);
    expect(JSON.parse(buildModelPrompt({ query: 'q', territory: null, verifiedRecords: [], plan: [] }))).not.toHaveProperty('planPersonnelReadOnly');
  });
  it('nothing of the plan reaches the logs or the metric rows (answered, refused, invalid)', async () => {
    setEnv(OPEN);
    await call({ message: 'Comment demander l’aide au logement ?', context: { territory: 'Strasbourg', plan: PLAN } });
    await call({ message: 'Bonjour', context: { territory: 'Strasbourg', plan: Array.from({ length: 21 }, () => ({ code: 'FSL_DEMANDE', status: 'READY' })) } });
    mocks.generate.mockResolvedValueOnce({ content: null, safeErrorState: 'UNAVAILABLE' });
    await call({ message: 'Comment demander l’aide au logement ?', context: { territory: 'Strasbourg', plan: PLAN } });
    setEnv(CLOSED);
    await call({ message: 'Où en est ma demande ?', context: { territory: 'Strasbourg', plan: PLAN } });
    await new Promise((r) => setTimeout(r, 0));
    expect(mocks.logged.length).toBeGreaterThan(0); expect(metricRows.length).toBeGreaterThan(0);
    const seen = JSON.stringify([mocks.logged, metricRows]);
    expect(seen).not.toMatch(/AIDE_LOGEMENT_DEMANDE|FSL_DEMANDE|SUBMITTED|DOCUMENTS_REQUIRED|planPersonnel|Dupont|malade|"plan"/);
  });
});
