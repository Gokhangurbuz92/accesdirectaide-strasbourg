// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT, formatDate } from '@/i18n';
import { labelOf, useCaseworkLabels } from '@/lib/caseworkLabels';
import { isNotOpenRefusal } from '@/lib/proModules';

/**
 * R11 phase B — « Tâches & suivi » (/pro/taches; directive 01 §6, directive 03 §7.2, M10). The task lists of the server (api/_services/casework-tasks.js),
 * and the stalled situations: what, why, who is next, for how long — with a request for review to the administrators. Nothing is closed by waiting.
 * The address carries a view code only. A view the server refuses is said as such (no zero for a refusal).
 */
const VIEWS = ['mine', 'overdue', 'due_soon', 'waiting', 'team', 'citizen', 'partner', 'manager', 'done'];

export default function ProTasks() {
  const { t } = useT('casework');
  const L = useCaseworkLabels();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.includes(params.get('list')) ? params.get('list') : 'mine';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [state, setState] = useState({ loading: true, error: '', denied: '', data: null });
  const [stalled, setStalled] = useState(null);
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try { setState({ loading: false, error: '', denied: '', data: await proRdvRequest('/api/pro/casework', { query: { view: 'tasks', list: view, page } }) }); }
    catch (e) {
      if (isNotOpenRefusal(e)) setState({ loading: false, error: '', denied: t('casework:list.not_open', 'Les dossiers suivis ne sont pas encore ouverts sur ce service.'), data: null });
      else if (e?.status === 403) setState({ loading: false, error: '', denied: e?.payload?.message || t('casework:list.denied', 'Cette vue ne vous est pas ouverte.'), data: null });
      else setState({ loading: false, error: t('casework:tasks.failed', 'Les tâches n’ont pas pu être chargées.'), denied: '', data: null });
    }
    proRdvRequest('/api/pro/casework', { query: { view: 'stalled' } }).then((x) => setStalled(x.items || [])).catch(() => setStalled(null));
  }, [view, page]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  const act = async (body, ok) => {
    setBusy(true); setMsg('');
    try { await proRdvRequest('/api/pro/casework', { method: 'POST', body }); setMsg(ok); await load(); }
    catch (e) { setMsg(e?.payload?.message || t('casework:common.failed', 'Action impossible.')); }
    finally { setBusy(false); }
  };
  const d = state.data;
  const snooze = new Date(Date.now() + 3 * 864e5).toISOString();
  return (
    <div className="space-y-4" data-testid="pro-tasks">
      <SEO title={t('casework:tasks.title', 'Tâches & suivi')} noindex />
      <h1 className="text-xl font-bold text-ada-ink">{t('casework:tasks.title', 'Tâches & suivi')}</h1>
      <div role="tablist" aria-label={t('casework:tasks.views', 'Vues des tâches')} className="flex flex-wrap gap-2">
        {VIEWS.map((v) => <Button key={v} type="button" role="tab" size="sm" aria-selected={view === v} variant={view === v ? 'default' : 'outline'} data-testid={`pro-tasks-tab-${v}`} onClick={() => setParams({ list: v })}>{L.taskViews[v]}</Button>)}
      </div>
      <div aria-live="polite">{msg ? <p role="status" className="text-sm text-ada-ink">{msg}</p> : null}</div>
      {state.loading ? <p role="status" className="text-sm text-ada-ink-2">{t('casework:common.loading', 'Chargement…')}</p>
        : state.denied ? <p className="rounded-md border border-ada-line bg-ada-sunken p-3 text-sm text-ada-ink-2" data-testid="pro-tasks-denied">{state.denied}</p>
        : state.error ? <p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-sm text-ada-ink">{state.error}</p>
        : !d.tasks.length ? <p className="text-sm text-ada-ink-2" data-testid="pro-tasks-empty">{t('casework:tasks.empty', 'Aucune tâche dans cette vue.')}</p>
        : (
          <ul className="space-y-2">
            {d.tasks.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-ada-line bg-ada-surface p-3 text-sm" data-testid="pro-task-item">
                <span><strong className="text-ada-ink">{labelOf(L.taskTypes, x.taskTypeCode)}</strong> · {labelOf(L.taskStatuses, x.status)} · {labelOf(L.assignees, x.assigneeKind)}{x.dueAt ? ` · ${t('casework:tasks.due_on', 'échéance {{date}}', { date: formatDate(x.dueAt) })}` : ''}{x.priority === 'HIGH' ? ` · ${L.priorities.HIGH}` : ''}</span>
                <span className="flex flex-wrap gap-2">
                  {x.caseId ? <Button asChild size="sm" variant="outline"><Link to={`/pro/dossiers/${encodeURIComponent(x.caseId)}`}>{t('casework:tasks.open_case', 'Dossier')}</Link></Button> : null}
                  {!['DONE', 'CANCELLED'].includes(x.status) ? <>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: 'task_update', taskId: x.id, status: 'DONE', expectedUpdatedAt: x.updatedAt }, t('casework:tasks.done', 'Tâche terminée.'))}>{t('casework:tasks.mark_done', 'Marquer comme faite')}</Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => act({ action: 'task_update', taskId: x.id, snoozedUntil: snooze, expectedUpdatedAt: x.updatedAt }, t('casework:tasks.snoozed', 'Tâche reportée de 3 jours.'))}>{t('casework:tasks.snooze', 'Reporter de 3 jours')}</Button>
                  </> : null}
                </span>
              </li>))}
          </ul>)}
      <section aria-labelledby="stalled-title" className="space-y-2" data-testid="pro-stalled">
        <h2 id="stalled-title" className="text-lg font-semibold text-ada-ink">{t('casework:stalled.title', 'Situations sans avancée')}</h2>
        <p className="text-sm text-ada-ink-2">{t('casework:stalled.intro', 'Le silence n’est jamais une solution ni un refus : rien n’est clos automatiquement. Chaque ligne dit ce qui bloque, depuis quand et qui doit agir.')}</p>
        {stalled === null ? <p className="text-sm text-ada-ink-2">{t('casework:stalled.unavailable', 'Non évaluable pour le moment.')}</p>
          : !stalled.length ? <p className="text-sm text-ada-ink-2">{t('casework:stalled.none', 'Aucune situation bloquée.')}</p>
          : <ul className="space-y-2">{stalled.map((x, i) => (
            <li key={`${x.caseId || x.taskId || x.referralId}-${i}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-ada-line p-2 text-sm">
              <span>{t('casework:stalled.line', '{{what}} : {{why}} — à {{next}} d’agir — depuis {{days}} jours', { what: labelOf(L.stalledWhat, x.what), why: labelOf(L.stalledWhy, x.why), next: labelOf(L.stalledNext, x.next), days: x.days })}</span>
              {x.responsible ? <span className="w-full text-ada-ink-2" data-testid="pro-stalled-responsible">{x.responsible.kind === 'MEMBER'
                ? t('casework:stalled.responsible_member', 'Responsable : {{name}} — relais : les responsables de la structure', { name: x.responsible.label })
                : x.responsible.kind === 'MANAGERS' ? t('casework:stalled.responsible_managers', 'Responsable : les responsables de la structure (la personne qui suivait n’est plus active ou n’est pas désignée)')
                : x.responsible.kind === 'OTHER_ORGANISATION' ? t('casework:stalled.responsible_other', 'La prochaine étape revient à l’autre structure ; vous pouvez la relancer.')
                : t('casework:stalled.responsible_none', 'Aucun responsable actif : désignez un ou une responsable dans « Mon équipe ».')}</span> : null}
              {x.referralId ? <Button asChild size="sm" variant="outline"><Link to={x.family === 'social' ? '/pro/orientations-sociales' : `/pro/orientations/${encodeURIComponent(x.referralId)}`}>{t('casework:stalled.open_referral', 'Voir l’orientation')}</Link></Button> : null}
              {x.caseId ? <span className="flex gap-2"><Button asChild size="sm" variant="outline"><Link to={`/pro/dossiers/${encodeURIComponent(x.caseId)}`}>{t('casework:tasks.open_case', 'Dossier')}</Link></Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => act({ action: 'escalate', caseId: x.caseId }, t('casework:tasks.escalated', 'Revue demandée aux responsables.'))}>{t('casework:stalled.escalate', 'Signaler aux responsables')}</Button></span> : null}
            </li>))}</ul>}
      </section>
    </div>
  );
}
