// @ts-nocheck
/**
 * R12 (B17) — the events indicators of the metric dictionary (evt.*, GET /api/admin/events?view=indicators) in the ADA editorial console. Counts only,
 * computed from what the service already records (no visit, no page view, no third-party analytics). The accessibility needs below 5 are shown « < 5 »;
 * a rate is shown only from 5 / 5 (otherwise its two counts); « not measured » (null) is never shown as 0. Loaded on demand.
 */
import { useState } from 'react';
import { apiClient } from '@/api/client';
import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';
import { accessibilityLabel, audienceLabel } from '@/lib/academyEvents';

/** @param {{ needs: readonly string[] }} props */
export default function EventIndicatorsPanel({ needs }) {
  const { t } = useT('events');
  const [state, setState] = useState({ loading: false, data: null, error: '' });
  const load = async () => {
    setState({ loading: true, data: null, error: '' });
    try { setState({ loading: false, data: await apiClient.admin.academyIndicators(), error: '' }); }
    catch (e) { setState({ loading: false, data: null, error: e?.message || t('events:admin.failed', 'Action refusée.') }); }
  };
  const v = state.data?.values;
  const n = (x) => (x === null || x === undefined ? t('events:indicators.not_measured', 'non mesuré') : String(x));
  const masked = (x) => (x === null ? t('events:indicators.masked', '< 5') : x === undefined ? t('events:indicators.not_measured', 'non mesuré') : String(x));
  const rate = (r) => (r.value === null ? t('events:indicators.rate_hidden', '{{num}} / {{den}} (taux affiché à partir de 5)', { num: r.numerator, den: r.denominator }) : `${r.value} %`);
  const rows = v ? [
    [t('events:indicators.events_held', 'Événements tenus'), n(v.eventsHeld)],
    [t('events:indicators.events_upcoming', 'Événements à venir'), n(v.eventsUpcoming)],
    [t('events:indicators.events_cancelled', 'Événements annulés'), n(v.eventsCancelled)],
    [t('events:indicators.places_offered', 'Places proposées'), n(v.placesOffered)],
    [t('events:indicators.registrations', 'Inscriptions en cours'), n(v.registrations)],
    [t('events:indicators.fill_rate', 'Taux de remplissage'), rate(v.fillRate)],
    [t('events:indicators.waitlist_joined', 'Entrées en liste d’attente'), n(v.waitlistJoined)],
    [t('events:indicators.waitlist_waiting', 'En attente'), n(v.waitlistWaiting)],
    [t('events:indicators.waitlist_accepted', 'Places acceptées depuis la liste d’attente'), n(v.waitlistAccepted)],
    [t('events:indicators.waitlist_expired', 'Places proposées non acceptées à temps'), n(v.waitlistExpired)],
    [t('events:indicators.attendance_recorded', 'Événements avec présence renseignée'), n(v.attendanceRecorded)],
    [t('events:indicators.attendance_not_recorded', 'Événements sans présence renseignée'), n(v.attendanceNotRecorded)],
    [t('events:indicators.registered_attended', 'Inscrits venus'), n(v.registeredAttended)],
    [t('events:indicators.no_show', 'Inscrits absents'), n(v.noShow)],
    [t('events:indicators.walk_in', 'Venus sans inscription'), n(v.walkIn)],
    [t('events:indicators.attendance_rate', 'Taux de présence des inscrits'), rate(v.attendanceRate)],
    [t('events:indicators.lessons_published', 'Pages de l’académie publiées'), n(v.lessonsPublished.total)],
  ] : [];
  return (
    <section aria-labelledby="academy-indicators" className="space-y-3 rounded-xl border border-slate-200 bg-white p-4" data-testid="academy-indicators">
      <h2 id="academy-indicators" className="text-lg font-semibold text-slate-900">{t('events:indicators.title', 'Indicateurs')}</h2>
      <p className="max-w-3xl text-sm text-slate-700">{t('events:indicators.intro', 'Des nombres calculés à partir de ce que le service enregistre déjà : aucune visite, aucune page vue, aucun outil de mesure d’audience. Les besoins d’accessibilité sous 5 sont masqués. Ces chiffres ne mesurent pas l’effet des événements.')}</p>
      {!state.data && <Button type="button" variant="outline" disabled={state.loading} onClick={load}>{t('events:indicators.show', 'Afficher les indicateurs')}</Button>}
      {state.loading && <p role="status">{t('events:list.loading', 'Chargement…')}</p>}
      {state.error && <p role="alert" className="text-sm text-red-900">{state.error}</p>}
      {state.data && !state.data.available && <p role="status">{t('events:closed', 'Cette fonction n’est pas encore ouverte. Elle le sera après la validation de son analyse d’impact sur la protection des données.')}</p>}
      {v && (
        <>
          <p className="text-sm text-slate-700">{t('events:indicators.period', 'Événements dont le début tombe entre le {{from}} et le {{to}}.', { from: formatDate(state.data.period.from), to: formatDate(state.data.period.to) })}</p>
          <table className="w-full max-w-2xl text-sm" data-testid="academy-indicators-table">
            <caption className="sr-only">{t('events:indicators.title', 'Indicateurs')}</caption>
            <tbody className="divide-y divide-slate-200">
              {rows.map(([label, value]) => (
                <tr key={label}><th scope="row" className="py-1 pe-4 text-start font-medium text-slate-900">{label}</th><td className="py-1 text-slate-800">{value}</td></tr>
              ))}
            </tbody>
          </table>
          <h3 className="text-sm font-semibold text-slate-900">{t('events:indicators.needs', 'Besoins d’accessibilité indiqués')}</h3>
          <ul className="list-disc ps-5 text-sm text-slate-800" data-testid="academy-indicators-needs">
            {needs.map((code) => <li key={code}>{accessibilityLabel(code, t)} : {masked(v.accessibilityNeeds.byCode[code])}</li>)}
          </ul>
          {v.lessonsPublished.byAudience && (
            <ul className="list-disc ps-5 text-sm text-slate-800">
              {Object.entries(v.lessonsPublished.byAudience).map(([a, count]) => <li key={a}>{audienceLabel(a, t)} : {count}</li>)}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
