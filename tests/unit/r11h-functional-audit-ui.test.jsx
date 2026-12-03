// @vitest-environment jsdom
/**
 * R11-H functional audit — UI states that must not hide a failure or claim a success (AUD-209 waiting list, AUD-208 « Relancer »), and the wording
 * pairs of directive 03 §25 fixed in wtHFUN (AUD-201, AUD-210…213).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { createElement } from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ myWaitlist: vi.fn(), answerWaitlist: vi.fn(), cancelWaitlist: vi.fn() }));
vi.mock('@/lib/citizenApi', () => ({ citizenApi: api }));
const { default: WaitlistPanel } = await import('../../src/components/rdv/WaitlistPanel.jsx');
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const read = (p) => fs.readFileSync(p, 'utf8');

describe('AUD-209 waiting-list panel', () => {
  it('a failed load is said with a retry (an offered slot never silently disappears); the retry reloads', async () => {
    api.myWaitlist.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 500, code: 'server' }))
      .mockResolvedValueOnce({ entries: [{ id: 'w1', status: 'OFFERED', structure: { name: 'CCAS fictif' }, service: 'Accueil', offer: { startAt: '2026-12-10T09:00:00Z', expiresAt: '2026-12-09T09:00:00Z' } }] });
    render(createElement(WaitlistPanel, { onChanged: vi.fn(), onProblem: vi.fn() }));
    expect((await screen.findByTestId('rdv-waitlist-failed')).textContent).toMatch(/Impossible de charger vos listes d’attente/);
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByTestId('rdv-waitlist')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accepter ce créneau' })).toBeTruthy();
  });
  it('a closed or absent waiting list (503 / 404) stays hidden, as before', async () => {
    api.myWaitlist.mockRejectedValue(Object.assign(new Error('closed'), { status: 503, code: 'CAPABILITY_NOT_OPEN' }));
    const { container } = render(createElement(WaitlistPanel, { onChanged: vi.fn(), onProblem: vi.fn() }));
    await waitFor(() => expect(api.myWaitlist).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});

describe('AUD-208 « Relancer » reports what the server did', () => {
  it('the message depends on out.reminded (the 72-hour throttle may send nothing)', () => {
    const src = read('src/components/casework/CaseDocuments.jsx');
    expect(src).toMatch(/setMsg\(typeof ok === 'function' \? ok\(out\) : ok\)/);
    expect(src).toMatch(/out\?\.reminded\s+\/\/ R11-H \(AUD-208\)[\s\S]{0,400}casedocs:ack\.not_reminded/);
    for (const l of ['en', 'de', 'tr', 'uk', 'ar']) expect(JSON.parse(read(`src/i18n/locales/${l}/casedocs.json`))['ack.not_reminded'], l).toBeTruthy();
  });
});

describe('AUD-223 — the R11-X citizen screens are reachable from Mon Espace when open (never a dead route)', () => {
  it('tiles for /compte/proches and /compte/code-passage, each gated on its server part; the server returns the parts only when open', () => {
    const page = read('src/pages/MonEspace.jsx');
    expect(page).toMatch(/to: '\/compte\/proches', testid: 'tile-proches', part: 'relations'/);
    expect(page).toMatch(/to: '\/compte\/code-passage', testid: 'tile-code-passage', part: 'receptionCode'/);
    const svc = read('api/_services/mon-espace.js');
    expect(svc).toMatch(/if \(isOpen\('citizen\.relations'\) && routeServed\('citizen\/relations'\)\) summary\.relations = \{\};/);   // R12: only where the route is served
    expect(svc).toMatch(/if \(isOpen\('pro\.reception'\) && isOpen\('pro\.case_management'\) && routeServed\('citizen\/reception-code'\)\) summary\.receptionCode = \{\};/);   // R12: identified visit + served route
  });
});

describe('§25 concept pairs — wording', () => {
  it('AUD-201: « Prochain rendez-vous » marks a pending request as not confirmed (six languages)', () => {
    expect(read('src/pages/MonEspace.jsx')).toMatch(/nextAppointment\.confirmed === false[\s\S]{0,200}compte:space\.next_appointment_pending/);
    for (const l of ['en', 'de', 'tr', 'uk', 'ar']) expect(JSON.parse(read(`src/i18n/locales/${l}/compte.json`))['space.next_appointment_pending'], l).toBeTruthy();
  });
  it('AUD-211 (acknowledgement ≠ reading receipt only): the pending count names receipt, reading or agreement', () => {
    expect(read('src/lib/pilotageLabels.js')).not.toContain('Accusés de lecture en attente');
    expect(JSON.parse(read('data/reference/metrics.v1.json')).metrics.find((m) => m.id === 'ops.acknowledgements_pending').label).toMatch(/accusé de réception, lecture ou accord/);
  });
  it('AUD-212 (family ≠ legal representation): a parent of a minor is a legal representative — the FALC line says « automatiquement » and « pour un adulte »', () => {
    expect(read('src/pages/CompteProches.jsx')).toMatch(/n’est pas automatiquement votre représentant\. Pour un adulte, seul un juge/);
  });
  it('AUD-213 (note ≠ report): internal meeting notes are not called « compte rendu » (the shareable document type)', () => {
    for (const f of ['src/components/casework/CaseSections.jsx', 'src/components/casework/CaseIntakePanel.jsx']) expect(read(f), f).not.toMatch(/Compte rendu factuel/);
    expect(read('data/reference/trames/fields.v1.json')).not.toMatch(/Comptes rendus internes|Internal summaries/);
  });
  it('AUD-202/203: published and internal appointment counts only take confirmed statuses', () => {
    expect(read('api/_services/territorial-stats.js')).toMatch(/a\.status IN \('booked', 'confirmed', 'locked', 'done', 'no_show'\)/);
    expect(read('api/_services/outcome-metrics.js')).toMatch(/FILTER \(WHERE status IN \('booked', 'confirmed', 'locked', 'done', 'no_show'\)\)::int AS past/);
  });
});
