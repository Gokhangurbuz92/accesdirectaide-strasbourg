// @ts-nocheck
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT } from '@/i18n';
import { isNotOpenRefusal } from '@/lib/proModules';

/**
 * R11 phase B — « Mon bureau du jour » (directive 01 §6, directive 03 §6). Every counter is the count of a real list and opens it; a counter the server
 * could not evaluate (closed source) shows « non évaluable », never zero. No score, no ranking of people or staff.
 */
/**
 * @param {{ extra?: Array<{ key: string, label: string, to: string, value: number | null, loading?: boolean }>, inactiveText?: string }} props
 *   extra: AUD-312 — the dashboard's referral counters, shown as tiles of the same desk (one set of counters on the dashboard);
 *   inactiveText: what a 403 (structure not, or no longer, activated by ADA) is said as, instead of « n’a pas pu être chargé »
 */
export default function ProDesk({ extra = [], inactiveText = '' }) {
  const { t } = useT('casework');
  const [state, setState] = useState({ loading: true, notOpen: false, error: false, inactive: false, counters: null, admin: false });
  useEffect(() => {
    let alive = true;
    proRdvRequest('/api/pro/casework', { query: { view: 'desk' } })
      .then((d) => alive && setState({ loading: false, notOpen: false, error: false, counters: d.counters, admin: d.admin }))
      .catch((e) => alive && setState({ loading: false, notOpen: isNotOpenRefusal(e), error: !isNotOpenRefusal(e), inactive: e?.status === 403, counters: null, admin: false }));
    return () => { alive = false; };
  }, []);
  if (state.notOpen) return null;   // the work queue above already says that the case work is not open yet
  const c = state.counters || {};
  const items = [
    ['todayAppointments', t('casework:desk.today', 'Rendez-vous aujourd’hui'), '/pro/rdv/agenda'],
    ['newRequests', t('casework:desk.requests', 'Demandes de rendez-vous à traiter'), '/pro/rdv/agenda'],
    ['activeCases', t('casework:desk.active', 'Mes dossiers actifs'), '/pro/dossiers?view=mine'],
    ['toAssign', t('casework:desk.to_assign', 'Dossiers à attribuer'), '/pro/dossiers?view=to_assign'],
    ['awaitingPerson', t('casework:desk.awaiting', 'Propositions en attente de réponse'), '/pro/dossiers?view=waiting'],
    ['tasksOpen', t('casework:desk.tasks', 'Mes tâches ouvertes'), '/pro/taches?list=mine'],
    ['tasksOverdue', t('casework:desk.overdue', 'Tâches en retard'), '/pro/taches?list=overdue'],
    ['deadlines', t('casework:desk.deadlines', 'Échéances des 7 prochains jours'), '/pro/taches?list=due_soon'],
    ['stalled', t('casework:desk.stalled', 'Situations sans avancée'), '/pro/taches?list=mine#stalled-title'],
    ...(state.admin ? [['managerTasks', t('casework:desk.manager', 'Reprises et demandes à décider'), '/pro/taches?list=manager']] : []),
  ];
  return (
    <section aria-labelledby="pro-desk-title" data-testid="pro-desk" className="space-y-2">
      <h2 id="pro-desk-title" className="text-lg font-bold text-ada-ink">{t('casework:desk.title', 'Mon bureau du jour')}</h2>
      {state.inactive && inactiveText ? <p className="rounded-xl border border-ada-line bg-ada-sunken px-4 py-3 text-sm text-ada-ink-2" data-testid="pro-desk-inactive">{inactiveText}</p>
        : state.error ? <p role="alert" className="text-sm text-ada-danger">{t('casework:desk.failed', 'Le bureau du jour n’a pas pu être chargé.')}</p> : (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {items.map(([k, label, to]) => (
            <li key={k}><Link to={to} data-testid={`pro-desk-${k}`} className="block min-h-11 rounded-lg border border-ada-line bg-ada-surface p-3 hover:bg-ada-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-ada-action">
              <span className="block text-xs text-ada-ink-2">{label}</span>
              <span className="text-2xl font-bold text-ada-ink">{state.loading ? '…' : c[k] === null || c[k] === undefined ? <span className="text-sm font-normal">{t('casework:desk.not_evaluable', 'non évaluable')}</span> : c[k]}</span>
            </Link></li>))}
          {extra.map((x) => <li key={x.key}><Link to={x.to} data-testid={`pro-queue-${x.key}`} className="block min-h-11 rounded-lg border border-ada-line bg-ada-surface p-3 hover:bg-ada-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-ada-action">
            <span className="block text-xs text-ada-ink-2">{x.label}</span><span className="text-2xl font-bold text-ada-ink" data-testid={`pro-queue-${x.key}-value`}>{x.loading ? '…' : x.value ?? '—'}</span></Link></li>)}
        </ul>)}
    </section>
  );
}
