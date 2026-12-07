// @vitest-environment jsdom
/* global window */
/**
 * R12.2-D — citizen needs study, UI part (docs/product/CITIZEN_NEEDS_GAP_STUDY_R122.md): an unrecognised text in « Ma situation » no longer ends on a
 * dead end (the human-help block, as on every other dead end, with nothing sent); « Quitter rapidement » also works from the keyboard (Shift ×3) and
 * says so in the six languages. No JSX in the test body.
 */
import '@testing-library/jest-dom/vitest';
import axe from 'axe-core';
import fs from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../../src/i18n/index.js';
import Situation from '../../src/pages/Situation.jsx';

const safety = vi.hoisted(() => ({ exits: 0 }));
vi.mock('../../src/lib/safety.js', async (orig) => ({ ...(await orig()), quickExit: () => { safety.exits += 1; } }));

const page = (path) => render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [path] },
  createElement(Routes, null, createElement(Route, { path: '/situation', element: createElement(Situation) }), createElement(Route, { path: '/situation/:id', element: createElement(Situation) })))));

let fetchSpy;
beforeEach(() => { safety.exits = 0; fetchSpy = vi.fn(async () => { throw new Error('no request expected'); }); globalThis.fetch = fetchSpy; });
afterEach(async () => { cleanup(); await setLanguage('fr', { persist: false }); });

describe('R12.2-D « Ma situation » finder without a match', () => {
  it('offers the human alternative (France services, CCAS, mairie) and sends nothing', async () => {
    const { container } = page('/situation');
    expect(screen.queryByTestId('human-help-block')).toBeNull();
    fireEvent.change(screen.getByTestId('situation-text'), { target: { value: 'zzqx wq' } });
    fireEvent.click(screen.getByTestId('situation-find'));
    expect(screen.getByTestId('situation-hits')).toHaveTextContent('Nous n’avons pas reconnu votre situation');
    const help = screen.getByTestId('human-help-block');
    expect(help).toHaveTextContent('France services');
    expect(screen.getByRole('heading', { level: 3, name: 'Parler à une personne' })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    const r = await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } });
    expect(r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)).toEqual([]);
  });

  it('a recognised text does not show the block', () => {
    page('/situation');
    fireEvent.change(screen.getByTestId('situation-text'), { target: { value: 'siao' } });
    fireEvent.click(screen.getByTestId('situation-find'));
    expect(screen.getByTestId('situation-hits').querySelector('[data-situation="sans-logement"]')).not.toBeNull();
    expect(screen.queryByTestId('human-help-block')).toBeNull();
  });
});

describe('R12.2-D « Quitter rapidement » keyboard shortcut', () => {
  it('Shift three times on a violence page leaves; the hint is shown', () => {
    page('/situation/violences');
    expect(screen.getByTestId('quick-exit-shortcut')).toHaveTextContent('3 fois de suite sur la touche Maj');
    for (let i = 0; i < 3; i += 1) fireEvent.keyDown(window, { key: 'Shift' });
    expect(safety.exits).toBe(1);
  });

  it('a page without the button does not listen', () => {
    page('/situation/loyer-impaye');
    expect(screen.queryByTestId('quick-exit')).toBeNull();
    for (let i = 0; i < 3; i += 1) fireEvent.keyDown(window, { key: 'Shift' });
    expect(safety.exits).toBe(0);
  });

  it('the hint exists in the five translated languages', () => {
    for (const l of ['en', 'de', 'tr', 'ar', 'uk']) expect(JSON.parse(fs.readFileSync(`src/i18n/locales/${l}/journey.json`, 'utf8'))['exit.shortcut']).toMatch(/⇧/);
  });
});
