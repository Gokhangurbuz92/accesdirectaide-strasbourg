// @vitest-environment jsdom
/**
 * CR-01 D-15 (H1, file 06 § 2) — share consent partage-dossier@v2 in the browser: the approved French text shown verbatim with every variable filled (never an
 * unresolved {{…}}), nothing ticked in advance, the separate health box only when health information is shared and required then, a changed choice un-ticks
 * the boxes; the request carries the scope and consent.health only with HEALTH; the closed lists equal the HDS service's; the page shows v2 only for the exact
 * version this build knows (the switch stays the HDS env, v1 stays the active text).
 */
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cr01Text, SHARE_CONSENT_VERSION_CR01, SHARE_CONSENT_VERSION_PROPOSED } from '../../src/config/legal-drafts.js';
import * as server from '../../services/hds/src/sharing.js';

const { default: ShareConsentV2 } = await import('../../src/components/hds/ShareConsentV2.jsx');
const hs = await import('../../src/lib/hdsSharing.js');
const T = cr01Text('partage-dossier');
const FUTURE = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const mount = (onSubmit = vi.fn()) => {
  render(createElement(ShareConsentV2, { structureName: 'Structure Test', dossierTitle: 'Mon dossier', busy: false, submitLabel: 'Partager', onSubmit }));
  const q = (/** @type {string} */ id) => screen.getByTestId(`hds-share-v2-${id}`);
  return { onSubmit, q };
};

describe('CR-01 D-15 — closed lists and approved text', () => {
  it('the browser lists equal the HDS service lists; v2 is a distinct version from the active v1', () => {
    expect([...hs.SHARE_PURPOSES]).toEqual([...server.SHARE_PURPOSES]);
    expect([...hs.SHARE_SECTIONS]).toEqual([...server.SHARE_SECTIONS]);
    expect(T.version).toBe('v2-2026-12-01'); expect(SHARE_CONSENT_VERSION_CR01).toBe('partage-dossier@v2-2026-12-01');
    expect(server.shareScopeRequired(SHARE_CONSENT_VERSION_CR01)).toBe(true);
    expect(server.shareScopeRequired(SHARE_CONSENT_VERSION_PROPOSED)).toBe(false);
    expect(server.shareScopeRequired('partage-dossier@lab')).toBe(false);
    expect(server.shareScopeRequired('')).toBe(false);
  });
  it('the component carries the approved French texts verbatim (defaults of the legaldraft keys), never an edited copy', () => {
    const src = readFileSync('src/components/hds/ShareConsentV2.jsx', 'utf8');
    for (const k of ['share_intro', 'share_box', 'share_health_box']) expect(src, k).toContain(`t('legaldraft:cr01.partage-dossier.${k}', ${JSON.stringify(T.texts[k])}`);
  });
  it('the HDS config default stays v1-shaped: no environment selects v2 unless the owner sets HDS_SHARE_CONSENT_VERSION', () => {
    const cfg = readFileSync('services/hds/src/config.js', 'utf8');
    expect(cfg).toContain("const shareConsentVersion = shareRaw || (production ? '' : 'partage-dossier@lab');");
    expect(readFileSync('services/hds/scalingo.json', 'utf8')).not.toMatch(/partage-dossier@v2/);
  });
});

describe('CR-01 D-15 — ShareConsentV2', () => {
  it('nothing ticked in advance; the text appears only with purpose and end date, every variable filled', () => {
    const { q } = mount();
    expect(q('incomplete')).toBeInTheDocument();
    expect(screen.queryByTestId('hds-share-v2-text')).toBeNull();
    expect(q('submit')).toBeDisabled();
    fireEvent.change(q('purpose'), { target: { value: 'HOUSING' } });
    expect(screen.queryByTestId('hds-share-v2-text')).toBeNull();
    fireEvent.change(q('end'), { target: { value: FUTURE } });
    const text = q('text').textContent || '';
    expect(text).toContain('Vous choisissez de donner accès à Structure Test à votre dossier « Mon dossier » (titre et texte) pour ma demande de logement ou d’hébergement, jusqu\'au ');
    expect(text).not.toMatch(/\{\{|\}\}/);
    expect(text).toContain('partage-dossier@v2-2026-12-01');
    expect(q('box')).not.toBeChecked();
    expect(screen.queryByTestId('hds-share-v2-health-box')).toBeNull();   // no health data chosen: no health box
    expect(q('documents')).not.toBeChecked(); expect(q('health')).not.toBeChecked();
  });
  it('the general box is required; SUMMARY only by default', () => {
    const { q, onSubmit } = mount();
    fireEvent.change(q('purpose'), { target: { value: 'ACCOMPANIMENT' } });
    fireEvent.change(q('end'), { target: { value: FUTURE } });
    fireEvent.click(q('submit'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Cochez la case pour donner votre accord.');
    fireEvent.click(q('box'));
    fireEvent.click(q('submit'));
    expect(onSubmit).toHaveBeenCalledWith({ purpose: 'ACCOMPANIMENT', sections: ['SUMMARY'], health: false }, FUTURE);
  });
  it('health information: the SEPARATE box appears, is required, and a changed choice un-ticks both boxes', () => {
    const { q, onSubmit } = mount();
    fireEvent.change(q('purpose'), { target: { value: 'RIGHTS_APPLICATION' } });
    fireEvent.change(q('end'), { target: { value: FUTURE } });
    fireEvent.click(q('documents')); fireEvent.click(q('health'));
    expect(q('text')).toHaveTextContent('(titre et texte, documents, informations de santé)');
    expect(q('health-box')).not.toBeChecked();
    expect(q('health-box').closest('label')).toHaveTextContent(T.texts.share_health_box);
    fireEvent.click(q('box'));
    fireEvent.click(q('submit'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/case distincte/);
    fireEvent.click(q('health-box'));
    fireEvent.change(q('purpose'), { target: { value: 'ORIENTATION' } });   // the text changed: agree again
    expect(q('box')).not.toBeChecked(); expect(q('health-box')).not.toBeChecked();
    fireEvent.click(q('box')); fireEvent.click(q('health-box'));
    fireEvent.click(q('submit'));
    expect(onSubmit).toHaveBeenCalledWith({ purpose: 'ORIENTATION', sections: ['SUMMARY', 'DOCUMENTS', 'HEALTH'], health: true }, FUTURE);
  });
});

describe('CR-01 D-15 — requests and the page switch', () => {
  it('answerReferral sends the scope, the end date and consent.health only with HEALTH', async () => {
    /** @type {any[]} */ const bodies = [];
    vi.stubGlobal('fetch', vi.fn(async (/** @type {string} */ url, /** @type {any} */ init = {}) => {
      const json = (/** @type {any} */ b) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (String(url).startsWith('/api/citizen/hds-ticket')) return json({ ticket: 'synthetic.ticket.value', origin: 'https://hds.example.test', expiresAt: new Date().toISOString() });
      if (String(url).startsWith('https://hds.example.test/v1/dossiers/')) { bodies.push(JSON.parse(init.body || '{}')); return json({ status: 'active' }); }
      return json({ enabled: true, features: { hdsGateway: true } });
    }));
    await hs.answerReferral('11111111-1111-4111-8111-111111111111', 'struct-a', true, SHARE_CONSENT_VERSION_CR01, { purpose: 'HOUSING', sections: ['SUMMARY'], health: true }, FUTURE);
    await hs.answerReferral('11111111-1111-4111-8111-111111111111', 'struct-a', true, SHARE_CONSENT_VERSION_CR01, { purpose: 'HOUSING', sections: ['SUMMARY', 'HEALTH'], health: true }, FUTURE);
    await hs.answerReferral('11111111-1111-4111-8111-111111111111', 'struct-a', true, SHARE_CONSENT_VERSION_PROPOSED);
    expect(bodies[0]).toEqual({ structureId: 'struct-a', accept: true, consent: { explicit: true, version: SHARE_CONSENT_VERSION_CR01 }, scope: { purpose: 'HOUSING', sections: ['SUMMARY'] }, expiresAt: FUTURE });
    expect(bodies[1].consent).toEqual({ explicit: true, version: SHARE_CONSENT_VERSION_CR01, health: true });
    expect(bodies[2]).toEqual({ structureId: 'struct-a', accept: true, consent: { explicit: true, version: SHARE_CONSENT_VERSION_PROPOSED } });   // v1: unchanged body
  });
  it('the page shows v2 only for the exact version it knows; a v2-shaped unknown version keeps sharing closed; v1 keeps its form', () => {
    const src = readFileSync('src/pages/CompteDossiersChiffres.jsx', 'utf8');
    expect(src).toContain('const v2 = scoped && state.consentVersion === SHARE_CONSENT_VERSION_CR01;');
    expect(src).toContain('const shareOpen = Boolean(state.consentVersion) && (!scoped || v2);');
    expect(src).toContain('{share.results.length && !v2 ? (');
    expect(src).toContain("if (accept && v2 && !scope) { setReferralV2(g); return; }");
  });
});
