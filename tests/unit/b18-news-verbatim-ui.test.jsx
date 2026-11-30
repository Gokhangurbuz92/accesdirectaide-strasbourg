// @vitest-environment jsdom
/* global document */
/**
 * B18 — the verbatim lane in the interface: the card and the article page show the title and the excerpt exactly as published (French, marked lang="fr",
 * never shortened), labelled « Extrait », the attribution line with the licence link and the extraction date, the link to the original article — and no
 * picture, no summary and no simplified (FALC) block. The labels are translated; the quoted words and the source line stay French.
 */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { createElement as h } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../../src/i18n/index.js';
import NewsCardV2 from '../../src/components/news/NewsCardV2.jsx';
import ActualiteDetail from '../../src/pages/ActualiteDetail.jsx';

const TITLE = 'Contrôles de la CNIL : une charte pour tout comprendre';
// long enough that the lane-A card would have shortened it (200 characters)
const EXCERPT = 'La CNIL peut effectuer des contrôles auprès de l’ensemble des organismes qui traitent des données personnelles. Afin d’assurer une plus grande transparence sur cette activité et favoriser le bon déroulement des investigations, la CNIL présente une charte des contrôles.';
const VERBATIM = { attribution: 'Source : CNIL – https://www.cnil.fr', licence: 'CC BY-ND 4.0 FR', licenceUrl: 'https://creativecommons.org/licenses/by-nd/4.0/deed.fr',
  evidenceUrl: 'https://www.cnil.fr/fr/mentions-legales', publisher: 'CNIL', extractedAt: '2026-11-24T06:00:00.000Z', sourceUrl: 'https://www.cnil.fr/fr/controles-de-la-cnil-une-charte-pour-tout-comprendre' };
const card = { id: 'v1', slug: 'controles-v1', titre: TITLE, resume: EXCERPT, summary_falc: null, lane: 'V', auto_publish: true, published_at: '2026-11-24T07:00:00Z',
  date_publication: '2026-11-23T12:00:00Z', publisher: 'CNIL', topics: ['technologie'], geo: { scope: 'france' }, coverage: [], image: null, sourceUrl: VERBATIM.sourceUrl, verbatim: VERBATIM };

const lang = async (code) => { await act(async () => { await setLanguage(code, { persist: false }); }); };
afterEach(async () => { cleanup(); vi.unstubAllGlobals(); await lang('fr'); });

describe('B18 — news card, verbatim lane', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => null }))); });
  it('shows the excerpt whole and unchanged under « Extrait », the attribution, licence link, extraction date and original link; no picture, no FALC text', () => {
    render(h(MemoryRouter, null, h(NewsCardV2, { item: { ...card, summary_falc: 'Texte FALC qui ne doit pas paraître' }, falc: true })));
    const excerpt = screen.getByTestId('news-verbatim-excerpt');
    expect(excerpt).toHaveTextContent('Extrait');
    expect(excerpt.querySelector('blockquote').textContent).toBe(EXCERPT);
    expect(excerpt.querySelector('blockquote')).toHaveAttribute('lang', 'fr');
    const attribution = screen.getByTestId('news-verbatim-attribution');
    expect(attribution).toHaveTextContent('Source : CNIL – https://www.cnil.fr');
    expect(attribution).toHaveTextContent('Texte extrait le 24 novembre 2026');
    expect(attribution.querySelector('a[href="https://creativecommons.org/licenses/by-nd/4.0/deed.fr"]')).toHaveTextContent('CC BY-ND 4.0 FR');
    expect(screen.getByTestId('news-verbatim-original')).toHaveAttribute('href', VERBATIM.sourceUrl);
    expect(screen.getByTestId('actualite-title')).toHaveTextContent(TITLE);
    expect(screen.getByTestId('actualite-title')).toHaveAttribute('lang', 'fr');
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('svg[role="img"], [data-testid="news-illustration"]')).toBeNull();
    expect(document.body.textContent).not.toContain('Texte FALC');
    expect(document.body.textContent).toContain('Texte de l’éditeur repris mot pour mot');
  });
  it('in another interface language the labels are translated, the quoted words and the source line stay French, and no translation is fetched', async () => {
    await lang('de');
    render(h(MemoryRouter, null, h(NewsCardV2, { item: card })));
    expect(screen.getByTestId('news-verbatim-excerpt')).toHaveTextContent('Auszug');
    expect(screen.getByTestId('news-verbatim-excerpt').querySelector('blockquote').textContent).toBe(EXCERPT);
    expect(screen.getByTestId('news-verbatim-attribution')).toHaveTextContent('Source : CNIL – https://www.cnil.fr');
    expect(screen.getByTestId('news-verbatim-attribution')).toHaveTextContent('Lizenz:');
    expect(screen.getByTestId('actualite-title')).toHaveTextContent(TITLE);
    expect(globalThis.fetch.mock.calls.filter((c) => String(c[0]).includes('/api/translations'))).toEqual([]);
  });
});

describe('B18 — article page, verbatim lane', () => {
  it('title and excerpt unchanged, attribution with the « unchanged » and no-endorsement notes, link to the original; no picture, no full text, no FALC block', async () => {
    // even if a derived text reached the payload, the page would not show it (the handler drops it too)
    const payload = { id: 'v1', slug: 'controles-v1', titre: TITLE, resume: EXCERPT, contenu: '<p>Texte intégral à ne pas montrer</p>', summary_falc: 'Texte FALC à ne pas montrer', key_points_falc: [], image_url: null, type_actu: 'info',
      statut: 'publie', categorie: 'general', canonical_url: VERBATIM.sourceUrl, date_publication: '2026-11-23T12:00:00Z', auto_publish: true, published_at: '2026-11-24T07:00:00Z',
      source_nom: 'CNIL - Actualités', verbatim: VERBATIM, provenance: null,
      news: { ...card, contenu: null, ada: null, coverage: [], related: [] } };
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).startsWith('/api/actualites/') ? { ok: true, status: 200, json: async () => payload } : { ok: false, status: 404, json: async () => null })));
    render(h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }), },
      h(HelmetProvider, null, h(MemoryRouter, { initialEntries: ['/actualites/controles-v1'] }, h(Routes, null, h(Route, { path: '/actualites/:slug', element: h(ActualiteDetail) }))))));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(TITLE));
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('lang', 'fr');
    expect(screen.getByTestId('news-verbatim-excerpt').querySelector('blockquote').textContent).toBe(EXCERPT);
    const attribution = screen.getByTestId('news-verbatim-attribution');
    expect(attribution).toHaveTextContent('Source : CNIL – https://www.cnil.fr');
    expect(attribution).toHaveTextContent('Texte extrait le 24 novembre 2026');
    expect(attribution).toHaveTextContent('sans modification, sans résumé et sans traduction');
    expect(attribution).toHaveTextContent('ne signifie pas que l’éditeur approuve AccesDirectAide');
    expect(attribution.querySelector('a[href="https://creativecommons.org/licenses/by-nd/4.0/deed.fr"]')).not.toBeNull();
    expect(screen.getByTestId('news-verbatim-original')).toHaveAttribute('href', VERBATIM.sourceUrl);
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('figure img, [data-testid="news-image-credit"]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Texte FALC à ne pas montrer|Texte intégral à ne pas montrer/);
    expect(document.body.textContent).not.toMatch(/Illustration de la rubrique/);
  });
});
