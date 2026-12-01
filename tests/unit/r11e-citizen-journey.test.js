/**
 * R11-E (owner programme 01/12/2026, directive 03 PART II §3.1–3.8, §4, §5; M05, M07, M15; CC:OPP-02/03, 10/17, 14/15/22) — the pure parts of the citizen
 * journey: the coded follow-up of « Mon plan d'action » (no free text, « submitted » only on confirmation, three kinds of dates kept apart), the access
 * conditions (unknown / outdated / declared / confirmed — never an invented waiting time), the appointment preparation, « Par où commencer ? » routes,
 * life events from the sourced catalogue, safety (verified numbers, honest quick exit), the new closed capability, the neutral-notice choice, the
 * entitlement-wording guard over every new text in six languages, and no sensitive browser storage in the new code.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { FOLLOWUP_INPUT_KEYS, datedMarks, followupDay, planOverview, readFollowup } from '../../src/lib/parcoursFollowup.js';
import { mergeFollowup, validateFollowupInput } from '../../api/lib/parcours-followup.js';
import { limitedRequestRefusal } from '../../api/lib/parcours-limited.js';
import { readPlanStep, mergePlanStep } from '../../api/lib/parcours-plan-step.js';
import { ACCESS_ROWS, accessConditions, knownCount } from '../../src/lib/accessConditions.js';
import { appointmentPreparation, mapSearchUrl } from '../../src/lib/appointmentPrep.js';
import { LIFE_EVENTS, START_PROFILES } from '../../src/lib/startProfiles.js';
import { EMERGENCY_FICHE, QUICK_EXIT_URL, SAFETY_NUMBERS, quickExit, sensitiveSituation } from '../../src/lib/safety.js';
import { SITUATION_BY_ID } from '../../src/lib/lifeSituations.js';
import { CAPABILITIES, capabilityState } from '../../api/_utils/capabilities.js';
import { resolveNotificationPrivacy } from '../../api/lib/notification-privacy.js';
import { claimsEntitlement } from '../../api/lib/entitlementWording.js';
import socialRef from '../../data/reference/social-domains.v1.json';

const NOW = new Date('2026-12-01T10:00:00Z');

describe('R11-E « Mon plan d’action » — the coded follow-up (src/lib/parcoursFollowup.js, api/lib/parcours-followup.js)', () => {
  it('accepts only codes of the closed lists and real days; every free text or unknown key is refused', () => {
    const ok = validateFollowupInput({ priority: 'HIGH', whoActs: 'ORGANISATION', awaiting: 'DECISION', documents: 'MISSING', channel: 'WITH_HELPER', obstacles: ['NO_INTERNET', 'LANGUAGE', 'NO_INTERNET'], remindOn: '2026-12-10', expectedBy: '2027-01-15', helpWanted: true });
    expect(ok.ok).toBe(true);
    expect(ok.set).toEqual({ priority: 'HIGH', whoActs: 'ORGANISATION', awaiting: 'DECISION', documents: 'MISSING', channel: 'WITH_HELPER', obstacles: ['NO_INTERNET', 'LANGUAGE'], remindOn: '2026-12-10', expectedBy: '2027-01-15', helpWanted: true });
    for (const bad of [{ priority: 'urgent' }, { whoActs: 'Mme Dupont' }, { note: 'texte libre' }, { obstacles: ['ma maladie'] }, { remindOn: '2026-02-30' }, { remindOn: 'demain' }, { helpWanted: 'yes' }, { awaiting: { x: 1 } }, 'x', [], null]) {
      expect(validateFollowupInput(bad).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(FOLLOWUP_INPUT_KEYS).not.toContain('note');
    expect(followupDay('1999-12-31')).toBeNull(); expect(followupDay('2026-02-28')).toBe('2026-02-28');
  });
  it('« déposée » is recorded only with the person’s explicit confirmation in the same request', () => {
    expect(validateFollowupInput({ submittedOn: '2026-11-30' })).toEqual({ ok: false, code: 'SUBMISSION_CONFIRMATION_REQUIRED', field: 'submittedOn' });
    expect(validateFollowupInput({ submittedOn: '2026-11-30' }, { confirmSubmitted: 'true' }).ok).toBe(false);
    expect(validateFollowupInput({ submittedOn: '2026-11-30' }, { confirmSubmitted: true }).ok).toBe(true);
  });
  it('null clears a key; merge keeps the rest; an empty follow-up disappears; a dependency id is checked for format', () => {
    const cur = { priority: 'LOW', obstacles: ['COST'], remindOn: '2026-12-03' };
    const v = validateFollowupInput({ priority: 'HIGH', obstacles: [], remindOn: null });
    expect(v.ok && v.clear.sort()).toEqual(['obstacles', 'remindOn']);
    expect(mergeFollowup(cur, /** @type {any} */ (v))).toEqual({ priority: 'HIGH' });
    expect(mergeFollowup({ priority: 'HIGH' }, { clear: ['priority'] })).toBeNull();
    expect(validateFollowupInput({}, { dependsOnItemId: 'bad id!' }).ok).toBe(false);
    expect(validateFollowupInput({}, { dependsOnItemId: null })).toEqual({ ok: true, set: {}, clear: [], dependsOnItemId: null });
  });
  it('the stored planStep keeps the follow-up beside the M1 data and reads back only valid codes', () => {
    const stored = mergePlanStep(null, { set: { followup: { priority: 'HIGH', whoActs: 'ME' } } });
    expect(stored).toEqual({ v: 1, followup: { priority: 'HIGH', whoActs: 'ME' } });
    expect(readPlanStep(stored)?.followup).toEqual({ priority: 'HIGH', whoActs: 'ME' });
    expect(readFollowup({ priority: 'HIGH', note: 'secret', obstacles: ['X', 'COST'], remindOn: 'x' })).toEqual({ priority: 'HIGH', obstacles: ['COST'] });
    // the closure set by the status action survives a follow-up change, and the reverse
    const withClosure = mergePlanStep({ v: 1, closure: 'ABANDONED', followup: { priority: 'LOW' } }, { set: { followup: { priority: 'HIGH' } } });
    expect(withClosure).toEqual({ v: 1, closure: 'ABANDONED', followup: { priority: 'HIGH' } });
  });
  it('the three kinds of dates are never mixed: official (with its fiche) · estimate · reminder · confirmed submission', () => {
    const marks = datedMarks({ id: 'a', status: 'SUBMITTED', dueDate: '2026-12-20T00:00:00.000Z', dueSourceUrl: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F1', followup: { expectedBy: '2027-01-10', remindOn: '2026-12-05', submittedOn: '2026-11-28' } });
    expect(marks.map((m) => m.kind)).toEqual(['official', 'estimate', 'reminder', 'submitted']);
    // a date without its official source is never an « official » deadline
    expect(datedMarks({ id: 'b', status: 'NOT_STARTED', dueDate: '2026-12-20', dueSourceUrl: null }).length).toBe(0);
  });
  it('the plan overview: priority order, to-do vs awaited, reminders due, blocked, unresolved — pure, from the person’s own states', () => {
    const items = [
      { id: '1', status: 'NOT_STARTED', followup: { priority: 'LOW' } },
      { id: '2', status: 'IN_PROGRESS', followup: { priority: 'HIGH', remindOn: '2026-11-30' } },
      { id: '3', status: 'SUBMITTED', followup: { submittedOn: '2026-11-20' } },
      { id: '4', status: 'IN_PROGRESS', followup: { whoActs: 'ORGANISATION', obstacles: ['CANNOT_REACH'] } },
      { id: '5', status: 'CLOSED', closure: 'ABANDONED' },
      { id: '6', status: 'DECISION_NEGATIVE' },
      { id: '7', status: 'DECISION_POSITIVE' },
      { id: '8', status: 'NOT_STARTED', waiting: true, dependsOn: { id: '1', done: false } },
    ];
    const o = planOverview(items, '2026-12-01');
    expect(o.ordered.map((i) => i.id)).toEqual(['2', '3', '4', '8', '1']);
    expect(o.toDo.map((i) => i.id)).toEqual(['2', '1']);
    expect(o.awaiting.map((i) => i.id).sort()).toEqual(['3', '4']);
    expect(o.remindersDue.map((i) => i.id)).toEqual(['2']);
    expect(o.blocked.map((i) => i.id)).toEqual(['4']);
    expect(o.unresolved.map((i) => i.id).sort()).toEqual(['5', '6']);
  });
  it('the limited contract lets « followup » through with its own fields only; shape errors are refused before any database access', () => {
    expect(limitedRequestRefusal({ method: 'POST', body: { action: 'followup', id: 'p1', followup: { priority: 'HIGH' } } })).toBeNull();
    expect(limitedRequestRefusal({ method: 'POST', body: { action: 'followup', id: 'p1', followup: { priority: 'HIGH' }, confirmSubmitted: true, dependsOnItemId: 'p2' } })).toBeNull();
    expect(limitedRequestRefusal({ method: 'POST', body: { action: 'followup', id: 'p1', followup: {}, note: 'x' } })?.code).toBe('FIELD_NOT_ALLOWED');
    expect(limitedRequestRefusal({ method: 'POST', body: { action: 'followup', id: 'p1', followup: 'HIGH' } })?.code).toBe('INVALID_FOLLOWUP');
    expect(limitedRequestRefusal({ method: 'POST', body: { action: 'followup', id: 'p1', followup: {}, confirmSubmitted: 'yes' } })?.code).toBe('INVALID_FOLLOWUP');
  });
});

describe('R11-E capability citizen.action_plan — closed until its AIPD line is signed', () => {
  it('is out of the AIPD, not HDS-bound, on the accounts surface; closed in Production and in the beta opening profile of Mon Parcours', () => {
    expect(CAPABILITIES['citizen.action_plan']).toEqual(expect.objectContaining({ aipd: 'out', requiresHds: false, surface: 'accounts', accountsFull: true }));
    expect(capabilityState('citizen.action_plan', { VERCEL_ENV: 'production' }).open).toBe(false);
    const opening = { ADA_PUBLIC_BETA_RESTRICTED: '1', ADA_BETA_OPEN_SURFACES: 'admin,accounts', ADA_BETA_ACCOUNTS_EXTRA: 'parcours', ADA_CAPABILITIES_OPEN: 'citizen.parcours' };
    expect(capabilityState('citizen.parcours', opening).open).toBe(true);
    expect(capabilityState('citizen.action_plan', opening).open).toBe(false);
    // either switch alone opens nothing: the module named in the narrow scope AND the capability listed (AIPD line)
    expect(capabilityState('citizen.action_plan', { ...opening, ADA_CAPABILITIES_OPEN: 'citizen.parcours,citizen.action_plan' }).open).toBe(false);
    expect(capabilityState('citizen.action_plan', { ...opening, ADA_BETA_ACCOUNTS_EXTRA: 'parcours,action_plan' }).open).toBe(false);
    expect(capabilityState('citizen.action_plan', { ...opening, ADA_BETA_ACCOUNTS_EXTRA: 'parcours,action_plan', ADA_CAPABILITIES_OPEN: 'citizen.parcours,citizen.action_plan' }).open).toBe(true);
    // the LAB (enforcement off) runs the full product
    expect(capabilityState('citizen.action_plan', {}).open).toBe(true);
  });
});

describe('R11-E access conditions (M15) — only what the record says, with its trust state', () => {
  const verified = (days) => ({ provenance: { contentStatus: 'VERIFIED', verifiedAt: new Date(NOW.getTime() - days * 86_400_000).toISOString() } });
  it('confirmed within 90 days, outdated after; declared when unverified or from another platform; unknown otherwise', () => {
    const s = { ...verified(10), services: ['Accueil'], publics_accueillis: ['tout_public'], accessibilite_pmr: true, horaires: 'Lun 9h-12h', telephone: '03 00 00 00 00', adresse: '1 rue', services_externes: { services: [{ nom: 'Aide numérique', frais: 'gratuit', producer: 'DORA', publics: [] }] } };
    const c = accessConditions(s, { now: NOW });
    const st = Object.fromEntries(c.rows.map((r) => [r.key, r.state]));
    expect(st).toEqual({ provides: 'confirmed', public: 'confirmed', conditions: 'unknown', coverage: 'unknown', cost: 'declared', languages: 'unknown', accessibility: 'confirmed', hours: 'confirmed', booking: 'confirmed', documents: 'unknown', waiting: 'unknown' });
    expect(c.rows.find((r) => r.key === 'cost')?.producers).toEqual(['DORA']);
    expect(Object.fromEntries(accessConditions({ ...s, ...verified(200) }, { now: NOW }).rows.map((r) => [r.key, r.state])).hours).toBe('outdated');
    expect(accessConditions({ ...s, provenance: { contentStatus: 'LAB_UNVERIFIED' } }, { now: NOW }).rows.find((r) => r.key === 'hours')?.state).toBe('declared');
    expect(c.rows.map((r) => r.key)).toEqual([...ACCESS_ROWS]);
    expect(knownCount(c)).toBe(6);
  });
  it('never invents: a waiting time is always unknown; « not accessible » is never inferred from a false flag; online booking only when the caller says so', () => {
    const c = accessConditions({ accessibilite_pmr: false, telephone: null }, { now: NOW });
    expect(c.rows.find((r) => r.key === 'waiting')).toEqual({ key: 'waiting', state: 'unknown', values: [] });
    expect(c.rows.find((r) => r.key === 'accessibility')?.state).toBe('unknown');
    expect(c.rows.find((r) => r.key === 'booking')?.values).toEqual([]);
    expect(accessConditions({ adresse: 'x' }, { now: NOW, onlineBooking: true }).rows.find((r) => r.key === 'booking')?.values).toEqual(['online_ada', 'on_site']);
  });
});

describe('R11-E appointment preparation (M05) — from the appointment only', () => {
  const a = { id: 'a1', state: 'CONFIRMED', startsAt: '2026-12-10T09:00:00.000Z', mode: 'IN_PERSON', location: { address: '1 rue X, 67000 Strasbourg', verified: false, stepFreeAccess: false },
    service: { name: 'Accueil social' }, canReschedule: true, canCancel: true, reschedule: { until: '2026-12-09T09:00:00.000Z' } };
  it('objective, place (unverified said), map, access unknown (not « inaccessible »), move limit, documents not published', () => {
    const p = appointmentPreparation(a, NOW);
    expect(p).toEqual(expect.objectContaining({ objective: 'Accueil social', mode: 'IN_PERSON', access: 'unknown', canMove: true, moveUntil: '2026-12-09T09:00:00.000Z', documents: 'not_published' }));
    expect(p?.place).toEqual({ address: '1 rue X, 67000 Strasbourg', verified: false, map: mapSearchUrl('1 rue X, 67000 Strasbourg') });
    expect(p?.place?.map.startsWith('https://www.openstreetmap.org/search?query=')).toBe(true);
  });
  it('nothing for a past, cancelled or refused appointment', () => {
    expect(appointmentPreparation({ ...a, startsAt: '2026-11-01T09:00:00.000Z' }, NOW)).toBeNull();
    expect(appointmentPreparation({ ...a, state: 'CANCELLED' }, NOW)).toBeNull();
    expect(appointmentPreparation({ ...a, state: 'REFUSED' }, NOW)).toBeNull();
  });
});

describe('R11-E « Par où commencer ? », life events, safety', () => {
  const routes = fs.readFileSync('src/pages/index.jsx', 'utf8');
  it('five starting points; every route is a real route of the router; the assisted profile has human channels', () => {
    expect(START_PROFILES.map((p) => p.id)).toEqual(['knows_aid', 'problem', 'whom', 'several', 'assisted']);
    for (const p of START_PROFILES) for (const r of p.routes) expect(routes, r.to).toContain(`path="${r.to.split('?')[0]}"`);
    expect(routes).toContain('path="/par-ou-commencer"'); expect(routes).toContain('path="/structures/comparer"');
    expect(START_PROFILES.find((p) => p.id === 'assisted')?.human).toBe(true);
  });
  it('the ten life events of CC:OPP-14 each resolve to a sourced « Ma situation » entry', () => {
    expect(LIFE_EVENTS.map((e) => e.id)).toEqual(['arrival', 'birth', 'separation', 'bereavement', 'job_loss', 'leaving_ase', 'retirement', 'disability', 'housing', 'territory_change']);
    for (const e of LIFE_EVENTS) {
      const s = SITUATION_BY_ID.get(e.situation);
      expect(s, e.id).toBeTruthy();
      for (const st of s.steps) (st.kind === 'stepType' ? st.sources : [st.fiche]).forEach((f) => expect(f.url).toMatch(/^https:\/\/www\.service-public\.gouv\.fr\//));
    }
  });
  it('crisis numbers come only from the verified catalogue, with their Service-Public source', () => {
    for (const n of SAFETY_NUMBERS) expect(Object.keys(socialRef.emergency)).toContain(n);
    expect(SAFETY_NUMBERS).toContain('3919');
    expect(EMERGENCY_FICHE?.url).toMatch(/^https:\/\/www\.service-public\.gouv\.fr\/particuliers\/vosdroits\/F\d+$/);
  });
  it('quick exit replaces the page (no history entry for it) and empties this tab’s session storage — and the text never claims to erase the history', () => {
    const w = { location: { replace: vi.fn() }, sessionStorage: { clear: vi.fn() } };
    quickExit(w);
    expect(w.sessionStorage.clear).toHaveBeenCalled(); expect(w.location.replace).toHaveBeenCalledWith(QUICK_EXIT_URL);
    const src = fs.readFileSync('src/components/safety/QuickExit.jsx', 'utf8');
    expect(src).toContain('Il n’efface pas votre historique de navigation');
    expect(sensitiveSituation('violences')).toBe(true); expect(sensitiveSituation('loyer-impaye')).toBe(false); expect(sensitiveSituation(null)).toBe(false);
  });
});

describe('R11-E neutral notices (CC:OPP-10/17, M07)', () => {
  it('a person who chose « Messages discrets » gets the minimal message even for a verified ordinary service; a read failure counts as yes', async () => {
    const rec = { id: 'a1', citizenUserId: 'u1' };
    expect((await resolveNotificationPrivacy(rec, { resolveSensitivity: () => 'ordinary', wantsNeutral: () => false })).level).toBe('reduced');
    expect(await resolveNotificationPrivacy(rec, { resolveSensitivity: () => 'ordinary', wantsNeutral: () => true })).toEqual({ sensitivity: 'ordinary', level: 'minimal', neutralByChoice: true });
    expect((await resolveNotificationPrivacy(rec, { resolveSensitivity: () => 'ordinary', wantsNeutral: () => { throw new Error('db'); } })).level).toBe('minimal');
    // an injected resolver without the choice keeps the earlier behaviour (no database read); sensitive stays minimal anyway
    expect((await resolveNotificationPrivacy(rec, { resolveSensitivity: () => 'ordinary' })).level).toBe('reduced');
    expect((await resolveNotificationPrivacy(rec, { resolveSensitivity: () => 'sensitive', wantsNeutral: () => false })).level).toBe('minimal');
  });
});

describe('R11-E wording and storage guards', () => {
  const NEW = ['src/pages/ParOuCommencer.jsx', 'src/pages/StructureCompare.jsx', 'src/components/parcours/StepFollowUp.jsx', 'src/components/parcours/ActionPlanSummary.jsx',
    'src/components/parcours/LifeChangeCheck.jsx', 'src/components/parcours/SaveStateNote.jsx', 'src/components/structures/AccessConditions.jsx', 'src/components/rdv/AppointmentPreparation.jsx',
    'src/components/account/ActionDashboard.jsx', 'src/components/account/CitizenControlPanel.jsx', 'src/components/account/DiscreetNoticesToggle.jsx', 'src/components/safety/QuickExit.jsx',
    'src/lib/journeyLabels.js', 'src/hooks/useSaveQueue.js', 'src/lib/parcoursFollowup.js', 'src/lib/accessConditions.js', 'src/lib/appointmentPrep.js', 'src/lib/startProfiles.js', 'src/lib/safety.js'];
  it('no French default and no translation states an entitlement (api/lib/entitlementWording.js and the i18n guard)', () => {
    const fr = NEW.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/t\('journey:[^']+',\s*'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]));
    expect(fr.length).toBeGreaterThan(150);
    expect(fr.filter((s) => claimsEntitlement(s))).toEqual([]);
    for (const lang of ['en', 'de', 'tr', 'ar', 'uk']) {
      const j = JSON.parse(fs.readFileSync(path.join('src/i18n/locales', lang, 'journey.json'), 'utf8'));
      expect(Object.keys(j).length, lang).toBeGreaterThan(240);
      expect(Object.values(j).filter((v) => /entitled|Anspruch|hakkınız var|يحق لك|маєте право на отримання/i.test(String(v))), lang).toEqual([]);
    }
  });
  it('the new citizen-journey code writes nothing to localStorage or sessionStorage (only the quick exit and sign-out EMPTY session storage)', () => {
    for (const f of NEW) {
      const src = fs.readFileSync(f, 'utf8');
      expect(/localStorage\.setItem|sessionStorage\.setItem|localStorage\[|indexedDB/.test(src), f).toBe(false);
    }
    const session = fs.readFileSync('src/lib/citizenSession.js', 'utf8');
    expect(session).toMatch(/clearDeviceOnSignOut/); expect(session).toMatch(/storage\.clearAll\(\)/); expect(session).toMatch(/sessionStorage\.clear\(\)/);
  });
});
