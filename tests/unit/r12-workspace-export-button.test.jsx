// @vitest-environment jsdom
/**
 * R12 — « Télécharger mes données d'organisation » in « Mon espace de travail » (notice v20 pro_rights_v20, cgu-professionnel v15 org_access_v15): the
 * button downloads GET /api/pro/workspace?export=1 with the professional's bearer header (no token in a link, the .ics pattern), and says why it failed
 * (session expired, too many downloads, unavailable, other). No JSX in the body.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ProWorkspace from '../../src/pages/pro/Workspace.jsx';

const WS = { available: true, dashboard: { widgets: [], hidden: [] }, preferences: { savedViews: [] }, functions: [], availableWidgets: [], shortcuts: [], tools: [],
  templates: [], navigation: [] };
const json = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(body),
  blob: async () => new Blob([JSON.stringify(body)], { type: 'application/json' }) });
let calls; let exportStatus;
beforeEach(() => {
  calls = []; exportStatus = 200;
  globalThis.localStorage.setItem('pro_token', 'tok-123');
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const u = String(url); calls.push({ url: u, headers: init?.headers || {} });
    if (u.startsWith('/api/pro/workspace?export=1')) return json(exportStatus === 200 ? { ok: true, export: { memberships: [], functions: [], preferences: null } } : { error: 'X' }, exportStatus);
    if (u.startsWith('/api/pro/workspace')) return json(WS);
    return json({});
  }));
  URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); globalThis.localStorage.clear(); vi.restoreAllMocks(); });
const mount = () => render(createElement(MemoryRouter, null, createElement(ProWorkspace)));
const header = (h, name) => (typeof h?.get === 'function' ? h.get(name) : h?.[name] ?? h?.[name.toLowerCase()]);

describe('workspace: download of my organisation data', () => {
  it('a visible, labelled button of at least 44 px downloads the export with the bearer header, never a token in the URL', async () => {
    const click = vi.spyOn(globalThis.HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    mount();
    const button = await screen.findByRole('button', { name: /Télécharger mes données d’organisation/ });
    expect(button.className).toMatch(/min-h-11/);
    fireEvent.click(button);
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    const call = calls.find((c) => c.url.startsWith('/api/pro/workspace?export=1'));
    expect(call.url).toBe('/api/pro/workspace?export=1');
    expect(header(call.headers, 'Authorization')).toBe('Bearer tok-123');
    expect(URL.createObjectURL).toHaveBeenCalled(); expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([[401, /session a expiré/], [429, /Trop de téléchargements/], [503, /pas disponible pour le moment/], [500, /n’ont pas pu être téléchargées/]])(
    'HTTP %i: an explicit message, no download', async (status, message) => {
      exportStatus = status;
      const click = vi.spyOn(globalThis.HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      mount();
      fireEvent.click(await screen.findByRole('button', { name: /Télécharger mes données d’organisation/ }));
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(click).not.toHaveBeenCalled();
    });

  it('a network failure says the download failed', async () => {
    mount();
    const button = await screen.findByRole('button', { name: /Télécharger mes données d’organisation/ });
    globalThis.fetch.mockImplementationOnce(async () => { throw new TypeError('offline'); });
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(/n’ont pas pu être téléchargées/);
  });

  it('every new key exists in the five translations', () => {
    const keys = ['export_title', 'export_intro', 'export', 'export_done', 'export_failed', 'export_session_expired', 'export_rate_limited', 'export_unavailable'];
    for (const lang of ['en', 'de', 'tr', 'uk', 'ar']) {
      const d = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../src/i18n/locales/${lang}/proworkspace.json`), 'utf8'));
      for (const k of keys) expect(String(d[`workspace.${k}`] || ''), `${lang} workspace.${k}`).not.toBe('');
    }
  });
});
