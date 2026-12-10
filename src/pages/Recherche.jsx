// @ts-nocheck
import { useEffect, useMemo, useState } from 'react';
import { searchHistoryEntry } from '@/lib/historyPrivacy';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, RotateCcw, FileText, Building2, Newspaper, ArrowRight, BookOpen, BookA, Landmark } from 'lucide-react';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import EmptyState from '@/components/ui/EmptyState';
import HumanHelpBlock from '@/components/HumanHelpBlock';
import AidesSearchForm from '@/components/search/AidesSearchForm';
import SearchResultsList from '@/components/search/SearchResultsList';
import SafetyNotice from '@/components/search/SafetyNotice';
import OrientationPanel from '@/components/search/OrientationPanel';
import { isAbortError, normalizeSearchCategory, searchAides } from '@/lib/searchClient';
import useCitizenHistory from '@/hooks/useCitizenHistory';
import { useLanguage, useT } from '@/i18n';
import { frontendEnv } from '@/config/env';
import { isBetaRestrictedPath } from '@/lib/publicBeta';
import useContentTranslation from '@/hooks/useContentTranslation';
import { ToneBar, ToneIcon } from '@/components/ui/Tone';
import { contentTone, structureTone } from '@/design/categoryTone';
import serviceTerritory from '../../data/geography/service-territory.v1.json';

const DEFAULT_LIMIT = 10;
// R32: `key` names the translated wording of each example; the example searches in the interface language
const EXAMPLE_SEARCHES = [
  { key: 'rent', query: 'loyer étudiant Strasbourg', category: 'LOGEMENT' },
  { key: 'transport', query: 'aide transport travail', category: 'MOBILITE' },
  { key: 'health', query: 'complémentaire santé solidaire', category: 'SANTE' },
];

/**
 * R32: the search library's own French error messages, in the interface language. Any other text (the server's own words) is shown as it is.
 * @returns {string | null}
 */
function knownErrorText(t, message) {
  switch (message) {
    case '':
    case 'La recherche est temporairement indisponible.': return t('search:error.unavailable', 'La recherche est temporairement indisponible.');
    case 'La recherche a été refusée par sécurité. Rechargez la page puis réessayez.': return t('search:error.refused', 'La recherche a été refusée par sécurité. Rechargez la page puis réessayez.');
    case 'Le service de recherche est temporairement indisponible.': return t('search:error.service-down', 'Le service de recherche est temporairement indisponible.');
    case 'La requête de recherche est invalide.': return t('search:error.invalid', 'La requête de recherche est invalide.');
    case 'La recherche a échoué.': return t('search:error.failed', 'La recherche a échoué.');
    default: return null;
  }
}

/** R32: one démarche result; its title and summary go through the content translation (French, marked lang="fr", until a verified translation exists) */
function DemarcheResult({ d }) {
  const { t } = useT('search');
  const tr = useContentTranslation('demarche', d);
  const description = tr.value('description');
  return (
    <li>
      <Link
        to={d.slug ? `/demarches/${d.slug}` : `/demarches/view?id=${d.id}`}
        className={`relative block overflow-hidden p-4 ps-5 bg-white rounded-xl border border-slate-200 ${contentTone('demarche').hover} hover:shadow-md transition-all group`}
      >
        <ToneBar tone={contentTone('demarche')} side="start" />
        <h3 className="font-semibold text-slate-900 group-hover:text-blue-800 transition-colors" {...tr.attrs('title')}>{tr.value('title')}</h3>
        {description && <p className="text-sm text-slate-700 mt-1 line-clamp-2" {...tr.attrs('description')}>{description}</p>}
        <span className={`inline-flex items-center gap-1 ${contentTone('demarche').text} text-sm font-medium mt-2`}>
          {t('search:link.demarche', 'Voir la démarche')} <ArrowRight className="rtl-flip h-3 w-3" />
        </span>
      </Link>
    </li>
  );
}

/** R32: one place (structure) result: its name and town are never translated, only marked French */
function StructureResult({ s }) {
  const { t } = useT('search');
  const tr = useContentTranslation('structure', s);
  const description = tr.value('description');
  return (
    <li>
      <Link
        to={s.slug ? `/structures/${s.slug}` : `/structures/view?id=${s.id}`}
        className={`relative block overflow-hidden p-4 ps-5 bg-white rounded-xl border border-slate-200 ${contentTone('structure').hover} hover:shadow-md transition-all group`}
      >
        <ToneBar tone={structureTone(s.category)} side="start" />
        <h3 className="font-semibold text-slate-900 group-hover:text-blue-800 transition-colors" {...tr.attrs('title')}>{s.title}</h3>
        {s.ville && <p className="text-xs text-slate-500 mt-0.5" {...tr.attrs('ville')}>{s.ville}</p>}
        {description && <p className="text-sm text-slate-700 mt-1 line-clamp-2" {...tr.attrs('description')}>{description}</p>}
        <span className={`inline-flex items-center gap-1 ${contentTone('structure').text} text-sm font-medium mt-2`}>
          {t('search:link.structure', 'Voir la structure')} <ArrowRight className="rtl-flip h-3 w-3" />
        </span>
      </Link>
    </li>
  );
}

/** R33: one official guide (Service-Public sheet), title through the content translation */
function GuideResult({ g }) {
  const { t } = useT('search');
  const tr = useContentTranslation('guide', g);
  return (
    <li>
      <Link to={`/bonnes-pratiques/${g.slug}`} className={`relative block overflow-hidden p-4 ps-5 bg-white rounded-xl border border-slate-200 ${contentTone('guide').hover} hover:shadow-md transition-all group`}>
        <ToneBar tone={contentTone('guide')} side="start" />
        <h3 className="font-semibold text-slate-900 group-hover:text-blue-800 transition-colors" {...tr.attrs('title')}>{tr.value('title')}</h3>
        {g.description && <p className="text-sm text-slate-700 mt-1 line-clamp-2" lang="fr">{g.description}</p>}
        <span className={`inline-flex items-center gap-1 ${contentTone('guide').text} text-sm font-medium mt-2`}>
          {t('search:link.guide', 'Lire la fiche officielle')} <ArrowRight className="rtl-flip h-3 w-3" />
        </span>
      </Link>
    </li>
  );
}

/** SRCH-DISP-1: one dispositif result (an official Service-Public fiche published as a dispositif); its title through the content translation */
function DispositifResult({ d }) {
  const { t } = useT('search');
  const tr = useContentTranslation('dispositif', d);
  return (
    <li>
      <Link to={`/dispositifs/${d.slug}`} className={`relative block overflow-hidden p-4 ps-5 bg-white rounded-xl border border-slate-200 ${contentTone('dispositif').hover} hover:shadow-md transition-all group`}>
        <ToneBar tone={contentTone('dispositif')} side="start" />
        <h3 className="font-semibold text-slate-900 group-hover:text-blue-800 transition-colors" {...tr.attrs('title')}>{tr.value('title')}</h3>
        {d.description && <p className="text-sm text-slate-700 mt-1 line-clamp-2" lang="fr" dir="ltr">{d.description}</p>}
        <span className={`inline-flex items-center gap-1 ${contentTone('dispositif').text} text-sm font-medium mt-2`}>
          {t('search:link.dispositif', 'Voir le dispositif')} <ArrowRight className="rtl-flip h-3 w-3" />
        </span>
      </Link>
    </li>
  );
}

/** R32: one news result (title and summary through the content translation) */
function ActualiteResult({ a }) {
  const { t } = useT('search');
  const tr = useContentTranslation('actualite', a);
  const description = tr.value('description');
  return (
    <li>
      <Link
        to={a.slug ? `/actualites/${a.slug}` : `/actualites/view?id=${a.id}`}
        className={`relative block overflow-hidden p-4 ps-5 bg-white rounded-xl border border-slate-200 ${contentTone('actualite').hover} hover:shadow-md transition-all group`}
      >
        <ToneBar tone={contentTone('actualite')} side="start" />
        <h3 className="font-semibold text-slate-900 group-hover:text-blue-800 transition-colors" {...tr.attrs('title')}>{tr.value('title')}</h3>
        {description && <p className="text-sm text-slate-700 mt-1 line-clamp-2" {...tr.attrs('description')}>{description}</p>}
        <span className={`inline-flex items-center gap-1 ${contentTone('actualite').text} text-sm font-medium mt-2`}>
          {t('search:link.actualite', 'Lire la suite')} <ArrowRight className="rtl-flip h-3 w-3" />
        </span>
      </Link>
    </li>
  );
}

// A-1: the communes of the service territory (INSEE code, official name); the code is what the server resolves to the commune's hierarchy
const TERRITORY_COMMUNES = /** @type {[string, string][]} */ (serviceTerritory.communes);
const INSEE_COMMUNE = /^(?:\d{5}|2[AB]\d{3})$/;

/** A-1: an INSEE commune code read from the URL or the control, or '' (anything else is ignored, never sent). @param {unknown} value */
function parseTerritory(value) {
  const code = String(value ?? '').trim().toUpperCase();
  return INSEE_COMMUNE.test(code) ? code : '';
}

/**
 * @param {string | null} value
 */
function parseLimit(value) {
  const parsed = Number.parseInt(String(value ?? DEFAULT_LIMIT), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_LIMIT;
  if (parsed < 1) return 1;
  if (parsed > 30) return 30;
  return parsed;
}

// @ts-ignore
function buildCanonicalSearchParams(/** @type {string} */ query, category, limit, situation, territory) {
  const params = new URLSearchParams();
  const trimmedQuery = query.trim();
  if (trimmedQuery) {
    params.set('q', trimmedQuery);
  }
  if (category) {
    params.set('cat', category);
  }
  if (situation) {
    params.set('situation', situation);
  }
  if (territory) {
    params.set('territoire', territory);
  }
  params.set('limit', String(parseLimit(limit)));
  return params;
}

export default function Recherche() {
  const { t } = useT('search');
  const { isSource } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const [refreshKey, setRefreshKey] = useState(0);

  const queryFromUrl = (searchParams.get('q') || '').trim();
  const situationFromUrl = (searchParams.get('situation') || searchParams.get('situations') || '').trim();
  const categoryFromUrl = normalizeSearchCategory(
    searchParams.get('cat') ||
    searchParams.get('category') ||
    searchParams.get('categorie') ||
    searchParams.get('theme')
  );
  const limitFromUrl = parseLimit(searchParams.get('limit'));
  // A-1: the commune pre-filter lives in the URL (`territoire=<INSEE code>`), so a filtered search can be shared and survives a reload
  const territoryFromUrl = parseTerritory(searchParams.get('territoire') || searchParams.get('territory'));

  const [queryInput, setQueryInput] = useState(queryFromUrl);
  const [categoryInput, setCategoryInput] = useState(categoryFromUrl);
  const [limitInput, setLimitInput] = useState(limitFromUrl);
  const [territoryInput, setTerritoryInput] = useState(territoryFromUrl);
  const [status, setStatus] = useState('idle');
  const [orientation, setOrientation] = useState(null);
  const [results, setResults] = useState([]);
  const recordHistory = useCitizenHistory();
  const [demarches, setDemarches] = useState([]);
  const [structures, setStructures] = useState([]);
  const [structuresScope, setStructuresScope] = useState(/** @type {{ scope: string, commune: string } | null} */ (null));
  const [actualites, setActualites] = useState([]);
  const [guides, setGuides] = useState([]);
  const [dispositifs, setDispositifs] = useState([]);
  const [glossaire, setGlossaire] = useState(/** @type {{ id: string, title: string, description: string }[]} */ ([]));
  const [safety, setSafety] = useState(null);
  const [meta, setMeta] = useState({ total: 0, totalAll: 0, message: null });
  // R32: what went wrong, put into words at render (the interface language may change): « too-short », or the search library's message
  const [searchError, setSearchError] = useState(/** @type {null | { code?: string, message?: string }} */ (null));

  useEffect(() => {
    setQueryInput(queryFromUrl);
    setCategoryInput(categoryFromUrl);
    setLimitInput(limitFromUrl);
    setTerritoryInput(territoryFromUrl);
  }, [queryFromUrl, categoryFromUrl, limitFromUrl, territoryFromUrl]);

  useEffect(() => {
    if (!queryFromUrl) {
      setStatus('idle');
      setResults([]);
      setDemarches([]);
      setStructures([]); setStructuresScope(null);
      setActualites([]);
      setGuides([]);
      setDispositifs([]);
      setGlossaire([]);
      setSafety(null);
      setOrientation(null);
      setMeta({ total: 0, totalAll: 0, message: null });
      setSearchError(null);
      return;
    }

    if (queryFromUrl.length < 2) {
      setStatus('error');
      setResults([]);
      setDemarches([]);
      setStructures([]); setStructuresScope(null);
      setActualites([]);
      setGuides([]);
      setDispositifs([]);
      setGlossaire([]);
      setSafety(null);
      setOrientation(null);
      setMeta({ total: 0, totalAll: 0, message: null });
      setSearchError({ code: 'too-short' });
      return;
    }

    let isMounted = true;
    setStatus('loading');
    setSearchError(null);

    const controller = new AbortController();

    searchAides({
      query: queryFromUrl,
      category: categoryFromUrl,
      limit: limitFromUrl,
      situations: situationFromUrl ? [situationFromUrl] : undefined,
      territory: territoryFromUrl || undefined,
      signal: controller.signal,
    })
      .then((response) => {
        if (!isMounted) return;

        setResults(response.results);
        setDemarches(response.demarches || []);
        setStructures(response.structures || []);
        setStructuresScope(response.structuresScope ? { scope: response.structuresScope, commune: response.structuresCommune || '' } : null);
        setActualites(response.actualites || []);
        setGuides(response.guides || []);
        setDispositifs(response.dispositifs || []);
        setGlossaire(response.glossaire || []);
        setSafety(response.safety || null);
        setOrientation(response.orientation || null);
        setMeta(response.meta);
        const hasAny = response.results.length > 0 || (response.demarches?.length > 0) || (response.structures?.length > 0) || (response.actualites?.length > 0) || (response.guides?.length > 0) || (response.dispositifs?.length > 0) || (response.glossaire?.length > 0);
        setStatus(hasAny ? 'success' : 'empty');
      })
      .catch((error) => {
        if (!isMounted || isAbortError(error)) return;
        setResults([]);
        setDemarches([]);
        setStructures([]); setStructuresScope(null);
        setActualites([]);
        setGuides([]);
        setDispositifs([]);
      setGlossaire([]);
        setSafety(null);
        setOrientation(null);
        setMeta({ total: 0, totalAll: 0, message: null });
        setStatus('error');
        setSearchError({ message: error.message || '' });
      });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [queryFromUrl, categoryFromUrl, limitFromUrl, situationFromUrl, territoryFromUrl, refreshKey]);

  // R12 (C11): a finished search goes to the person's opt-in history (signed-in only; the server keeps nothing unless history is on)
  useEffect(() => {
    // R13 (AIPD C11, E2; closure 10/12/2026): a sensitive or identifying query is never recorded — searchHistoryEntry returns null (same filter on the server)
    if ((status === 'success' || status === 'empty') && queryFromUrl) { const e = searchHistoryEntry(queryFromUrl); if (e) recordHistory(e); }
  }, [status, queryFromUrl, recordHistory]);

  const knownError = searchError?.code === 'too-short'
    ? t('search:error.too-short', 'Veuillez saisir au moins 2 caractères pour lancer la recherche.')
    : searchError ? knownErrorText(t, searchError.message) : null;
  const errorMessage = searchError ? (knownError ?? searchError.message) : '';
  // the server's own words are French: marked as such when the interface is in another language
  const errorDescription = searchError && knownError === null && !isSource ? <span lang="fr" dir="ltr">{errorMessage}</span> : errorMessage;
  const total = meta.totalAll || meta.total;
  const orientationOpen = !frontendEnv.flags.publicBeta || !isBetaRestrictedPath('/orientation');

  const liveMessage = useMemo(() => {
    if (status === 'loading') return t('search:live.loading', 'Recherche en cours...');
    if (status === 'success') return t('search:live.found', { count: total, defaultValue_one: '{{count}} résultat trouvé.', defaultValue_other: '{{count}} résultats trouvés.' });
    if (status === 'empty') return t('search:live.empty', 'Aucun résultat trouvé.');
    if (status === 'error') return t('search:live.error', 'Erreur de recherche: {{message}}', { message: errorMessage });
    return t('search:live.ready', 'Recherche prête.');
  }, [status, total, errorMessage, t]);

  // R32: the example searches in the interface language (a later cross-language lexicon makes them searchable in every language)
  const exampleQueries = {
    rent: t('search:example.rent', 'loyer étudiant Strasbourg'),
    transport: t('search:example.transport', 'aide transport travail'),
    health: t('search:example.health', 'complémentaire santé solidaire'),
  };
  const exampleQuery = (example) => exampleQueries[example.key] ?? example.query;

  // A-1: a code given in the URL that is not one of the listed communes stays selectable (shown by its code), so the control always says what is applied
  const territoryOptions = useMemo(() => {
    const listed = TERRITORY_COMMUNES.map(([code, label]) => ({ code, label }));
    return territoryFromUrl && !listed.some((o) => o.code === territoryFromUrl) ? [{ code: territoryFromUrl, label: territoryFromUrl }, ...listed] : listed;
  }, [territoryFromUrl]);

  // @ts-ignore
  const applySearch = (/** @type {string} */ query, /** @type {unknown} */ category, /** @type {any} */ limit, /** @type {unknown} */ territory = territoryInput) => {
    const normalizedCategory = normalizeSearchCategory(category);
    const nextParams = buildCanonicalSearchParams(query, normalizedCategory, limit, situationFromUrl, parseTerritory(territory));
    const currentParams = buildCanonicalSearchParams(queryFromUrl, categoryFromUrl, limitFromUrl, situationFromUrl, territoryFromUrl);

    setSearchParams(nextParams);
    if (nextParams.toString() === currentParams.toString()) {
      setRefreshKey((value) => value + 1);
    }
  };

  const handleSubmit = (/** @type {{ preventDefault: () => void; }} */ event) => {
    event.preventDefault();
    applySearch(queryInput, categoryInput, limitInput);
  };

  const handleRetry = () => {
    setRefreshKey((value) => value + 1);
  };

  const handleExampleClick = (example) => {
    const query = exampleQuery(example);
    setQueryInput(query);
    setCategoryInput(example.category);
    applySearch(query, example.category, limitInput);
  };

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      <SEO
        title={t('search:seo.title', 'Recherche - Aides')}
        description={t('search:seo.description', 'Recherchez rapidement des aides sociales par mots-clés et catégorie.')}
        path="/recherche"
      />

      <div className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 lg:pt-12">
        <header className="mb-6">
          <h1 className="text-3xl font-bold text-slate-900">{t('search:page.title', 'Recherche intelligente')}</h1>
          <p className="mt-2 max-w-3xl text-slate-700">
            {t('search:page.intro', 'Saisissez votre besoin pour trouver rapidement des aides pertinentes.')}
          </p>
        </header>

        <AidesSearchForm
          query={queryInput}
          category={categoryInput}
          limit={limitInput}
          onQueryChange={setQueryInput}
          onCategoryChange={setCategoryInput}
          onLimitChange={setLimitInput}
          territory={territoryInput}
          territoryOptions={territoryOptions}
          onTerritoryChange={setTerritoryInput}
          onSubmit={handleSubmit}
          isLoading={status === 'loading'}
        />

        <p className="sr-only" role="status" aria-live="polite">
          {liveMessage}
        </p>

        <section className="mt-8">
          {status === 'idle' && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6" data-testid="search-idle-state">
              <div className="mb-4 flex items-center gap-3">
                <div className="rounded-full bg-blue-100 p-2 text-blue-700">
                  <Search className="h-5 w-5" />
                </div>
                <p className="font-semibold text-slate-900">{t('search:idle.title', 'Exemples de recherche')}</p>
              </div>
              <p className="text-sm text-slate-700">
                {t('search:idle.text', 'Lancez une requête avec une expression naturelle, puis affinez avec la catégorie.')}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {EXAMPLE_SEARCHES.map((example) => (
                  <Button
                    key={`${example.query}-${example.category}`}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleExampleClick(example)}
                  >
                    {exampleQuery(example)}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {status === 'loading' && (
            <div className="space-y-3" data-testid="search-loading-state">
              {[1, 2, 3].map((value) => (
                <div key={value} className="rounded-xl border border-slate-200 bg-white p-5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="mt-3 h-5 w-3/4" />
                  <Skeleton className="mt-2 h-4 w-full" />
                  <Skeleton className="mt-2 h-4 w-2/3" />
                </div>
              ))}
            </div>
          )}

          {status === 'error' && (
            <EmptyState
              headingLevel={2}   // G14-CHAN (axe heading-order): directly under the page h1
              title={t('search:error.title', 'Impossible de charger les résultats')}
              description={errorDescription}
              icon={<RotateCcw className="h-6 w-6" />}
              actions={
                <Button type="button" variant="outline" onClick={handleRetry}>
                  <RotateCcw className="me-2 h-4 w-4" />
                  {t('search:retry', 'Réessayer')}
                </Button>
              }
              role="alert"
              data-testid="search-error-state"
            />
          )}

          {(status === 'success' || status === 'empty') && <SafetyNotice safety={safety} />}
          {(status === 'success' || status === 'empty') && <OrientationPanel orientation={orientation} query={queryFromUrl} />}

          {status === 'empty' && (
            <EmptyState
              headingLevel={2}   // G14-CHAN (axe heading-order): directly under the page h1
              title={t('search:empty.title', 'Aucun résultat')}
              description={t('search:empty.text', 'Essayez de modifier vos filtres ou de réinitialiser votre recherche.')}
              icon={<Search className="h-6 w-6" />}
              // UX ecosystem (2026-11-12): « Relancer la recherche » re-ran the same query (same empty answer): a dead end. The next steps are a search
              // without the category, the guided paths (by need, orientation) and the directory with the same words
              actions={
                <div className="flex flex-wrap justify-center gap-2" data-testid="search-empty-next">
                  {categoryFromUrl ? (
                    <Button asChild variant="outline"><Link to={`/recherche?${new URLSearchParams({ q: queryFromUrl, ...(territoryFromUrl ? { territoire: territoryFromUrl } : {}) }).toString()}`}>{t('search:empty.all_categories', 'Chercher dans toutes les catégories')}</Link></Button>
                  ) : null}
                  <Button asChild variant="outline"><Link to="/besoins">{t('search:empty.by_need', 'Trouver par besoin')}</Link></Button>
                  {/* A-2: the guided orientation is offered only when its screen is open (closed in the restricted beta: the link led to the closed notice); the person to ask is below in every case */}
                  {orientationOpen ? <Button asChild variant="outline"><Link to="/orientation">{t('search:empty.orientation', 'Être orienté pas à pas')}</Link></Button> : null}
                  {queryFromUrl ? <Button asChild variant="outline"><Link to={`/structures?${new URLSearchParams({ q: queryFromUrl }).toString()}`}>{t('search:empty.directory', 'Chercher un lieu d’accueil dans l’annuaire')}</Link></Button> : null}
                </div>
              }
              data-testid="search-empty-state"
            />
          )}
          {/* VIS: an empty search always shows a person to ask, whether or not a need was recognised (OrientationPanel only appears for a recognised need) */}
          {status === 'empty' && <HumanHelpBlock />}

          {status === 'success' && (
            <>
              <p className="mb-4 text-sm text-slate-700" data-testid="search-success-state">
                {t('search:success.count', { count: total, defaultValue_one: '{{count}} résultat affiché.', defaultValue_other: '{{count}} résultats affichés.' })}
              </p>
              {/* R14: a section that could not be searched is said (it used to look like « no result ») — the server's words, in French */}
              {meta.message && <p role="status" data-testid="search-partial" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" {...(isSource ? {} : { lang: 'fr', dir: 'ltr' })}>{meta.message}</p>}

              {/* Aides */}
              {results.length > 0 && (
                <div className="mb-8">
                  <h2 className="text-lg font-bold text-slate-900 mb-3 flex items-center gap-2">
                    <ToneIcon tone={contentTone('aide')} icon={Search} size="sm" />
                    {t('search:section.aides', 'Aides ({{n}})', { n: results.length })}
                  </h2>
                  <SearchResultsList results={results} cautions={orientation?.cautions} />
                </div>
              )}

              {/* Démarches */}
              {demarches.length > 0 && (
                <div className="mb-8">
                  <h2 className="text-lg font-bold text-slate-900 mb-3 flex items-center gap-2">
                    <ToneIcon tone={contentTone('demarche')} icon={FileText} size="sm" />
                    {t('search:section.demarches', 'Démarches ({{n}})', { n: demarches.length })}
                  </h2>
                  <ul className="grid gap-3 md:grid-cols-2">
                    {demarches.map((/** @type {{ description: string | number, id: string | number, slug: string | number, title: string | number }} */ d) => (
                      <DemarcheResult key={d.id} d={d} />
                    ))}
                  </ul>
                </div>
              )}

              {/* SRCH-DISP-1: dispositifs */}
              {dispositifs.length > 0 && (
                <div className="mb-8">
                  <h2 className="text-lg font-bold text-slate-900 mb-3 flex items-center gap-2">
                    <ToneIcon tone={contentTone('dispositif')} icon={Landmark} size="sm" />
                    {t('search:section.dispositifs', 'Dispositifs ({{n}})', { n: dispositifs.length })}
                  </h2>
                  <ul className="grid gap-3 md:grid-cols-2">
                    {dispositifs.map((/** @type {{ description: string, id: string, slug: string, title: string }} */ d) => (
                      <DispositifResult key={d.id} d={d} />
                    ))}
                  </ul>
                </div>
              )}

              {/* Structures */}
              {structures.length > 0 && (
                <div className="mb-8">
                  <h2 className="text-lg font-bold text-slate-900 mb-3 flex items-center gap-2">
                    <ToneIcon tone={contentTone('structure')} icon={Building2} size="sm" />
                    {t('search:section.structures', 'Structures ({{n}})', { n: structures.length })}
                  </h2>
                  {/* G14-FIND: with a commune, say where the places come from — a place elsewhere is never presented as « in your commune » */}
                  {structuresScope ? (
                    <p className="mb-3 text-sm text-slate-800" data-testid="search-structures-scope" data-scope={structuresScope.scope}>
                      {structuresScope.scope === 'commune'
                        ? t('search:structures_scope.commune', 'Lieux enregistrés pour {{commune}}.', { commune: structuresScope.commune })
                        : structuresScope.scope === 'territory'
                          ? t('search:structures_scope.territory', 'Aucun lieu correspondant n’est enregistré pour {{commune}} : voici ceux d’autres communes de l’Eurométropole de Strasbourg.', { commune: structuresScope.commune })
                          : t('search:structures_scope.all', 'Aucun lieu correspondant n’est enregistré pour {{commune}} ni dans l’Eurométropole : voici ceux d’autres communes.', { commune: structuresScope.commune })}
                    </p>
                  ) : null}
                  <ul className="grid gap-3 md:grid-cols-2">
                    {structures.map((/** @type {{ description: string | number, id: string | number, slug: string | number, title: string | number, ville: string | number }} */ s) => (
                      <StructureResult key={s.id} s={s} />
                    ))}
                  </ul>
                </div>
              )}

              {/* R33: guides */}
              {guides.length > 0 && (
                <div className="mb-8">
                  <h2 className="text-lg font-bold text-slate-900 mb-3 flex items-center gap-2">
                    <ToneIcon tone={contentTone('guide')} icon={BookOpen} size="sm" />
                    {t('search:section.guides', 'Fiches pratiques officielles ({{n}})', { n: guides.length })}
                  </h2>
                  <ul className="grid gap-3 md:grid-cols-2">
                    {guides.map((/** @type {{ description: string, id: string, slug: string, title: string }} */ g) => (
                      <GuideResult key={g.id} g={g} />
                    ))}
                  </ul>
                </div>
              )}

              {/* Actualités */}
              {actualites.length > 0 && (
                <div className="mb-8">
                  <h2 className="text-lg font-bold text-slate-900 mb-3 flex items-center gap-2">
                    <ToneIcon tone={contentTone('actualite')} icon={Newspaper} size="sm" />
                    {t('search:section.actualites', 'Actualités ({{n}})', { n: actualites.length })}
                  </h2>
                  <ul className="grid gap-3 md:grid-cols-2">
                    {actualites.map((/** @type {{ description: string | number, id: string | number, slug: string | number, title: string | number }} */ a) => (
                      <ActualiteResult key={a.id} a={a} />
                    ))}
                  </ul>
                </div>
              )}

              {/* A-7: the glossary terms the search matched — the term and its French definition, with the way to the whole glossary
                  (R47-QA a11y: the link stands alone in its paragraph, so it is a 24 px target — WCAG 2.5.8, like the breadcrumb links) */}
              {glossaire.length > 0 && (
                <div className="mb-8" data-testid="search-glossary">
                  <h2 className="text-lg font-bold text-slate-900 mb-3 flex items-center gap-2">
                    <BookA className="h-5 w-5 text-slate-700" aria-hidden="true" />
                    {t('search:section.glossary', 'Définitions ({{n}})', { n: glossaire.length })}
                  </h2>
                  <dl className="grid gap-3 md:grid-cols-2">
                    {glossaire.map((g) => (
                      <div key={g.id} className="rounded-xl border border-slate-200 bg-white p-4">
                        <dt className="font-semibold text-slate-900" {...(isSource ? {} : { lang: 'fr', dir: 'ltr' })}>{g.title}</dt>
                        <dd className="mt-1 text-sm text-slate-700" {...(isSource ? {} : { lang: 'fr', dir: 'ltr' })}>{g.description}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-3 text-sm">
                    <Link to="/glossaire" className="inline-flex min-h-6 items-center gap-1 py-0.5 font-medium text-slate-900 underline">
                      {t('search:link.glossary', 'Voir tout le glossaire')} <ArrowRight className="rtl-flip h-3 w-3" aria-hidden="true" />
                    </Link>
                  </p>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
