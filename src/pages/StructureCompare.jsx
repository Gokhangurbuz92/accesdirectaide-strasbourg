// @ts-nocheck
import { Link, useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import SEO from '@/components/SEO';
import { client } from '@/api/client';
import { formatDate, useT } from '@/i18n';
import { accessConditions, ACCESS_ROWS, knownCount } from '@/lib/accessConditions';
import { useJourneyLabels } from '@/lib/journeyLabels';
import HumanHelpBlock from '@/components/HumanHelpBlock';

const FR = { lang: 'fr', dir: 'ltr' };
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * R11-E (directive 03 §3.3, M15; D3-§3.3-01) — /structures/comparer?ids=a,b,c: up to four published places side by side, row by row, with the state of each
 * value (vérifié · à revérifier · déclaré · non connu) and each place's last verification date. Public data only; the ids are record ids (no personal
 * data in the address). No ranking, no « best » place, no invented availability: the comparison only shows what the sources say.
 */
export default function StructureCompare() {
  const { t } = useT('journey');
  const L = useJourneyLabels();
  const [params] = useSearchParams();
  const ids = [...new Set(String(params.get('ids') || '').split(',').map((x) => x.trim()).filter((x) => ID.test(x)))].slice(0, 4);
  const results = useQueries({ queries: ids.map((id) => ({ queryKey: ['structure', id], queryFn: () => client.entities.Structure.filter({ id }), retry: false })) });
  const places = results.map((r) => (Array.isArray(r.data) ? r.data[0] : r.data?.items ? r.data.items[0] : r.data)).filter(Boolean);
  const loading = results.some((r) => r.isLoading);
  const failed = !loading && results.some((r) => r.isError);   // AUD-307: the API did not answer — say so, never « choose two places »
  const cond = places.map((s) => accessConditions(s));

  return (
    <div className="mx-auto w-full max-w-6xl px-[var(--ada-gutter)] py-8" data-testid="structure-compare">
      <SEO title={t('journey:compare.title', 'Comparer des lieux')} path="/structures/comparer" noindex />
      <h1 className="text-2xl font-bold text-ada-ink">{t('journey:compare.title', 'Comparer des lieux')}</h1>
      <p className="mt-2 max-w-prose text-sm text-ada-ink-2">{t('journey:compare.intro', 'Ce tableau montre seulement ce que disent les sources de chaque fiche. « Non connu » veut dire que la source ne le dit pas : demandez au lieu. Aucun lieu n’est classé et aucune disponibilité n’est inventée.')}</p>
      {loading ? <p role="status" className="mt-4 text-ada-ink-2">{t('journey:compare.loading', 'Chargement…')}</p> : null}
      {failed ? <p role="alert" className="mt-4 text-ada-danger" data-testid="compare-failed">{t('journey:compare.failed', 'Les fiches n’ont pas pu être chargées. Réessayez dans un instant.')}</p> : null}
      {!loading && !failed && places.length < 2 ? <p className="mt-4 text-ada-ink-2" data-testid="compare-empty">{t('journey:compare.need_two', 'Choisissez au moins deux lieux depuis une fiche de l’annuaire (« Autres lieux du même type »).')} <Link to="/structures" className="font-medium text-ada-link underline">{t('journey:route.structures', 'Annuaire des lieux')}</Link></p> : null}
      {places.length >= 2 ? (
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-[40rem] border-collapse text-sm" data-testid="compare-table">
            <caption id="compare-caption" className="sr-only">{t('journey:compare.caption', 'Conditions d’accès connues, lieu par lieu')}</caption>
            <thead>
              <tr>
                <th scope="col" className="border-b border-ada-line p-2 text-start">{t('journey:compare.row', 'Information')}</th>
                {places.map((s, n) => (
                  <th key={s.id} scope="col" className="border-b border-ada-line p-2 text-start align-top">
                    <Link to={`/structures/${s.slug}`} className="font-semibold text-ada-link underline" {...FR}>{s.nom}</Link>
                    <span className="block text-xs font-normal text-ada-ink-2">{cond[n].verifiedAt ? t('journey:compare.verified', 'Vérifiée le {{date}}', { date: formatDate(cond[n].verifiedAt, { day: '2-digit', month: '2-digit', year: 'numeric' }) }) : t('journey:compare.unverified', 'Non vérifiée')}</span>
                    <span className="block text-xs font-normal text-ada-ink-2">{t('journey:compare.known', '{{n}} information(s) connue(s) sur {{total}}', { n: knownCount(cond[n]), total: ACCESS_ROWS.length })}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ACCESS_ROWS.map((key) => (
                <tr key={key} data-testid={`compare-row-${key}`}>
                  <th scope="row" className="border-b border-ada-line p-2 text-start align-top font-medium text-ada-ink">{L.access.rows[key]}</th>
                  {cond.map((c, n) => {
                    const row = c.rows.find((r) => r.key === key);
                    return (
                      <td key={places[n].id} className="border-b border-ada-line p-2 align-top text-ada-ink-2" data-state={row.state}>
                        <span className="block text-xs font-semibold">{L.access.states[row.state]}</span>
                        {row.state === 'unknown' ? null : row.key === 'booking' ? row.values.map((v) => L.access.booking[v]).join(' · ')
                          : row.key === 'accessibility' ? L.access.stepFree : <span {...FR}>{row.values.slice(0, 4).join(' · ')}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <HumanHelpBlock />
    </div>
  );
}
