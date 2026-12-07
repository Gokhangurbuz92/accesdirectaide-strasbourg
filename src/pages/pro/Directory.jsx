// @ts-nocheck
/**
 * R11-X — directive 03 §7.9 « Annuaire des services » (GET /api/pro/resources?view=directory, api/_services/pro-resources.js): verified, publicly visible
 * services and their ORGANISATIONAL contacts only — never a member of staff, a personal contact or a schedule. Collaboration goes through the existing
 * referral paths (links only: choosing a service here sends nothing). Read only; nothing is kept in the browser.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { formatDate, useT } from '@/i18n';
import { NotYetOpenNotice } from '@/components/pro/NotYetOpen';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure, retryRead } from '@/lib/degradedState';

export default function Directory() {
  const { t } = useT('proresources');
  const id = useId();
  const [draft, setDraft] = useState({ q: '', commune: '' });
  const [filters, setFilters] = useState({ q: '', commune: '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');
  const [failure, setFailure] = useState(null);

  const load = useCallback(async () => {
    setState('loading'); setFailure(null);
    try {
      const out = await retryRead(() => proRdvRequest('/api/pro/resources', { query: { view: 'directory', q: filters.q, commune: filters.commune, page } }));
      setData(out); setState('ready');
    } catch (e) {
      const f = classifyFailure(e);
      setFailure(f); setState(f.kind === 'NOT_OPEN' ? 'closed' : 'error');
    }
  }, [filters, page]);
  useEffect(() => { load(); }, [load]);

  const submit = (e) => { e.preventDefault(); setPage(1); setFilters({ q: draft.q.trim(), commune: draft.commune.trim() }); };
  // R122-C: one click back to the whole directory (before: each field had to be emptied and the search sent again)
  const reset = () => { setDraft({ q: '', commune: '' }); setPage(1); setFilters({ q: '', commune: '' }); };
  const searched = Boolean(filters.q || filters.commune);
  const pathLabel = (pid) => ({
    referral: t('proresources:collab.referral', 'Orienter une personne (avec son accord)'),
    social_referral: t('proresources:collab.social_referral', 'Orientation sociale (codes fermés, sans texte libre)'),
    selection: t('proresources:collab.selection', 'Ajouter à une sélection d’orientation'),
  }[pid] || pid);

  if (state === 'closed') return <NotYetOpenNotice />;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold text-ada-ink">{t('proresources:directory.title', 'Annuaire des services')}</h1>
        <p className="max-w-3xl text-ada-ink-2">{t('proresources:directory.intro', 'Services vérifiés et contacts des organisations uniquement. Aucun nom, contact personnel ni planning de professionnel n’est affiché. Pour collaborer, utilisez les parcours d’orientation existants : consulter cet annuaire n’envoie aucune donnée.')}</p>
      </div>

      <form onSubmit={submit} className="no-print flex flex-wrap items-end gap-3" role="search" aria-label={t('proresources:directory.search_label', 'Rechercher un service')}>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-q`} className="text-sm font-medium text-ada-ink">{t('proresources:directory.q_label', 'Nom ou description')}</label>
          <input id={`${id}-q`} type="search" maxLength={80} className="min-h-11 rounded-md border border-ada-line bg-ada-surface px-3" value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-commune`} className="text-sm font-medium text-ada-ink">{t('proresources:directory.commune_label', 'Commune ou code postal')}</label>
          <input id={`${id}-commune`} type="text" maxLength={60} className="min-h-11 rounded-md border border-ada-line bg-ada-surface px-3" value={draft.commune} onChange={(e) => setDraft({ ...draft, commune: e.target.value })} />
        </div>
        <Button type="submit" className="min-h-11">{t('proresources:common.search', 'Rechercher')}</Button>
        {searched && <Button type="button" variant="outline" className="min-h-11" onClick={reset} data-testid="directory-reset">{t('proresources:directory.reset', 'Effacer la recherche')}</Button>}
      </form>

      {state === 'loading' && <p role="status">{t('proresources:common.loading', 'Chargement…')}</p>}
      {state === 'error' && <DegradedNotice failure={failure} onRetry={load} what={t('proresources:directory.what', 'l’annuaire')} />}

      {state === 'ready' && data && (
        <>
          <section aria-labelledby={`${id}-collab`} className="no-print rounded-xl border border-ada-line bg-ada-sunken p-4">
            <h2 id={`${id}-collab`} className="font-semibold text-ada-ink">{t('proresources:collab.title', 'Collaborer avec un service')}</h2>
            <ul className="mt-2 flex flex-wrap gap-3">
              {data.collaboration.map((c) => <li key={c.id}><Link to={c.to} className="inline-flex min-h-11 items-center text-ada-link underline">{pathLabel(c.id)}</Link></li>)}
            </ul>
          </section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-sm text-ada-ink-2">{t('proresources:common.count', '{{count}} résultat(s)', { count: data.total })}</p>
            {/* R122-C: an accueil hands the person a paper list of the organisations' contacts (public, verified data; the sidebar and the search do not print) */}
            {data.services.length > 0 && <Button type="button" variant="outline" className="min-h-11" onClick={() => window.print()} data-testid="directory-print"><Printer className="me-2 h-4 w-4" aria-hidden="true" />{t('proresources:directory.print', 'Imprimer cette page de résultats')}</Button>}
          </div>
          {data.services.length === 0 ? (
            <div className="rounded-xl border border-dashed border-ada-line p-4" data-testid="directory-empty">
              <p>{t('proresources:directory.empty', 'Aucun service vérifié ne correspond à cette recherche.')}</p>
              {searched && <p className="mt-1 text-sm text-ada-ink-2">{t('proresources:directory.empty_hint', 'Essayez un mot plus court, le code postal seul ou une commune voisine, ou effacez la recherche.')}</p>}
            </div>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {data.services.map((s) => (
                <li key={s.id} className="rounded-xl border border-ada-line bg-ada-surface p-4">
                  {/* AUD-309 (WCAG 3.1.2): the directory's records are the producers' French texts — marked lang="fr" in every interface language */}
                  <h2 className="text-lg font-semibold text-ada-ink" lang="fr">{s.name}</h2>
                  {s.summary && <p className="mt-1 text-sm text-ada-ink-2" lang="fr">{s.summary}</p>}
                  <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
                    {s.address && <><dt className="font-medium text-ada-ink">{t('proresources:directory.address', 'Adresse')}</dt><dd className="text-ada-ink-2" lang="fr">{s.address}</dd></>}
                    {s.phone && <><dt className="font-medium text-ada-ink">{t('proresources:directory.phone', 'Téléphone de la structure')}</dt><dd className="text-ada-ink-2"><a href={`tel:${s.phone.replace(/[^+0-9]/g, '')}`} className="text-ada-link underline">{s.phone}</a></dd></>}
                    {s.email && <><dt className="font-medium text-ada-ink">{t('proresources:directory.email', 'E-mail de la structure')}</dt><dd className="break-all text-ada-ink-2">{s.email}</dd></>}
                    {s.openingHours && <><dt className="font-medium text-ada-ink">{t('proresources:directory.hours', 'Horaires d’ouverture')}</dt><dd className="text-ada-ink-2" lang="fr">{s.openingHours}</dd></>}
                    {s.audiences?.length > 0 && <><dt className="font-medium text-ada-ink">{t('proresources:directory.audiences', 'Publics')}</dt><dd className="text-ada-ink-2" lang="fr">{s.audiences.join(', ')}</dd></>}
                    <dt className="font-medium text-ada-ink">{t('proresources:directory.access', 'Accès de plain-pied')}</dt>
                    <dd className="text-ada-ink-2">{s.stepFreeAccess ? t('proresources:directory.access_yes', 'indiqué') : t('proresources:directory.access_unknown', 'non indiqué')}</dd>
                    <dt className="font-medium text-ada-ink">{t('proresources:meta.verified', 'Vérification')}</dt>
                    <dd className="text-ada-ink-2">{s.verifiedAt ? t('proresources:meta.verified_on', 'vérifiée le {{date}}', { date: formatDate(s.verifiedAt) }) : t('proresources:meta.verified_unknown', 'date de vérification inconnue — non présentée comme vérifiée')}</dd>
                  </dl>
                  <div className="mt-2 flex flex-wrap gap-3">
                    {s.website && (
                      <a href={s.website} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-ada-link underline">
                        {t('proresources:directory.website', 'Site de la structure')}<ExternalLink className="h-4 w-4" aria-hidden="true" /><span className="sr-only">{t('proresources:link.new_tab', '(ouvre un nouvel onglet)')}</span>
                      </a>
                    )}
                    {s.sourceUrl && /^https:\/\//.test(s.sourceUrl) && (
                      <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-ada-link underline">
                        {t('proresources:directory.source', 'Source officielle de la fiche')}<ExternalLink className="h-4 w-4" aria-hidden="true" /><span className="sr-only">{t('proresources:link.new_tab', '(ouvre un nouvel onglet)')}</span>
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {pages > 1 && (
            <nav className="flex items-center gap-3" aria-label={t('proresources:common.pagination', 'Pages')}>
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
