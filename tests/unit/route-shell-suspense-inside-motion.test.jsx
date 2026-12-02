// @vitest-environment jsdom
/**
 * 02/12/2026 (owner report, R11 live): « Espace Professionnel » from the menu, and the dashboard after signing in, showed a WHITE page until a reload.
 * Reproduced on the R11 build with slow page downloads: the content was rendered, but the shell's motion wrapper stayed at `opacity: 0`.
 * Cause: the Suspense boundary sat OUTSIDE the motion wrapper (initial opacity 0). The lazy page suspended right after the wrapper mounted, React hid the
 * wrapper (display: none) and interrupted its fade-in; when the code arrived the wrapper was shown again but never faded in. A reload worked because the
 * code was cached by then. Fix: a Suspense boundary INSIDE each shell's motion wrapper, around its <Routes>, so the wrapper itself never suspends.
 */
import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement as h, lazy, Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LazyMotion, domAnimation, AnimatePresence, m } from 'framer-motion';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);
const tick = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));

/** a page whose code arrives after `ms` (a slow download) */
function slowPage(ms) {
  return lazy(() => new Promise((r) => setTimeout(() => r({ default: () => h('h1', null, 'Espace Pro') }), ms)));
}
/** the shell as in src/pages/index.jsx; `inner` puts the Suspense boundary inside the motion wrapper */
function shell(Page, inner) {
  const routes = h(Routes, null, h(Route, { path: '/pro/login', element: h(Page) }));
  const motion = h(m.div, { key: 'pro-shell', 'data-testid': 'shell', initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.05 } },
    inner ? h(Suspense, { fallback: h('p', null, 'loading') }, routes) : routes);
  const tree = h(LazyMotion, { features: domAnimation, strict: true }, h(AnimatePresence, { mode: 'wait' }, motion));
  return h(MemoryRouter, { initialEntries: ['/pro/login'] }, inner ? tree : h(Suspense, { fallback: h('p', null, 'loading') }, tree));
}
const opacityOf = (el) => Number(el.style.opacity === '' ? 1 : el.style.opacity);

describe('route shells: the motion wrapper is visible once a slow page arrives', () => {
  it('Suspense inside the motion wrapper: the page shows and the wrapper fades in', async () => {
    render(shell(slowPage(120), true));
    await tick(400);
    expect(screen.getByRole('heading', { name: 'Espace Pro' })).toBeInTheDocument();
    expect(opacityOf(screen.getByTestId('shell'))).toBeGreaterThan(0.9);
  });

  it('every shell of src/pages/index.jsx wraps its <Routes> in a Suspense INSIDE its motion wrapper', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../src/pages/index.jsx'), 'utf8');
    const shells = [...src.matchAll(/<m\.div[\s\S]*?<\/m\.div>/g)].map((x) => x[0]);
    expect(shells.length).toBe(3);   // admin, pro, public
    for (const s of shells) {
      expect(s).toMatch(/initial=\{shouldReduceMotion \? false : \{ opacity: 0/);
      // the first element inside the wrapper is a Suspense boundary, and <Routes> is inside it
      expect(s).toMatch(/className="[^"]*"\s*>\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?<Suspense fallback=\{<PageLoader \/>\}>\s*<Routes location=\{location\}>/);
      expect(s).toMatch(/<\/Routes>\s*<\/Suspense>\s*<\/m\.div>/);
    }
  });
});
