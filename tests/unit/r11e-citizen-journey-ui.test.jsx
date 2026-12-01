// @vitest-environment jsdom
/* global localStorage, sessionStorage, window */
/**
 * R11-E — the citizen-journey screens in a browser DOM (jsdom): « Par où commencer ? » (five starting points, life events, verified crisis numbers, honest
 * quick exit, axe), « Mon plan d'action » (summary order and dated marks kept apart), « Mon suivi » of a step (codes only, the whole follow-up sent on
 * each change, one request at a time, « déposée » only with the confirmation box, network loss kept IN MEMORY and resent when back online), the access
 * conditions and the comparison (unknown said, no invented waiting time), the appointment preparation, the Mon Espace dashboard (real data only),
 * « Mes choix et mes recours », « Messages discrets », sign-out cleanup of the device, and Arabic RTL rendering.
 */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ parcoursFollowup: vi.fn(), parcours: vi.fn(), privacyPrefs: vi.fn(), setPrivacyPref: vi.fn() }));
vi.mock('../../src/lib/citizenApi.js', () => ({ citizenApi: api, CitizenApiError: class extends Error {} }));
vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { throw new Error('database touched'); } }) }));

import ParOuCommencer from '../../src/pages/ParOuCommencer.jsx';
import ActionPlanSummary from '../../src/components/parcours/ActionPlanSummary.jsx';
import StepFollowUp from '../../src/components/parcours/StepFollowUp.jsx';
import LifeChangeCheck from '../../src/components/parcours/LifeChangeCheck.jsx';
import AccessConditions from '../../src/components/structures/AccessConditions.jsx';
import AppointmentPreparation from '../../src/components/rdv/AppointmentPreparation.jsx';
import ActionDashboard from '../../src/components/account/ActionDashboard.jsx';
import CitizenControlPanel from '../../src/components/account/CitizenControlPanel.jsx';
import DiscreetNoticesToggle from '../../src/components/account/DiscreetNoticesToggle.jsx';
import { clearDeviceOnSignOut } from '../../src/lib/citizenSession.js';
import { setLanguage } from '../../src/i18n/index.js';

const wrap = (el) => render(h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, h(HelmetProvider, null, h(MemoryRouter, null, el))));
const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const netError = () => Object.assign(new Error('network'), { status: 0 });

beforeEach(() => { Object.values(api).forEach((f) => f.mockReset()); api.privacyPrefs.mockResolvedValue({ privacy: { neutralNotices: false, situationRecheck: false, situationRecheckOffered: false } }); });
afterEach(async () => { cleanup(); await setLanguage('fr', { persist: false }); });

describe('R11-E « Par où commencer ? »', () => {
  it('five plain-language starting points with real routes, the assisted details, life events, verified crisis numbers with their source, quick exit — no axe violation', async () => {
    const { container } = wrap(h('main', null, h(ParOuCommencer)));
    await tick();
    expect(screen.getByRole('heading', { level: 1, name: 'Par où commencer ?' })).toBeInTheDocument();
    for (const id of ['knows_aid', 'problem', 'whom', 'several', 'assisted']) expect(screen.getByTestId(`start-${id}`)).toBeInTheDocument();
    expect(within(screen.getByTestId('start-problem')).getByRole('link', { name: /Ma situation/ })).toHaveAttribute('href', '/situation');
    expect(screen.getByTestId('start-assisted-details')).toHaveTextContent('France services');
    expect(screen.getByTestId('start-assisted-details')).toHaveTextContent('demande un compte personnel');
    expect(screen.getByTestId('life-arrival')).toHaveAttribute('href', '/situation/arrivee-strasbourg');
    expect(screen.getByTestId('life-territory_change')).toHaveAttribute('href', '/situation/demenagement');
    expect(within(screen.getByTestId('safety-numbers')).getByRole('link', { name: '3919' })).toHaveAttribute('href', 'tel:3919');
    expect(screen.getByTestId('safety-numbers-source')).toHaveTextContent(/fiche F\d+ de Service-Public/);
    expect(screen.getByTestId('quick-exit-note')).toHaveTextContent('Il n’efface pas votre historique de navigation');
    expect(screen.getByTestId('human-help-block')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/vous avez droit|vous êtes éligible|vous recevrez/i);
    const r = await axe.run(container, { runOnly: ['wcag2a', 'wcag2aa'], rules: { 'color-contrast': { enabled: false } } });
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });
  it('renders right-to-left in Arabic with the translated title; French service labels stay marked French', async () => {
    await setLanguage('ar', { persist: false });
    wrap(h('main', { dir: 'rtl' }, h(ParOuCommencer)));
    await tick(50);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('من أين أبدأ؟');
    const label = within(screen.getByTestId('safety-numbers')).getAllByText((_, el) => el?.getAttribute('lang') === 'fr')[0];
    expect(label).toHaveAttribute('dir', 'ltr');
  });
});

describe('R11-E « Mon plan d’action »', () => {
  const items = [
    { id: 'a', title: 'Demander le RSA', stepType: 'RSA_DEMANDE', status: 'IN_PROGRESS', followup: { priority: 'LOW' } },
    { id: 'b', title: 'Faire une demande de logement social', stepType: 'LOGEMENT_SOCIAL_DEMANDE', status: 'SUBMITTED', dueDate: '2026-12-20T00:00:00.000Z', dueSourceUrl: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F10007',
      followup: { priority: 'HIGH', whoActs: 'ORGANISATION', awaiting: 'DECISION', expectedBy: '2027-01-10', remindOn: '2026-11-29', submittedOn: '2026-11-20' } },
    { id: 'c', title: 'Recours', stepType: 'RECOURS_ADMINISTRATIF', status: 'CLOSED', closure: 'OUTCOME_UNKNOWN' },
  ];
  it('orders by the person’s priority, groups by need, keeps official / estimate / reminder / submitted apart, lists unresolved needs with ways forward', () => {
    wrap(h(ActionPlanSummary, { items, typeLabel: (_c, f) => f, domainOf: (c) => ({ RSA_DEMANDE: 'argent', LOGEMENT_SOCIAL_DEMANDE: 'logement' }[c] || null), domainLabel: (d) => d.toUpperCase(), today: '2026-12-01' }));
    const lines = screen.getAllByTestId('plan-need').map((n) => n.textContent);
    expect(lines[0]).toMatch(/^LOGEMENT/); expect(lines[1]).toMatch(/^ARGENT/);
    const marks = screen.getAllByTestId('plan-marks')[0].textContent;
    expect(marks).toContain('Date officielle'); expect(marks).toContain('Date annoncée (estimation)'); expect(marks).toContain('Mon rappel'); expect(marks).toContain('Déposée le (selon moi)');
    expect(screen.getByTestId('plan-reminders-due')).toHaveTextContent('Faire une demande de logement social');
    expect(screen.getByTestId('plan-unresolved')).toHaveTextContent('Recours');
    expect(within(screen.getByTestId('plan-unresolved')).getByRole('link', { name: 'Contester une décision' })).toHaveAttribute('href', '/situation/contester-decision');
    expect(screen.getByTestId('action-plan-summary')).toHaveTextContent('il ne dit pas si une aide vous sera accordée');
  });
  it('« Mon suivi »: every change sends the whole coded follow-up; « déposée » needs the confirmation box; a network loss is kept in memory and resent when back online', async () => {
    const onSaved = vi.fn();
    api.parcoursFollowup.mockResolvedValue({ item: {} });
    wrap(h(StepFollowUp, { item: { id: 'a', title: 'Demander le RSA', status: 'IN_PROGRESS', followup: null }, items, onSaved }));
    fireEvent.change(screen.getByLabelText('Ma priorité'), { target: { value: 'HIGH' } });
    await tick();
    expect(api.parcoursFollowup).toHaveBeenLastCalledWith('a', { priority: 'HIGH', whoActs: null, awaiting: null, documents: null, channel: null, obstacles: null, remindOn: null, expectedBy: null, helpWanted: null }, {});
    expect(onSaved).toHaveBeenCalled();
    expect(screen.getByTestId('followup-save-state')).toHaveAttribute('data-state', 'saved');
    // free text is impossible: every control is a select, a checkbox or a date
    expect(screen.getByTestId('step-followup').querySelectorAll('textarea, input[type="text"]').length).toBe(0);
    // submitted: disabled until the box is ticked
    fireEvent.change(screen.getByTestId('followup-submitted-date'), { target: { value: '2026-11-30' } });
    expect(screen.getByTestId('followup-submitted-save')).toBeDisabled();
    fireEvent.click(screen.getByTestId('followup-submitted-confirm'));
    fireEvent.click(screen.getByTestId('followup-submitted-save'));
    await tick();
    expect(api.parcoursFollowup).toHaveBeenLastCalledWith('a', expect.objectContaining({ submittedOn: '2026-11-30', priority: 'HIGH' }), { confirmSubmitted: true });
    // network loss: state « offline », nothing written in browser storage, resent on the browser's « online » event
    const before = { ls: { ...localStorage }, ss: { ...sessionStorage } };
    api.parcoursFollowup.mockRejectedValueOnce(netError());
    fireEvent.click(screen.getByTestId('followup-obstacle-NO_INTERNET'));
    await tick();
    expect(screen.getByTestId('followup-save-state')).toHaveAttribute('data-state', 'offline');
    expect({ ls: { ...localStorage }, ss: { ...sessionStorage } }).toEqual(before);
    api.parcoursFollowup.mockResolvedValue({ item: {} });
    await act(async () => { window.dispatchEvent(new Event('online')); await new Promise((r) => setTimeout(r, 20)); });
    expect(api.parcoursFollowup).toHaveBeenLastCalledWith('a', expect.objectContaining({ obstacles: ['NO_INTERNET'] }), {});
    expect(screen.getByTestId('followup-save-state')).toHaveAttribute('data-state', 'saved');
    expect(screen.getByTestId('followup-alternatives')).toHaveTextContent('par téléphone ou par courrier');
  });
  it('one request at a time: a second change while saving is sent after the first, never twice in parallel', async () => {
    let release; let inFlight = 0; let maxInFlight = 0;
    api.parcoursFollowup.mockImplementation(() => { inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight); return new Promise((r) => { release = () => { inFlight -= 1; r({}); }; }); });
    wrap(h(StepFollowUp, { item: { id: 'a', status: 'IN_PROGRESS', followup: null }, items: [] }));
    fireEvent.change(screen.getByLabelText('Ma priorité'), { target: { value: 'HIGH' } });
    fireEvent.change(screen.getByLabelText('Mes documents'), { target: { value: 'READY' } });
    await tick(); expect(api.parcoursFollowup).toHaveBeenCalledTimes(1);
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 20)); });
    expect(api.parcoursFollowup).toHaveBeenCalledTimes(2);
    expect(api.parcoursFollowup.mock.calls[1][1]).toEqual(expect.objectContaining({ priority: 'HIGH', documents: 'READY' }));
    await act(async () => { release(); });
    expect(maxInFlight).toBe(1);
  });
  it('an unfavourable answer offers the appeal routes of the reviewed list — never a promise', () => {
    wrap(h(StepFollowUp, { item: { id: 'a', status: 'DECISION_NEGATIVE', followup: null }, items: [] }));
    expect(screen.getByTestId('followup-appeal')).toHaveTextContent('l’organisme ou le juge décide');
    expect(screen.getByTestId('followup-appeal-link')).toHaveAttribute('href', '/situation/contester-decision');
  });
  it('« Ma situation a changé »: compared on the device; already-planned steps are said; a step is added only on click; nothing else is sent', async () => {
    api.parcours.mockResolvedValue({ added: true });
    wrap(h(LifeChangeCheck, { items: [{ id: 'x', title: 'S’inscrire à France Travail', stepType: 'FRANCE_TRAVAIL_INSCRIPTION', status: 'IN_PROGRESS' }] }));
    await tick();
    fireEvent.change(screen.getByTestId('life-event-select'), { target: { value: 'job_loss' } });
    expect(api.parcours).not.toHaveBeenCalled();
    expect(screen.getByTestId('life-event-result')).toBeInTheDocument();
    expect(screen.getByTestId('life-recheck')).toHaveTextContent('rien n’a été modifié automatiquement');
    const buttons = screen.queryAllByRole('button', { name: 'Ajouter à mon plan' });
    if (buttons.length) {
      fireEvent.click(buttons[0]); await tick();
      expect(api.parcours).toHaveBeenCalledWith({ action: 'add', stepType: expect.stringMatching(/^[A-Z_]+$/) });
    }
    // the opt-in prompt is not offered while citizen.action_plan is closed (server says situationRecheckOffered: false)
    expect(screen.queryByTestId('life-prompt-optin')).toBeNull();
  });
});

describe('R11-E access conditions and appointment preparation', () => {
  it('each row says its trust state; the waiting time and documents are « Non connu » with what to do; listing ≠ guarantee', () => {
    wrap(h(AccessConditions, { structure: { id: 's1', services: ['Accueil'], horaires: 'Lun 9h-12h', telephone: '0300000000', provenance: { contentStatus: 'VERIFIED', verifiedAt: new Date().toISOString() } } }));
    expect(screen.getByTestId('access-row-hours')).toHaveAttribute('data-state', 'confirmed');
    expect(screen.getByTestId('access-row-waiting')).toHaveAttribute('data-state', 'unknown');
    expect(screen.getByTestId('access-row-waiting')).toHaveTextContent('que s’il est connu de façon fiable');
    expect(screen.getByTestId('access-row-documents')).toHaveTextContent('demandez la liste au lieu');
    expect(screen.getByTestId('access-verified')).toHaveTextContent('ne garantit ni une place, ni un rendez-vous');
  });
  it('« Préparer mon rendez-vous »: objective, place, map, accessibility unknown, documents not published, move limit, write to the structure', () => {
    const onWrite = vi.fn();
    wrap(h(AppointmentPreparation, { onWrite, appointment: { id: 'a1', state: 'CONFIRMED', startsAt: '2099-01-10T09:00:00.000Z', mode: 'IN_PERSON', canReschedule: true, canCancel: true, reschedule: { until: '2099-01-09T09:00:00.000Z' },
      location: { address: '1 rue X', verified: true, stepFreeAccess: false }, service: { name: 'Accueil social' }, structure: { slug: 'caf' } } }));
    expect(screen.getByTestId('rdv-prep-objective')).toHaveTextContent('Accueil social');
    expect(within(screen.getByTestId('rdv-prep-place')).getByRole('link', { name: /OpenStreetMap/ })).toHaveAttribute('href', expect.stringContaining('openstreetmap.org/search'));
    expect(screen.getByTestId('rdv-prep-access')).toHaveTextContent('non renseignée');
    expect(screen.getByTestId('rdv-prep-documents')).toHaveTextContent('n’a pas publié de liste');
    fireEvent.click(screen.getByRole('button', { name: 'écrire à la structure' }));
    expect(onWrite).toHaveBeenCalled();
  });
});

describe('R11-E Mon Espace and citizen control', () => {
  it('the dashboard shows only the parts the server returned: « J’ai besoin d’aide » first, to-dos, awaited, decisions, the opt-in re-check prompt', () => {
    wrap(h(ActionDashboard, { summary: { parcours: { total: 3, open: 2, toDo: { count: 4, first: [{ id: '1', title: 'Demander le RSA' }] }, awaiting: 1 }, orientations: { pending: 2 }, situationRecheck: true } }));
    expect(screen.getByTestId('dash-need-help')).toHaveAttribute('href', '/par-ou-commencer#assisted');
    expect(screen.getByTestId('dash-todo')).toHaveTextContent('Demander le RSA'); expect(screen.getByTestId('dash-todo')).toHaveTextContent('et 3 autre(s)');
    expect(screen.getByTestId('dash-awaiting')).toHaveTextContent('1 démarche(s)');
    expect(screen.getByTestId('dash-decide')).toHaveTextContent('2 proposition(s)');
    expect(screen.getByTestId('dash-recheck')).toBeInTheDocument();
    cleanup();
    wrap(h(ActionDashboard, { summary: {} }));
    expect(screen.getByTestId('dash-need-help')).toBeInTheDocument();
    for (const id of ['dash-todo', 'dash-awaiting', 'dash-decide', 'dash-recheck']) expect(screen.queryByTestId(id)).toBeNull();
  });
  it('« Mes choix et mes recours » routes to the existing mechanisms; a complaint goes to the contact form (support tickets: integration point)', () => {
    wrap(h(CitizenControlPanel));
    expect(screen.getByTestId('control-other_pro')).toHaveAttribute('href', '/compte/accompagnements');
    expect(screen.getByTestId('control-refuse')).toHaveAttribute('href', '/compte/orientations');
    expect(screen.getByTestId('control-withdraw_trust')).toHaveAttribute('href', '/compte/delegations');
    expect(screen.getByTestId('control-complaint')).toHaveAttribute('href', '/contact?sujet=autre');
    expect(screen.getByTestId('citizen-control')).toHaveTextContent('pas par la personne concernée');
  });
  it('« Messages discrets »: off by default from the server, one request per click, the server’s answer shown', async () => {
    api.setPrivacyPref.mockResolvedValue({ privacy: { neutralNotices: true } });
    wrap(h(DiscreetNoticesToggle)); await tick();
    const box = screen.getByTestId('discreet-notices-toggle');
    expect(box).not.toBeChecked();
    fireEvent.click(box); await tick();
    expect(api.setPrivacyPref).toHaveBeenCalledWith('neutral_notices', true);
    expect(screen.getByTestId('discreet-notices-toggle')).toBeChecked();
    expect(screen.getByTestId('discreet-notices')).toHaveTextContent('Mon Espace affiche toujours le détail');
  });
  it('sign-out empties what this browser kept of the person’s situation (questionnaire answers, session storage) — interface choices stay', async () => {
    const { storage } = await import('../../src/lib/storage.js');
    storage.saveSituation({ housing: 'tenant' });
    expect(storage.loadSituation()).not.toBeNull();
    localStorage.setItem('i18nextLng', 'fr');
    sessionStorage.setItem('ada_pending_verify_email', 'x@example.test');
    await clearDeviceOnSignOut();
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.getItem('i18nextLng')).toBe('fr');
    expect(storage.loadSituation()).toBeNull();
  });
});
