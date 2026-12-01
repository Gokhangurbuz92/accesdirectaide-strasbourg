// R11 phase D (addendum 02 §3 / §5 / §6, D3 M04) — the coordination view of the v2 allocation: only the exceptions (waiting list in arrival order,
// requests without an assigned professional, services nobody can take), an offer form that RESERVES a slot for the first person waiting, and — for
// managers — load relative to declared capacity (no ranking) and the request indicators (events, not people). No identity of the people waiting.
import { useCallback, useEffect, useId, useState } from 'react';
import PropTypes from 'prop-types';
import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';
import { proRdvClient } from '@/api/pro-rdv-client';
import { allocationCodeLabel, reasonLabel } from '@/lib/rdvRequestText';
import { usePilotageLabels } from '@/lib/pilotageLabels';
import { classifyFailure } from '@/lib/degradedState';
import DegradedNotice from '@/components/DegradedNotice';

/** R11-H (AUD-224): the indicators shown here, by dictionary metric (data/reference/metrics.v1.json) — one definition, the pilotage labels */
const SHOWN = Object.freeze(['requestsReceived', 'autoAllocated', 'chosenByPerson', 'manuallyHandled', 'accepted', 'internallyReassigned', 'clarificationsRequested', 'slotsProposed',
  'transfersProposed', 'expired', 'waitlistJoined', 'waitlistOffers', 'waitlistAccepted']);

const when = (/** @type {unknown} */ v) => (v ? formatDate(new Date(String(v)), { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }) : '-');

/** @param {{ manager: boolean }} props */
export default function AllocationQueuePanel({ manager }) {
  const { t } = useT('pro');
  const id = useId();
  const L = usePilotageLabels();
  const [queue, setQueue] = useState(/** @type {any} */ (null));
  const [fair, setFair] = useState(/** @type {any} */ (null));
  const [stats, setStats] = useState(/** @type {any} */ (null));
  // R11-H (AUD-227): one state per call — a failing indicator never reads as a queue failure, and « Chargement… » never stays beside an error
  const [failed, setFailed] = useState(/** @type {Record<string, any>} */ ({}));
  const [offerAt, setOfferAt] = useState(/** @type {Record<string, string>} */ ({}));
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const load = useCallback(async () => {
    setProblem('');
    /** @type {Array<[string, Promise<any>]>} */
    const calls = [['queue', proRdvClient.allocation.view('queue')]];
    if (manager) calls.push(['fairness', proRdvClient.allocation.view('fairness')], ['indicators', proRdvClient.allocation.view('indicators', { period: 'month_to_date' })]);
    const settled = await Promise.allSettled(calls.map(([, p]) => p));
    /** @type {Record<string, any>} */
    const errs = {};
    settled.forEach((r, i) => {
      const name = calls[i][0];
      const set = name === 'queue' ? setQueue : name === 'fairness' ? setFair : setStats;
      if (r.status === 'fulfilled') set(r.value);
      else { set(null); errs[name] = classifyFailure(r.reason); }
    });
    setFailed(errs);
  }, [manager]);
  useEffect(() => { load(); }, [load]);

  const offer = async (/** @type {string} */ entryId) => {
    setNote(''); setProblem('');
    try {
      await proRdvClient.allocation.offer({ entryId, startAt: offerAt[entryId] ? new Date(offerAt[entryId]).toISOString() : '' });
      setNote(t('pro:allocation.offer_done', 'Créneau réservé et proposé à la personne. Sans réponse, il sera libéré à l’échéance.'));
      await load();
    } catch (/** @type {any} */ e) { setProblem(e?.payload?.message || t('pro:allocation.offer_failed', 'Ce créneau ne peut pas être proposé.')); }
  };

  return (
    <section aria-labelledby={`${id}-h`} className="space-y-3 rounded-lg border border-ada-line bg-white p-4 text-sm text-ada-ink" data-testid="pro-allocation-queue">
      <h2 id={`${id}-h`} className="text-base font-semibold">{t('pro:allocation.queue_title', 'Demandes à traiter par la coordination')}</h2>
      <p className="text-xs text-ada-ink-2">{t('pro:allocation.queue_intro', 'Seules les exceptions arrivent ici : la plupart des demandes sont attribuées automatiquement.')}</p>
      {problem ? <p role="alert" className="rounded-md border border-ada-danger/40 bg-ada-danger-soft px-2 py-1 text-ada-danger">{problem}</p> : null}
      <p role="status" className={note ? 'rounded-md border border-ada-line bg-ada-sunken px-2 py-1' : 'sr-only'}>{note}</p>
      {failed.queue ? <DegradedNotice failure={failed.queue} onRetry={load} what={t('pro:allocation.queue_what', 'la file des demandes à traiter')} testId="allocation-queue-degraded" />
        : !queue ? <p aria-live="polite">{t('pro:allocation.loading', 'Chargement…')}</p> : (
        <>
          <h3 className="font-semibold">{t('pro:allocation.uncovered', 'Services que personne ne peut recevoir')}</h3>
          {queue.uncoveredServices?.length ? (
            <ul className="list-disc ps-5">{queue.uncoveredServices.map((/** @type {any} */ s) => (
              <li key={s.serviceId}><span lang="fr" dir="auto">{s.service}</span> — {Object.entries(s.reasons || {}).map(([c, n]) => `${allocationCodeLabel(t, c)} (${n})`).join(', ')}</li>
            ))}</ul>
          ) : <p>{t('pro:allocation.none', 'Aucun.')}</p>}
          <h3 className="font-semibold">{t('pro:allocation.unassigned', 'Demandes sans professionnel attribué')}</h3>
          {queue.unassigned?.length ? (
            <ul className="list-disc ps-5">{queue.unassigned.map((/** @type {any} */ a) => <li key={a.id}>{when(a.startAt)} — <span lang="fr" dir="auto">{a.service}</span></li>)}</ul>
          ) : <p>{t('pro:allocation.none', 'Aucun.')}</p>}
          <h3 className="font-semibold">{t('pro:allocation.waitlist', 'Liste d’attente (ordre d’arrivée)')}</h3>
          {queue.waitlist?.length ? (
            <ul className="space-y-2">{queue.waitlist.map((/** @type {any} */ e) => (
              <li key={e.id} className="rounded-md border border-ada-line p-2">
                <p>{t('pro:allocation.waitlist_entry', 'N° {{position}} — {{service}} — inscrit le {{since}}', { position: e.position, service: e.service, since: when(e.since) })}{e.createdVia === 'ASSISTED_BY_PROFESSIONAL' ? ` · ${t('pro:allocation.assisted', 'inscription accompagnée')}` : ''}</p>
                {e.status === 'OFFERED' ? <p className="text-xs">{t('pro:allocation.offered_until', 'Créneau proposé, réponse attendue avant le {{at}}', { at: when(e.offerExpiresAt) })}</p> : (
                  <div className="mt-1 flex flex-wrap items-end gap-2">
                    <label className="text-xs" htmlFor={`${id}-${e.id}`}>{t('pro:allocation.offer_slot', 'Créneau à proposer')}</label>
                    <input id={`${id}-${e.id}`} type="datetime-local" className="rounded-md border border-ada-line-strong px-2 py-1" value={offerAt[e.id] || ''} onChange={(ev) => setOfferAt((cur) => ({ ...cur, [e.id]: ev.target.value }))} />
                    <Button size="sm" onClick={() => offer(e.id)} disabled={!offerAt[e.id]}>{t('pro:allocation.offer', 'Réserver et proposer')}</Button>
                  </div>
                )}
              </li>
            ))}</ul>
          ) : <p>{t('pro:allocation.none', 'Aucun.')}</p>}
        </>
      )}
      {manager && failed.fairness ? <DegradedNotice failure={failed.fairness} onRetry={load} what={t('pro:allocation.fairness_what', 'la charge de la semaine')} testId="allocation-fairness-degraded" /> : null}
      {manager && fair?.members ? (
        <>
          <h3 className="font-semibold">{t('pro:allocation.fairness', 'Charge de la semaine au regard de la capacité déclarée')}</h3>
          <p className="text-xs text-ada-ink-2">{t('pro:allocation.fairness_hint', 'Ni classement ni mesure de productivité : un repère pour équilibrer l’attribution.')}</p>
          <table className="w-full text-xs">
            <caption className="sr-only">{t('pro:allocation.fairness', 'Charge de la semaine au regard de la capacité déclarée')}</caption>
            <thead><tr><th scope="col" className="text-start">{t('pro:allocation.member', 'Membre')}</th><th scope="col" className="text-start">{t('pro:allocation.booked', 'Minutes attribuées')}</th><th scope="col" className="text-start">{t('pro:allocation.capacity', 'Capacité (minutes)')}</th><th scope="col" className="text-start">{t('pro:allocation.ratio', 'Charge')}</th></tr></thead>
            <tbody>{fair.members.map((/** @type {any} */ m, /** @type {number} */ i) => <tr key={i}><td dir="auto">{m.label}</td><td>{m.bookedMinutes}</td><td>{m.capacityMinutes}</td><td>{Math.round(m.loadRatio * 100)} %</td></tr>)}</tbody>
          </table>
        </>
      ) : null}
      {manager && failed.indicators ? <DegradedNotice failure={failed.indicators} onRetry={load} what={t('pro:allocation.indicators_what', 'les indicateurs des demandes')} testId="allocation-indicators-degraded" /> : null}
      {manager && stats?.available ? (
        <>
          <h3 className="font-semibold">{t('pro:allocation.indicators_period', 'Demandes du mois en cours, depuis le {{from}} (heure de Paris ; événements, pas des personnes)', { from: formatDate(new Date(String(stats.period?.from)), { dateStyle: 'long', timeZone: 'Europe/Paris' }) })}</h3>
          <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2" data-testid="allocation-indicators">
            {SHOWN.filter((k) => stats.metrics?.[k] && stats.counts?.[k] !== null && stats.counts?.[k] !== undefined).map((k) => {
              const mid = String(stats.metrics[k]); const [label, hint] = /** @type {Record<string, string[]>} */ (L.metrics)[mid] || [mid, ''];
              return <li key={k} data-metric={mid}><span title={hint}>{label}</span>{' : '}{stats.counts[k]}</li>;
            })}
            <li className="sm:col-span-2" data-metric="req.refused_by_reason">{(L.metrics['req.refused_by_reason'] || ['req.refused_by_reason'])[0]}{' : '}{Object.entries(stats.counts.refusedByReason || {}).map(([c, n]) => `${reasonLabel(t, c)} (${n})`).join(', ') || '0'}</li>
          </ul>
          <p className="text-xs text-ada-ink-2">{t('pro:allocation.ind_isnot', 'Un rendez-vous, une orientation, un refus ou une absence de réponse ne disent pas qu’un besoin est résolu.')}</p>
        </>
      ) : null}
    </section>
  );
}
AllocationQueuePanel.propTypes = { manager: PropTypes.bool.isRequired };
