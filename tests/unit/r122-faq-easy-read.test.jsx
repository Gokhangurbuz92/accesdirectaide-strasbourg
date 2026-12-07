// @vitest-environment jsdom
/* global localStorage */
/**
 * R12.2 D4-§22-02 — « Questions fréquentes » in easy-to-read form: the French simplified draft `faq` (same rules and provisional status as the other drafts),
 * its plain-language equivalent in the five other languages (same lines, French defaults pinned to the draft), only about how the site works, never an
 * entitlement; a switch on the FAQ page turns the site-wide « Facile à lire » mode on and off.
 */
import '@testing-library/jest-dom/vitest';
import axe from 'axe-core';
import fs from 'node:fs';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FALC_PAGE_DRAFTS, FALC_DRAFT_STATUS } from '../../src/content/falc/citizenPages.fr.js';
import { buildFaqEasy } from '../../src/components/help/faqEasyContent.js';
import { claimsEntitlement } from '../../api/lib/entitlementWording.js';
import FaqEasyRead from '../../src/components/help/FaqEasyRead.jsx';
import { FalcProvider } from '../../src/contexts/FalcContext.jsx';
import { setLanguage } from '../../src/i18n/index.js';

afterEach(async () => { cleanup(); try { localStorage.removeItem('falc-mode'); } catch { /* */ } await setLanguage('fr'); });
const draft = FALC_PAGE_DRAFTS.faq;
const lines = (d) => [d.title, ...d.blocks.flatMap((b) => [b.heading, ...b.lines])];

describe('content', () => {
  it('the French draft covers the site, search, account, appointments, personal information and help — provisional status', () => {
    expect(draft).toMatchObject({ id: 'faq', page: '/questions-frequentes', status: FALC_DRAFT_STATUS });
    expect(draft.blocks.map((b) => b.heading)).toEqual(['Le site', 'Chercher une information', 'Votre compte', 'Les rendez-vous', 'Vos informations personnelles', 'Besoin d’aide ?']);
  });
  it('the plain-language source (French defaults) is the draft, line for line', () => {
    const fr = buildFaqEasy((_k, d) => d);
    expect(lines(fr)).toEqual(lines(draft));
  });
  it('how the site works only: no law, no entitlement, no « FALC validé »', () => {
    const all = lines(draft);
    expect(all.filter((s) => claimsEntitlement(s))).toEqual([]);
    expect(all.filter((s) => /\b(loi|article|code de|droit à|vous avez droit|éligible)\b/i.test(s))).toEqual([]);
    expect(all.filter((s) => /FALC|valid[ée]/i.test(s))).toEqual([]);
  });
  it('every other language has every line, none left in French', () => {
    const keys = [...fs.readFileSync('src/components/help/faqEasyContent.js', 'utf8').matchAll(/t\('help:(faq\.easy\.[^']+)'/g)].map((m) => m[1]);
    expect(keys.length).toBe(lines(draft).length);
    for (const l of ['en', 'tr', 'ar', 'de', 'uk']) {
      const d = JSON.parse(fs.readFileSync(`src/i18n/locales/${l}/help.json`, 'utf8'));
      for (const k of [...keys, 'faq.easy.toggle_on', 'faq.easy.toggle_off', 'faq.easy.plain_label']) {
        expect(d[k], `${l} ${k}`).toBeTruthy();
        expect(claimsEntitlement(d[k]), `${l} ${k}`).toBe(false);
      }
      expect(keys.filter((k) => lines(draft).includes(d[k]) && !/^(CCAS|France Services)/.test(d[k])), l).toEqual([]);
    }
  });
});

describe('display', () => {
  const show = () => render(h('main', null, h('h1', null, 'Questions fréquentes'), h(FalcProvider, null, h(FaqEasyRead))));
  it('off by default: only the switch; on: the French draft with its provisional label, no axe violation', async () => {
    const { container } = show();
    const toggle = screen.getByTestId('faq-easy-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('falc-page-draft')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('falc-page-draft')).toHaveAttribute('data-falc-draft', 'faq');
    expect(screen.getByTestId('falc-draft-label')).toHaveTextContent('Texte simplifié provisoire');
    expect(localStorage.getItem('falc-mode')).toBe('true');
    const r = await axe.run(container, { runOnly: ['wcag2a', 'wcag2aa'], rules: { 'color-contrast': { enabled: false } } });
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });
  it('in another language: the plain-language version in that language (Arabic right to left), not the French draft', async () => {
    await act(async () => { await setLanguage('ar'); });
    localStorage.setItem('falc-mode', 'true');
    show();
    expect(screen.queryByTestId('falc-page-draft')).toBeNull();
    const box = screen.getByTestId('faq-easy-plain');
    expect(box).toHaveAttribute('lang', 'ar'); expect(box).toHaveAttribute('dir', 'rtl');
    expect(box).toHaveTextContent('الموقع مجاني.');
  });
  it('the FAQ page carries the switch', () => {
    expect(fs.readFileSync('src/pages/QuestionsFrequentes.jsx', 'utf8')).toMatch(/<FaqEasyRead \/>/);
  });
});
