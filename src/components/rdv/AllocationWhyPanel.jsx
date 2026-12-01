// R11 phase D (addendum 02 §3, D2-§3-06) — « why this professional »: the internal allocation record of one appointment. Coordinators see every member
// considered with the reason codes (no score, no ranking); the assigned professional sees only their own line. Never shown to the person.
import { useEffect, useId, useState } from 'react';
import PropTypes from 'prop-types';
import { formatDate, useT } from '@/i18n';
import { proRdvClient } from '@/api/pro-rdv-client';
import { actionLabel, allocationCodeLabel, allocationModeLabel, reasonLabel } from '@/lib/rdvRequestText';

/** @param {{ appointmentId: string }} props */
export default function AllocationWhyPanel({ appointmentId }) {
  const { t } = useT('pro');
  const id = useId();
  const [data, setData] = useState(/** @type {any} */ (null));
  const [problem, setProblem] = useState('');
  // R11-H (AUD-222): the request's actions (view=history) shown under « why »; unavailable → the section is simply absent (never an error here)
  const [history, setHistory] = useState(/** @type {any[] | null} */ (null));
  useEffect(() => {
    let live = true;
    proRdvClient.allocation.view('why', { appointmentId })
      .then((out) => { if (live) setData(out); })
      .catch(() => { if (live) setProblem(t('pro:allocation.why_unavailable', 'Aucune explication enregistrée pour ce rendez-vous.')); });
    proRdvClient.allocation.view('history', { appointmentId })
      .then((out) => { if (live) setHistory(Array.isArray(out?.actions) ? out.actions : []); })
      .catch(() => { if (live) setHistory(null); });
    return () => { live = false; };
  }, [appointmentId]);   // eslint-disable-line react-hooks/exhaustive-deps -- t only changes the language
  const codes = (/** @type {string[]} */ list) => list.map((/** @type {any} */ c) => allocationCodeLabel(t, c)).join(' · ');
  return (
    <section aria-labelledby={`${id}-h`} className="w-full space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900" data-testid="pro-allocation-why">
      <h3 id={`${id}-h`} className="font-semibold">{t('pro:allocation.why_title', 'Pourquoi cette personne ?')}</h3>
      {problem ? <p>{problem}</p> : !data ? <p aria-live="polite">{t('pro:allocation.loading', 'Chargement…')}</p> : !data.records?.length ? <p>{t('pro:allocation.why_none', 'Aucune attribution automatique pour ce rendez-vous.')}</p> : (
        <ol className="space-y-2">
          {data.records.map((/** @type {any} */ r) => (
            <li key={r.id} className="rounded-md border border-slate-200 p-2">
              <p><span className="font-medium">{allocationModeLabel(t, r.mode)}</span>{r.chosen ? ` — ${r.chosen === 'YOU' ? t('pro:allocation.you', 'vous') : r.chosen}` : ''}</p>
              <p className="text-xs text-slate-700">{t('pro:allocation.reasons', 'Raison :')} {codes(r.reasonCodes || [])}</p>
              <p className="text-xs text-slate-700">{t('pro:allocation.counts', '{{eligible}} personne(s) éligible(s) sur {{total}} considérée(s) — règle {{rule}}', { eligible: r.eligibleCount, total: r.candidateCount, rule: r.ruleVersion })}</p>
              {data.scope === 'FULL' && r.candidates?.length ? (
                <table className="mt-1 w-full text-xs">
                  <caption className="sr-only">{t('pro:allocation.table_caption', 'Membres considérés et raisons (sans classement)')}</caption>
                  <thead><tr><th scope="col" className="text-start">{t('pro:allocation.member', 'Membre')}</th><th scope="col" className="text-start">{t('pro:allocation.codes', 'Raisons')}</th></tr></thead>
                  <tbody>{r.candidates.map((/** @type {any} */ c, /** @type {number} */ i) => <tr key={i}><td dir="auto">{c.you ? t('pro:allocation.you', 'vous') : c.member}</td><td>{codes(c.codes || [])}</td></tr>)}</tbody>
                </table>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {history?.length ? (
        <>
          <h4 className="font-semibold">{t('pro:allocation.history_title', 'Actions sur la demande')}</h4>
          <ol className="list-decimal space-y-1 ps-5 text-xs" data-testid="pro-allocation-history">
            {history.map((/** @type {any} */ a) => (
              <li key={a.id}>{formatDate(new Date(String(a.at)), { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' })} — {a.kind === 'REFUSE' ? t('pro:allocation.history_refused', 'Refus') : actionLabel(t, a.kind)}
                {a.kind === 'REFUSE' && a.reasonCode ? ` (${reasonLabel(t, a.reasonCode)})` : ''}{a.byYou ? ` · ${t('pro:allocation.by_you', 'par vous')}` : ''}</li>
            ))}
          </ol>
        </>
      ) : null}
    </section>
  );
}
AllocationWhyPanel.propTypes = { appointmentId: PropTypes.string.isRequired };
