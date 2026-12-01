// @vitest-environment jsdom
/**
 * R11 phase C — interface of the case documents (the server is mocked; every rule stays server-side):
 *   - the document view escapes everything (a body with markup shows text, never an element), carries the document's language and direction, headings;
 *   - « Rapports & documents » of a case: a new document is created from an active trame; the editor shows prefilled facts with their source, a missing
 *     fact as unknown (nothing guessed), the legal-level note of the type, and never offers sharing for an internal document;
 *   - the person's page: the document is read before answering; confirming needs the explicit statement; the answer sends the one-time challenge and the
 *     hash shown; a stale sign-in offers to sign in again and the paper alternative; refusing sends the chosen reason.
 */
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const proRdvRequest = vi.fn();
vi.mock('@/api/pro-rdv-client', () => ({ proRdvRequest: (...a) => proRdvRequest(...a) }));
const citizen = { caseDocuments: vi.fn(), caseDocumentAction: vi.fn() };
vi.mock('@/lib/citizenApi', () => ({ citizenApi: citizen }));
vi.mock('@/components/SEO', () => ({ default: () => null }));
vi.mock('@/lib/caseworkNarrative', () => ({ listNarratives: vi.fn(async () => ({})), putNarrative: vi.fn(), postWithNarrative: vi.fn() }));

const { default: CaseDocumentView } = await import('../../src/components/casework/CaseDocumentView.jsx');
const { default: CaseDocuments } = await import('../../src/components/casework/CaseDocuments.jsx');
const { default: CompteDocuments } = await import('../../src/pages/CompteDocuments.jsx');

const L = (s) => ({ fr: s, en: s, de: s, tr: s, uk: s, ar: s });
const template = { key: 'resume_citoyen', version: '1.0.0', documentType: 'RECAP_CITOYEN', label: L('Résumé'),
  sections: [{ key: 'person', label: L('La personne'), fields: [
    { key: 'structure_name', type: 'prefill', label: L('Structure'), requirement: 'optional', source: 'structure.name' },
    { key: 'person_display', type: 'prefill', label: L('Personne accompagnée'), requirement: 'optional', source: 'person.display' },
    { key: 'readable_summary', type: 'longtext', label: L('Résumé en mots simples'), requirement: 'required', maxLength: 2500 }] }] };
const body = { schema: 'ada.case-document/1', documentId: 'd1', versionNumber: 1, documentType: 'RECAP_CITOYEN', language: 'fr', title: 'Résumé', structureName: 'Org A', template, excluded: [],
  answers: { structure_name: { state: 'VALUE', origin: 'PREFILL', value: ['Org A'] }, person_display: { state: 'UNKNOWN', origin: 'PREFILL' },
    readable_summary: { state: 'VALUE', origin: 'MANUAL', value: '<img src=x onerror=alert(1)> Nous avons fait le point.' } }, computed: {} };

afterEach(() => { cleanup(); proRdvRequest.mockReset(); citizen.caseDocuments.mockReset(); citizen.caseDocumentAction.mockReset(); });

describe('CaseDocumentView', () => {
  it('shows markup as text, in the document language and direction, with headings', () => {
    const { container } = render(createElement(CaseDocumentView, { body: { ...body, language: 'ar' }, sha256: 'a'.repeat(64) }));
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/<img src=x onerror=alert\(1\)>/)).toBeTruthy();
    const art = container.querySelector('article');
    expect(art.getAttribute('lang')).toBe('ar'); expect(art.getAttribute('dir')).toBe('rtl');
    expect(screen.getByRole('heading', { level: 2, name: 'Résumé' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'La personne' })).toBeTruthy();
  });
});

describe('CaseDocuments (pro)', () => {
  it('creates a draft from an active trame; the editor shows the source of prefilled facts and an unknown fact as unknown; no sharing for an internal document', async () => {
    const trames = { trames: [{ ...template, key: 'resume_citoyen', active: true, audiences: ['CITIZEN'], kind: 'LIBRARY' }, { ...template, key: 'note_suivi', documentType: 'NOTE_SITUATION', active: true, audiences: ['INTERNAL'], kind: 'LIBRARY', label: L('Note de suivi') }], domains: [] };
    proRdvRequest.mockImplementation(async (_url, o) => {
      const q = o?.query || {}; const b = o?.body || {};
      if (q.view === 'list') return { documents: [] };
      if (q.view === 'trames') return trames;
      if (b.action === 'create') return { versionId: 'v1', documentId: 'd1', mode: 'sealed-row' };
      if (q.view === 'version') return { mode: 'sealed-row', body, trame: template, stale: [], integrity: null, versions: [{ id: 'v1', versionNumber: 1, status: 'DRAFT' }], acknowledgements: [], ackEvents: [],
        version: { id: 'v1', caseId: 'c1', number: 1, status: 'DRAFT', documentStatus: 'ACTIVE', documentType: 'NOTE_SITUATION', audience: 'INTERNAL', templateKey: 'note_suivi', templateVersion: '1.0.0', excluded: [],
          provenance: [{ field: 'structure_name', source: 'structure.name', snapshotAt: new Date().toISOString() }], updatedAt: new Date().toISOString() } };
      return {};
    });
    render(createElement(MemoryRouter, null, createElement(CaseDocuments, { caseId: 'c1' })));
    await screen.findByTestId('case-document-new');
    fireEvent.change(screen.getByTestId('case-document-trame'), { target: { value: 'note_suivi' } });
    fireEvent.click(screen.getByTestId('case-document-create'));
    await screen.findByTestId('case-document-editor');
    const create = proRdvRequest.mock.calls.find((c) => c[1]?.body?.action === 'create')[1].body;
    expect(create).toMatchObject({ action: 'create', caseId: 'c1', templateKey: 'note_suivi', audience: 'INTERNAL' });
    expect(String(create.idempotencyKey).length).toBeGreaterThanOrEqual(8);
    expect(screen.getByText(/Source : structure\.name/)).toBeTruthy();
    expect(screen.getByText(/Inconnu dans le dossier/)).toBeTruthy();
    expect(screen.getByTestId('case-document-legal').textContent).toMatch(/confirmation de lecture/);
    expect(screen.queryByTestId('case-document-share')).toBeNull();
  });
});

describe('CompteDocuments (person)', () => {
  const item = { id: 'r1', caseId: 'c1', versionId: 'v1', kind: 'ACKNOWLEDGEMENT', intent: 'AGREE_CONTENT', status: 'PENDING', documentType: 'PROJET_ACCOMPAGNEMENT', structureName: 'Org A', versionNumber: 1, expiresAt: new Date(Date.now() + 864e5).toISOString(), canOpen: true };
  const opened = { mode: 'sealed-row', body, html: '<p>x</p>', nonce: 'NONCE-1', reauthMinutes: 15, request: { ...item }, document: { versionId: 'v1', versionNumber: 1, documentType: 'PROJET_ACCOMPAGNEMENT', contentSha256: 'f'.repeat(64) },
    statement: { statement: 'J’ai lu ce document (version 1, empreinte ffff) et je suis d’accord avec son contenu.', notice: 'Ce n’est pas une signature électronique certifiée.', language: 'fr', textVersion: 'ack.1' } };
  it('the document is read before answering; the explicit statement is required; the challenge and the hash shown are sent', async () => {
    citizen.caseDocuments.mockResolvedValue({ items: [item], narrative: 'sealed-row' });
    citizen.caseDocumentAction.mockImplementation(async (b) => (b.action === 'open' ? opened : b.action === 'acknowledge' ? { receipt: { decidedAt: new Date().toISOString() } } : {}));
    render(createElement(MemoryRouter, null, createElement(CompteDocuments)));
    fireEvent.click(await screen.findByTestId('citizen-document-open'));
    await screen.findByTestId('citizen-document-reader');
    expect(screen.getByText(/Nous avons fait le point/)).toBeTruthy();
    const submit = screen.getByTestId('citizen-ack-submit');
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByTestId('citizen-ack-confirm'));
    fireEvent.click(submit);
    await screen.findByTestId('citizen-ack-receipt');
    const ack = citizen.caseDocumentAction.mock.calls.find((c) => c[0].action === 'acknowledge')[0];
    expect(ack).toEqual({ requestId: 'r1', action: 'acknowledge', nonce: 'NONCE-1', contentSha256: 'f'.repeat(64), confirm: true });
  });
  it('a stale sign-in offers to sign in again and the paper alternative; a refusal sends its reason', async () => {
    citizen.caseDocuments.mockResolvedValue({ items: [item], narrative: 'sealed-row' });
    const err = Object.assign(new Error('Pour confirmer, reconnectez-vous'), { code: 'REAUTH_REQUIRED', status: 401 });
    citizen.caseDocumentAction.mockImplementation(async (b) => { if (b.action === 'open') return opened; if (b.action === 'acknowledge') throw err; return { note: 'ok' }; });
    render(createElement(MemoryRouter, null, createElement(CompteDocuments)));
    fireEvent.click(await screen.findByTestId('citizen-document-open'));
    fireEvent.click(await screen.findByTestId('citizen-ack-confirm'));
    fireEvent.click(screen.getByTestId('citizen-ack-submit'));
    expect(await screen.findByRole('link', { name: 'Se reconnecter' })).toBeTruthy();
    expect(screen.getByText(/signature sur papier/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Si vous refusez/), { target: { value: 'PREFER_PAPER' } });
    fireEvent.click(screen.getByRole('button', { name: 'Refuser' }));
    await waitFor(() => expect(citizen.caseDocumentAction.mock.calls.some((c) => c[0].action === 'decline')).toBe(true));
    expect(citizen.caseDocumentAction.mock.calls.find((c) => c[0].action === 'decline')[0]).toMatchObject({ requestId: 'r1', reasonCode: 'PREFER_PAPER' });
  });
});
