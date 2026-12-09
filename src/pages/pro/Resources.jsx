// @ts-nocheck
/**
 * R11-X — directive 03 §7.8 « Centre de ressources » (GET /api/pro/resources?view=resources, api/_services/pro-resources.js): official legislation (DILA
 * LEGI / Légifrance), official guidance (Service-Public fiches) and the approved trames, each with its provenance, version and verification date. An item
 * without a date says « date de vérification inconnue »; a draft trame is shown as not usable; nothing generated is presented as verified. Read only;
 * nothing is kept in the browser.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { formatDate, useLanguage, useT } from '@/i18n';
import { NotYetOpenNotice } from '@/components/pro/NotYetOpen';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure, retryRead } from '@/lib/degradedState';

const KINDS = ['LEGISLATION', 'GUIDANCE', 'TEMPLATE'];

export default function Resources() {
  const { t } = useT('proresources');
  const { code } = useLanguage();
  const id = useId();
  const [kind, setKind] = useState('');
  const [draftQ, setDraftQ] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');
  const [failure, setFailure] = useState(null);

  const load = useCallback(async () => {
    setState('loading'); setFailure(null);
    try {
      const out = await retryRead(() => proRdvRequest('/api/pro/resources', { query: { view: 'resources', kind, q, page, lang: code } }));
      setData(out); setState('ready');
    } catch (e) {
      const f = classifyFailure(e);
      setFailure(f); setState(f.kind === 'NOT_OPEN' ? 'closed' : 'error');
    }
  }, [kind, q, page, code]);
  useEffect(() => { load(); }, [load]);

  const kindLabel = (k) => ({
    LEGISLATION: t('proresources:kind.legislation', 'Textes officiels'),
    GUIDANCE: t('proresources:kind.guidance', 'Fiches officielles'),
    TEMPLATE: t('proresources:kind.template', 'Trames et outils'),
  }[k] || k);
  const submit = (e) => { e.preventDefault(); setPage(1); setQ(draftQ.trim()); };

  if (state === 'closed') return <NotYetOpenNotice />;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-ada-ink">{t('proresources:resources.title', 'Centre de ressources')}</h1>
        <p className="max-w-3xl text-ada-ink-2">{t('proresources:resources.intro', 'Textes officiels, fiches officielles et trames validées, avec leur source, leur version et leur date de vérification. Ces ressources ne remplacent pas une lecture juridique ; aucun contenu généré n’est présenté comme vérifié.')}</p>
      </header>

      <form onSubmit={submit} className="flex flex-wrap items-end gap-3" role="search" aria-label={t('proresources:resources.search_label', 'Rechercher une ressource')}>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-kind`} className="text-sm font-medium text-ada-ink">{t('proresources:resources.kind_label', 'Type de ressource')}</label>
          <select id={`${id}-kind`} className="min-h-11 rounded-md border border-ada-line bg-ada-surface px-3" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>
            <option value="">{t('proresources:resources.kind_all', 'Tous les types')}</option>
            {KINDS.map((k) => <option key={k} value={k}>{kindLabel(k)}{data?.counts?.[k] !== undefined ? ` (${data.counts[k]})` : ''}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-q`} className="text-sm font-medium text-ada-ink">{t('proresources:resources.q_label', 'Mots-clés (titre, article, code)')}</label>
          <input id={`${id}-q`} type="search" maxLength={80} className="min-h-11 rounded-md border border-ada-line bg-ada-surface px-3" value={draftQ} onChange={(e) => setDraftQ(e.target.value)} />
        </div>
        <Button type="submit" className="min-h-11">{t('proresources:common.search', 'Rechercher')}</Button>
      </form>

      {state === 'loading' && <p role="status">{t('proresources:common.loading', 'Chargement…')}</p>}
      {state === 'error' && <DegradedNotice failure={failure} onRetry={load} what={t('proresources:resources.what', 'la liste des ressources')} />}

      {state === 'ready' && data && (
        <>
          <p role="status" className="text-sm text-ada-ink-2">{t('proresources:common.count', '{{count}} résultat(s)', { count: data.total })}</p>
          {data.items.length === 0 ? <p>{t('proresources:resources.empty', 'Aucune ressource ne correspond à cette recherche.')}</p> : (
            <ul className="space-y-3">
              {data.items.map((it) => (
                <li key={it.id} className="rounded-xl border border-ada-line bg-ada-surface p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ada-ink-3">{kindLabel(it.kind)}</p>
                  <h2 className="mt-1 text-lg font-semibold text-ada-ink">{it.title}</h2>
                  {it.subtitle && <p className="text-sm text-ada-ink-2">{it.subtitle}</p>}
                  {it.kind === 'TEMPLATE' && !it.usable && (
                    <p className="mt-2 font-semibold text-ada-danger">{t('proresources:resources.draft', 'Projet non validé : ne pas utiliser comme référence.')}</p>
                  )}
                  {it.recheck && <p className="mt-2 font-semibold text-ada-danger">{t('proresources:resources.recheck', 'Fiche absente ou déplacée lors de la dernière lecture : à revérifier.')}</p>}
                  {it.kind === 'LEGISLATION' && !it.resolved && <p className="mt-2 text-ada-ink-2">{t('proresources:resources.unresolved', 'Référence non rattachée à un article officiel.')}</p>}
                  <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
                    <dt className="font-medium text-ada-ink">{t('proresources:meta.source', 'Source')}</dt>
                    <dd className="text-ada-ink-2">{it.provenance?.publisher}{it.provenance?.licence ? ` — ${it.provenance.licence}` : ''}</dd>
                    <dt className="font-medium text-ada-ink">{t('proresources:meta.version', 'Version')}</dt>
                    <dd className="text-ada-ink-2">{it.version ? (it.kind === 'TEMPLATE' ? it.version : t('proresources:meta.version_date', 'en vigueur ou modifiée le {{date}}', { date: formatDate(it.version) })) : t('proresources:meta.unknown', 'inconnue')}</dd>
                    <dt className="font-medium text-ada-ink">{t('proresources:meta.verified', 'Vérification')}</dt>
                    <dd className="text-ada-ink-2">{it.verified && it.verifiedAt ? t('proresources:meta.verified_on', 'vérifiée le {{date}}', { date: formatDate(it.verifiedAt) }) : t('proresources:meta.verified_unknown', 'date de vérification inconnue — non présentée comme vérifiée')}</dd>
                  </dl>
                  {it.provenance?.note && <p className="mt-2 text-sm text-ada-ink-2" lang="fr">{it.provenance.note}</p>}
                  <div className="mt-3 flex flex-wrap gap-3">
                    {it.url && (
                      <a href={it.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-ada-link underline">
                        {t('proresources:link.official', 'Lire la source officielle')}
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        <span className="sr-only">{t('proresources:link.new_tab', '(ouvre un nouvel onglet)')}</span>
                      </a>
                    )}
                    {it.link && <Link to={it.link} className="inline-flex min-h-11 items-center text-ada-link underline">{t('proresources:link.trames', 'Voir dans les trames de la structure')}</Link>}
                  </div>
                  {it.kind === 'LEGISLATION' && it.articles?.length > 1 && (
                    <details className="mt-2">
                      <summary className="min-h-11 cursor-pointer py-2 text-sm text-ada-ink">{t('proresources:resources.articles', 'Articles ({{count}})', { count: it.articles.length })}</summary>
                      <ul className="mt-1 flex flex-wrap gap-2 text-sm">
                        {it.articles.map((a) => (
                          <li key={a.url}><a href={a.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-ada-link underline">{a.num}<span className="sr-only">{t('proresources:link.new_tab', '(ouvre un nouvel onglet)')}</span></a></li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
          {pages > 1 && (
            <nav className="flex flex-wrap items-center gap-3" aria-label={t('proresources:common.pagination', 'Pages')}>
              <Button type="button" variant="outline" className="min-h-11" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('proresources:common.previous', 'Précédent')}</Button>
              <span>{t('proresources:common.page', 'Page {{page}} sur {{pages}}', { page, pages })}</span>
              <Button type="button" variant="outline" className="min-h-11" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('proresources:common.next', 'Suivant')}</Button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
