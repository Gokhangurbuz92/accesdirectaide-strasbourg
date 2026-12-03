// @ts-nocheck
/**
 * R11-P (addendum 02 §1, directive 03 §6) — « Mon espace de travail »: what the console composed for this member from their confirmed functions, the
 * structure's template and the permissions they already hold (GET /api/pro/workspace), and the member's own personalisation: order and hide dashboard
 * widgets, keep saved views (screen + filter codes). Only authorised items can be chosen; the server refuses anything else (PUT /api/pro/workspace).
 * R12 (notice v20 pro_rights_v20, cgu-professionnel v15 org_access_v15): « Télécharger mes données d'organisation » = GET /api/pro/workspace?export=1, the
 * member's own memberships, functions and saved workspace, as an authenticated download (the .ics pattern of Appointments.jsx: no token in a link).
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Download, Eye, EyeOff, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { buildProAuthHeaders, getProToken, proRdvRequest } from '@/api/pro-rdv-client';
import { useT } from '@/i18n';
import { isNotOpenRefusal } from '@/lib/proModules';
import { NotYetOpenNotice } from '@/components/pro/NotYetOpen';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure, retryRead } from '@/lib/degradedState';
import { SAVED_VIEW_PARAMS } from '@/lib/proWorkspaceComposition';
import { functionLabel, functionStateLabel, itemLabel } from '@/lib/proWorkspaceLabels';

export default function Workspace() {
  const { t } = useT('proworkspace');
  const id = useId();
  const [ws, setWs] = useState(null);
  const [state, setState] = useState('loading');
  const [widgets, setWidgets] = useState([]);
  const [hidden, setHidden] = useState([]);
  const [views, setViews] = useState([]);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const [failure, setFailure] = useState(null);
  const [draft, setDraft] = useState({ name: '', screen: '', key: '', value: '' });
  const [exporting, setExporting] = useState(false);
  const [exportProblem, setExportProblem] = useState('');

  const load = useCallback(async () => {
    try {
      const out = await retryRead(() => proRdvRequest('/api/pro/workspace'));
      setWs(out);
      setWidgets(out.dashboard.widgets); setHidden(out.dashboard.hidden); setViews(out.preferences.savedViews);
      setState(out.available ? 'ready' : 'unavailable');
    } catch (e) { setFailure(classifyFailure(e)); setState(isNotOpenRefusal(e) ? 'closed' : 'error'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (next = {}) => {
    setProblem(''); setStatus('');
    try {
      await proRdvRequest('/api/pro/workspace', { method: 'PUT', body: { layout: { widgets: next.widgets ?? widgets, hidden: next.hidden ?? hidden }, savedViews: next.views ?? views } });
      setStatus(t('proworkspace:workspace.saved', 'Préférences enregistrées.'));
      await load();
    } catch (e) {
      setProblem(`${t('proworkspace:workspace.save_failed', 'Les préférences n’ont pas pu être enregistrées.')} (${e?.payload?.code || e?.status || ''})`);
    }
  };
  const downloadExport = async () => {
    setExportProblem(''); setStatus(''); setExporting(true);
    try {
      const res = await fetch('/api/pro/workspace?export=1', { headers: buildProAuthHeaders(getProToken()) }).catch(() => null);
      if (!res || !res.ok) {
        const code = res?.status;
        setExportProblem(code === 401 ? t('proworkspace:workspace.export_session_expired', 'Votre session a expiré : reconnectez-vous, puis réessayez.')
          : code === 429 ? t('proworkspace:workspace.export_rate_limited', 'Trop de téléchargements en peu de temps : réessayez dans quelques minutes.')
            : code === 503 ? t('proworkspace:workspace.export_unavailable', 'Le téléchargement n’est pas disponible pour le moment : réessayez plus tard.')
              : t('proworkspace:workspace.export_failed', 'Vos données d’organisation n’ont pas pu être téléchargées. Réessayez.'));
        return;
      }
      const url = URL.createObjectURL(await res.blob()); const link = document.createElement('a');
      link.href = url; link.download = 'export-mon-organisation.json'; link.click(); URL.revokeObjectURL(url);
      setStatus(t('proworkspace:workspace.export_done', 'Le fichier de vos données d’organisation a été téléchargé.'));
    } catch {
      setExportProblem(t('proworkspace:workspace.export_failed', 'Vos données d’organisation n’ont pas pu être téléchargées. Réessayez.'));
    } finally { setExporting(false); }
  };
  const move = (wid, delta) => {
    const i = widgets.indexOf(wid); const j = i + delta;
    if (i < 0 || j < 0 || j >= widgets.length) return;
    const next = [...widgets]; [next[i], next[j]] = [next[j], next[i]];
    setWidgets(next);
  };
  const toggleHidden = (wid) => {
    if (hidden.includes(wid)) { setHidden(hidden.filter((x) => x !== wid)); setWidgets([...widgets, wid]); } else { setHidden([...hidden, wid]); setWidgets(widgets.filter((x) => x !== wid)); }
  };
  const addView = (e) => {
    e.preventDefault();
    const vid = `v-${Date.now().toString(36)}`;
    const params = draft.key && draft.value ? { [draft.key]: draft.value } : {};
    const next = [...views, { id: vid, name: draft.name, screen: draft.screen, params }];
    setViews(next); setDraft({ name: '', screen: '', key: '', value: '' });
    save({ views: next });
  };
  const screens = (ws?.navigation || []).filter((n) => SAVED_VIEW_PARAMS[n.id]);
  const navTo = (sid) => ws?.navigation.find((n) => n.id === sid)?.to || '/pro/dashboard';

  if (state === 'loading') return <p role="status">{t('proworkspace:common.loading', 'Chargement…')}</p>;
  if (state === 'closed') return <NotYetOpenNotice />;
  if (state === 'unavailable') return <p role="status">{t('proworkspace:workspace.unavailable', 'L’espace de travail adaptatif n’est pas encore disponible sur ce serveur.')}</p>;
  if (state === 'error') return <DegradedNotice failure={failure} onRetry={() => { setState('loading'); load(); }} what={t('proworkspace:workspace.what', 'l’espace de travail')} />;

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-ada-ink">{t('proworkspace:workspace.title', 'Mon espace de travail')}</h1>
        <p className="max-w-3xl text-ada-ink-2">{t('proworkspace:workspace.intro', 'Votre tableau de bord, vos raccourcis et vos outils sont proposés à partir des fonctions confirmées par votre structure. Vous pouvez réorganiser ce qui vous est autorisé ; cela ne change aucun droit d’accès.')}</p>
      </header>
      {problem && <p role="alert" className="rounded-lg border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{problem}</p>}
      <p role="status" className="sr-only">{status}</p>

      <section aria-labelledby={`${id}-fn`} className="space-y-2">
        <h2 id={`${id}-fn`} className="text-lg font-semibold text-ada-ink">{t('proworkspace:workspace.functions', 'Mes fonctions')}</h2>
        {ws.functions.length === 0 ? <p className="text-ada-ink-2">{t('proworkspace:workspace.no_functions', 'Aucune fonction n’est encore indiquée pour vous : tout ce qui vous est autorisé est affiché. L’administrateur de la structure les renseigne dans « Organisation interne ».')}</p> : (
          <ul className="flex flex-wrap gap-2">
            {ws.functions.map((f) => <li key={f.code} className="rounded-full border border-ada-line px-3 py-1 text-sm">{functionLabel(t, f.code, f.fr)} · {functionStateLabel(t, f.state)}</li>)}
          </ul>
        )}
      </section>

      <section aria-labelledby={`${id}-w`} className="space-y-2">
        <h2 id={`${id}-w`} className="text-lg font-semibold text-ada-ink">{t('proworkspace:workspace.dashboard', 'Mon tableau de bord')}</h2>
        <ol className="space-y-1">
          {widgets.map((w, i) => (
            <li key={w} className="flex flex-wrap items-center gap-2 rounded-lg border border-ada-line bg-ada-surface p-2">
              <span className="min-w-0 flex-1">{itemLabel(t, 'widgets', w)}</span>
              <Button variant="outline" className="min-h-11 min-w-11" disabled={i === 0} onClick={() => move(w, -1)} aria-label={t('proworkspace:workspace.up', 'Monter {{name}}', { name: itemLabel(t, 'widgets', w) })}><ArrowUp className="h-4 w-4" aria-hidden="true" /></Button>
              <Button variant="outline" className="min-h-11 min-w-11" disabled={i === widgets.length - 1} onClick={() => move(w, 1)} aria-label={t('proworkspace:workspace.down', 'Descendre {{name}}', { name: itemLabel(t, 'widgets', w) })}><ArrowDown className="h-4 w-4" aria-hidden="true" /></Button>
              <Button variant="outline" className="min-h-11 min-w-11" onClick={() => toggleHidden(w)} aria-label={t('proworkspace:workspace.hide', 'Masquer {{name}}', { name: itemLabel(t, 'widgets', w) })}><EyeOff className="h-4 w-4" aria-hidden="true" /></Button>
            </li>
          ))}
        </ol>
        {(() => {
          const addable = ws.availableWidgets.filter((w) => !widgets.includes(w));
          if (!addable.length) return null;
          return (
            <div>
              <h3 className="text-sm font-medium text-ada-ink">{t('proworkspace:workspace.more_widgets', 'Autres éléments disponibles')}</h3>
              <ul className="mt-1 flex flex-wrap gap-2">
                {addable.map((w) => (
                  <li key={w}><Button variant="outline" className="min-h-11" onClick={() => { setHidden(hidden.filter((x) => x !== w)); setWidgets([...widgets, w]); }}>
                    <Eye className="me-2 h-4 w-4" aria-hidden="true" />{itemLabel(t, 'widgets', w)}</Button></li>
                ))}
              </ul>
            </div>
          );
        })()}
        <Button className="min-h-11" onClick={() => save()}>{t('proworkspace:workspace.save', 'Enregistrer mon tableau de bord')}</Button>
      </section>

      <section aria-labelledby={`${id}-s`} className="space-y-2">
        <h2 id={`${id}-s`} className="text-lg font-semibold text-ada-ink">{t('proworkspace:workspace.shortcuts', 'Raccourcis')}</h2>
        {ws.shortcuts.length === 0 ? <p className="text-ada-ink-2">{t('proworkspace:workspace.no_shortcuts', 'Aucun raccourci pour vos fonctions.')}</p> : (
          <ul className="flex flex-wrap gap-2">{ws.shortcuts.map((s) => <li key={s.id}><Link to={s.to} className="inline-flex min-h-11 items-center rounded-lg border border-ada-line px-3 text-ada-link underline-offset-2 hover:underline">{itemLabel(t, 'shortcuts', s.id)}</Link></li>)}</ul>
        )}
        <h2 className="pt-2 text-lg font-semibold text-ada-ink">{t('proworkspace:workspace.tools', 'Outils')}</h2>
        <ul className="flex flex-wrap gap-2">{ws.tools.map((s) => <li key={s.id}><Link to={s.to} className="inline-flex min-h-11 items-center rounded-lg border border-ada-line px-3 text-ada-link underline-offset-2 hover:underline">{itemLabel(t, 'tools', s.id)}</Link></li>)}</ul>
        {ws.templates.length > 0 && (
          <>
            <h2 className="pt-2 text-lg font-semibold text-ada-ink">{t('proworkspace:workspace.templates', 'Modèles de documents proposés')}</h2>
            <p className="text-sm text-ada-ink-2">{ws.templates.map((x) => itemLabel(t, 'templates', x)).join(' · ')}</p>
          </>
        )}
      </section>

      <section aria-labelledby={`${id}-v`} className="space-y-2">
        <h2 id={`${id}-v`} className="text-lg font-semibold text-ada-ink">{t('proworkspace:workspace.views', 'Mes vues enregistrées')}</h2>
        {views.length === 0 ? <p className="text-ada-ink-2">{t('proworkspace:workspace.no_views', 'Aucune vue enregistrée.')}</p> : (
          <ul className="space-y-1">
            {views.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-2">
                <Link to={`${navTo(v.screen)}${Object.keys(v.params).length ? `?${new URLSearchParams(v.params)}` : ''}`} className="min-h-11 inline-flex items-center text-ada-link underline">{v.name}</Link>
                <span className="text-sm text-ada-ink-2">{itemLabel(t, 'navigation', v.screen)}</span>
                <Button variant="outline" className="min-h-11 min-w-11" aria-label={t('proworkspace:workspace.delete_view', 'Supprimer la vue {{name}}', { name: v.name })} onClick={() => { const next = views.filter((x) => x.id !== v.id); setViews(next); save({ views: next }); }}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
              </li>
            ))}
          </ul>
        )}
        {screens.length > 0 && (
          <form onSubmit={addView} className="grid gap-2 rounded-lg border border-ada-line p-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${id}-vn`} className="block text-sm">{t('proworkspace:workspace.view_name', 'Nom de la vue (sans nom de personne)')}</label>
              <input id={`${id}-vn`} required maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2" />
            </div>
            <div>
              <label htmlFor={`${id}-vs`} className="block text-sm">{t('proworkspace:workspace.view_screen', 'Écran')}</label>
              <select id={`${id}-vs`} required value={draft.screen} onChange={(e) => setDraft({ ...draft, screen: e.target.value, key: '' })} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
                <option value="">{t('proworkspace:common.choose', 'Choisir…')}</option>
                {screens.map((s) => <option key={s.id} value={s.id}>{itemLabel(t, 'navigation', s.id)}</option>)}
              </select>
            </div>
            {draft.screen && (
              <>
                <div>
                  <label htmlFor={`${id}-vk`} className="block text-sm">{t('proworkspace:workspace.view_filter', 'Filtre (facultatif)')}</label>
                  <select id={`${id}-vk`} value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2">
                    <option value="">{t('proworkspace:workspace.no_filter', 'Aucun')}</option>
                    {SAVED_VIEW_PARAMS[draft.screen].map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </div>
                {draft.key && (
                  <div>
                    <label htmlFor={`${id}-vv`} className="block text-sm">{t('proworkspace:workspace.view_value', 'Valeur (code, par exemple OPEN)')}</label>
                    <input id={`${id}-vv`} pattern="[A-Za-z0-9_.\-]{1,64}" required value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} className="min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-2" />
                  </div>
                )}
              </>
            )}
            <Button type="submit" className="min-h-11 sm:col-span-2 sm:w-fit">{t('proworkspace:workspace.add_view', 'Enregistrer la vue')}</Button>
          </form>
        )}
      </section>

      <section aria-labelledby={`${id}-x`} className="space-y-2">
        <h2 id={`${id}-x`} className="text-lg font-semibold text-ada-ink">{t('proworkspace:workspace.export_title', 'Mes données d’organisation')}</h2>
        <p className="max-w-3xl text-ada-ink-2">{t('proworkspace:workspace.export_intro', 'Téléchargez une copie de vos données d’organisation dans votre structure, historique compris : vos appartenances à des unités et leurs dates de validité, vos fonctions, vos préférences et vos vues enregistrées. Les données des autres membres n’y figurent pas.')}</p>
        {exportProblem && <p role="alert" className="rounded-lg border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{exportProblem}</p>}
        <Button variant="outline" className="min-h-11" data-testid="pro-workspace-export" disabled={exporting} aria-busy={exporting} onClick={downloadExport}>
          <Download className="me-2 h-4 w-4" aria-hidden="true" />{t('proworkspace:workspace.export', 'Télécharger mes données d’organisation')}
        </Button>
      </section>
    </div>
  );
}
