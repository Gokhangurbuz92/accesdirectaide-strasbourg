// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT, formatDate } from '@/i18n';
import { labelOf, useCaseworkLabels } from '@/lib/caseworkLabels';
import { isNotOpenRefusal } from '@/lib/proModules';

/**
 * R11 phase B — « Mes dossiers » (/pro/dossiers): the SAME list as before, now with the server's views, filters, sort and pagination
 * (api/_services/casework-caseload.js). The address carries codes only (view, kind, sort, page) — never a name or a note. Empty, no-access and error are
 * three distinct states; a view the server refuses (Équipe for a non-administrator) says so instead of showing zero.
 * Mobile: cards; from the md breakpoint: a table with caption and header cells.
 */
const VIEWS = ['mine', 'to_assign', 'team', 'waiting', 'follow_up', 'in_progress', 'suspended', 'closed'];
const ctl = 'rounded-md border border-ada-line bg-ada-surface px-2 py-1.5 text-sm text-ada-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ada-action';

export default function Caseload() {
  const { t } = useT('casework');
  const L = useCaseworkLabels();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.includes(params.get('view')) ? params.get('view') : 'mine';
  const kind = params.get('kind') || ''; const sort = params.get('sort') || 'activity'; const page = Math.max(1, Number(params.get('page')) || 1);
  const [ref, setRef] = useState('');
  const [state, setState] = useState({ loading: true, error: '', denied: '', data: null });
  const [saved, setSaved] = useState([]);
  const setQ = (patch) => { const next = new URLSearchParams(params); for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, String(v)); else next.delete(k); } if (!('page' in patch)) next.delete('page'); setParams(next); };
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await proRdvRequest('/api/pro/casework', { query: { view: 'caseload', list: view, kind: kind || undefined, sort, page, q: ref || undefined } });
      setState({ loading: false, error: '', denied: '', data });
    } catch (e) {
      if (isNotOpenRefusal(e)) setState({ loading: false, error: '', denied: t('casework:list.not_open', 'Les dossiers suivis ne sont pas encore ouverts sur ce service.'), data: null });
      else if (e?.status === 403) setState({ loading: false, error: '', denied: e?.payload?.message || t('casework:list.denied', 'Cette vue ne vous est pas ouverte.'), data: null });
      else setState({ loading: false, error: e?.payload?.message || t('casework:list.failed', 'La liste n’a pas pu être chargée. Réessayez.'), denied: '', data: null });
    }
  }, [view, kind, sort, page, ref]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  useEffect(() => { proRdvRequest('/api/pro/casework', { query: { view: 'prefs' } }).then((p) => setSaved(p.savedViews || [])).catch(() => setSaved([])); }, []);
  const saveCurrent = async () => {
    const next = [...saved.filter((s) => !(s.view === view && s.kind === (kind || null) && s.sort === sort)), { id: (globalThis.crypto?.randomUUID?.() || `v-${Date.now()}-saved`).slice(0, 36), view, kind: kind || null, sort }].slice(-20);
    try { const out = await proRdvRequest('/api/pro/casework', { method: 'POST', body: { action: 'save_views', savedViews: next } }); setSaved(out.savedViews || []); } catch { /* the list stays usable */ }
  };
  const removeSaved = async (id) => { try { const out = await proRdvRequest('/api/pro/casework', { method: 'POST', body: { action: 'save_views', savedViews: saved.filter((s) => s.id !== id) } }); setSaved(out.savedViews || []); } catch { /* ignore */ } };
  const d = state.data; const counts = d?.counts || {};
  const tabs = VIEWS.filter((v) => v !== 'team' || d?.admin || counts.team !== null);
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  const dt = (x) => (x ? formatDate(x, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  return (
    <div className="space-y-4" data-testid="pro-cases">
      <div aria-label={t('casework:list.views', 'Vues des dossiers')} className="flex flex-wrap gap-2" role="tablist">
        {tabs.map((v) => (
          <Button key={v} type="button" role="tab" aria-selected={view === v} variant={view === v ? 'default' : 'outline'} size="sm" data-testid={`pro-cases-tab-${v}`} onClick={() => setQ({ view: v })}>
            {L.views[v]}{counts[v] !== undefined && counts[v] !== null ? ` (${counts[v]})` : ''}
          </Button>
        ))}
      </div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); load(); }} role="search">
        <label className="space-y-1 text-sm"><span className="block font-medium text-ada-ink">{t('casework:list.kind', 'Type')}</span>
          <select className={ctl} value={kind} onChange={(e) => setQ({ kind: e.target.value })} data-testid="pro-cases-kind"><option value="">{t('casework:list.all', 'Tous')}</option>{Object.entries(L.kinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="space-y-1 text-sm"><span className="block font-medium text-ada-ink">{t('casework:list.sort', 'Trier par')}</span>
          <select className={ctl} value={sort} onChange={(e) => setQ({ sort: e.target.value })}>
            <option value="activity">{t('casework:list.sort_activity', 'Dernière activité')}</option><option value="opened">{t('casework:list.sort_opened', 'Date d’ouverture')}</option><option value="next_due">{t('casework:list.sort_due', 'Prochaine échéance')}</option>
          </select></label>
        <label className="space-y-1 text-sm"><span className="block font-medium text-ada-ink">{t('casework:list.ref', 'Référence du dossier')}</span>
          <input className={ctl} value={ref} onChange={(e) => setRef(e.target.value.trim().toLowerCase())} maxLength={36} inputMode="text" autoComplete="off" placeholder="ex. 3f2a9c1b" /></label>
        <Button type="submit" variant="outline" size="sm">{t('casework:list.search', 'Rechercher')}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={saveCurrent} data-testid="pro-cases-save-view">{t('casework:list.save_view', 'Enregistrer cette vue')}</Button>
      </form>
      {saved.length ? (
        <ul className="flex flex-wrap gap-2" aria-label={t('casework:list.saved', 'Mes vues enregistrées')}>
          {saved.map((s) => (
            <li key={s.id} className="flex items-center gap-1 rounded-full border border-ada-line px-2 py-0.5 text-xs text-ada-ink-2">
              <button type="button" className="underline underline-offset-2" onClick={() => setQ({ view: s.view, kind: s.kind || '', sort: s.sort })}>{L.views[s.view]}{s.kind ? ` · ${labelOf(L.kinds, s.kind)}` : ''}</button>
              <button type="button" aria-label={t('casework:list.remove_view', 'Retirer cette vue')} onClick={() => removeSaved(s.id)}>×</button>
            </li>
          ))}
        </ul>) : null}
      <div aria-live="polite">
        {state.loading ? <p role="status" className="text-sm text-ada-ink-2">{t('casework:common.loading', 'Chargement…')}</p>
          : state.denied ? <p className="rounded-md border border-ada-line bg-ada-sunken p-3 text-sm text-ada-ink-2" data-testid="pro-cases-denied">{state.denied}</p>
          : state.error ? <p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-sm text-ada-ink">{state.error} <Button size="sm" variant="outline" onClick={load}>{t('casework:common.retry', 'Réessayer')}</Button></p>
          : !d.cases.length ? <p className="text-sm text-ada-ink-2" data-testid="pro-cases-empty">{t('casework:list.empty', 'Aucun dossier dans cette vue.')}</p>
          : (
            <>
              <ul className="space-y-2 md:hidden">
                {d.cases.map((c) => (
                  <li key={c.id} data-testid="pro-case-item" className="rounded-md border border-ada-line bg-ada-surface p-3 text-sm">
                    <p className="font-semibold text-ada-ink">{c.displayName || t('casework:list.case_ref', 'Dossier {{ref}}', { ref: c.ref })}</p>
                    <p className="text-ada-ink-2" data-testid="pro-case-status">{labelOf(L.kinds, c.episode?.kind)} — {labelOf(L.episodeStatus, c.episode?.status) || '—'}</p>
                    <p className="text-ada-ink-2">{t('casework:list.next_due', 'Prochaine échéance : {{date}}', { date: dt(c.nextDueAt) })}</p>
                    <Button asChild size="sm" variant="outline" className="mt-2"><Link to={`/pro/dossiers/${encodeURIComponent(c.id)}`} data-testid="pro-case-open">{t('casework:list.open', 'Ouvrir')}</Link></Button>
                  </li>))}
              </ul>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-start text-sm">
                  <caption className="sr-only">{L.views[view]}</caption>
                  <thead className="text-xs text-ada-ink-3"><tr>
                    <th scope="col" className="p-2 text-start">{t('casework:col.person', 'Personne / référence')}</th><th scope="col" className="p-2 text-start">{t('casework:col.kind', 'Suivi')}</th>
                    <th scope="col" className="p-2 text-start">{t('casework:col.in_charge', 'En charge')}</th><th scope="col" className="p-2 text-start">{t('casework:col.last', 'Dernier contact')}</th>
                    <th scope="col" className="p-2 text-start">{t('casework:col.next', 'Prochain RDV')}</th><th scope="col" className="p-2 text-start">{t('casework:col.due', 'Échéance')}</th>
                    <th scope="col" className="p-2 text-start">{t('casework:col.goals', 'Objectifs atteints')}</th><th scope="col" className="p-2 text-start">{t('casework:col.tasks', 'Tâches ouvertes')}</th>
                    <th scope="col" className="p-2 text-start"><span className="sr-only">{t('casework:col.actions', 'Actions')}</span></th>
                  </tr></thead>
                  <tbody>
                    {d.cases.map((c) => (
                      <tr key={c.id} className="border-t border-ada-line" data-testid="pro-case-row">
                        <th scope="row" className="p-2 text-start font-medium text-ada-ink">{c.displayName || '—'}<span className="block text-xs text-ada-ink-3">{c.ref}</span></th>
                        <td className="p-2">{labelOf(L.kinds, c.episode?.kind)}<span className="block text-xs text-ada-ink-3">{labelOf(L.episodeStatus, c.episode?.status) || labelOf(L.closureReasons, c.episode?.closure)}</span></td>
                        <td className="p-2">{c.assigneeLeft ? t('casework:list.left', 'Membre parti — à reprendre') : c.assigneeEmail || t('casework:list.unassigned', 'Non attribué')}</td>
                        <td className="p-2">{dt(c.lastContactAt)}</td><td className="p-2">{dt(c.nextAppointmentAt)}</td><td className="p-2">{dt(c.nextDueAt)}</td>
                        <td className="p-2">{c.goals?.total ? `${c.goals.met}/${c.goals.total}` : '—'}</td><td className="p-2">{c.openTasks}</td>
                        <td className="p-2"><Button asChild size="sm" variant="outline"><Link to={`/pro/dossiers/${encodeURIComponent(c.id)}`}>{t('casework:list.open', 'Ouvrir')}</Link></Button></td>
                      </tr>))}
                  </tbody>
                </table>
              </div>
              <nav aria-label={t('casework:list.pages', 'Pages')} className="flex items-center gap-3 text-sm">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setQ({ page: page - 1 })}>{t('casework:list.prev', 'Précédent')}</Button>
                <span>{t('casework:list.page_of', 'Page {{page}} sur {{pages}} ({{total}} dossiers)', { page, pages, total: d.total })}</span>
                <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setQ({ page: page + 1 })}>{t('casework:list.next', 'Suivant')}</Button>
              </nav>
            </>)}
      </div>
    </div>
  );
}
