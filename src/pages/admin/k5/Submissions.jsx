// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/api/client';
import { explain } from './helpers.js';
import { Status } from './ui.jsx';
import i18n, { useT } from '@/i18n';
import RecordText from '@/components/i18n/RecordText';

/** PKG-5 / P19 — public content reports and structure suggestions (/admin/signalements): triage by a named administrator (changes need MFA, journalised). */
export default function AdminSubmissions() {
  const { t } = useT('admin');
  const REPORT = { NEW: t('admin:k5.submissions.report.new', 'Nouveau'), IN_PROGRESS: t('admin:k5.submissions.report.in_progress', 'En cours'), FIXED: t('admin:k5.submissions.report.fixed', 'Corrigé'), REJECTED: t('admin:k5.submissions.report.rejected', 'Rejeté') };
  const [d, setD] = useState(/** @type {{ reports: any[], suggestions: any[], loaded?: boolean, failed?: boolean }} */ ({ reports: [], suggestions: [] })); const [msg, setMsg] = useState(''); const [problem, setProblem] = useState('');
  // owner LAB audit: every state can be listed (only NEW reports were, so a report moved to « En cours » could never be closed)
  const [status, setStatus] = useState('NEW'); const [notes, setNotes] = useState({});
  const [history, setHistory] = useState({});   // R11-E2: the triage history of a report, read on demand
  // P19: the kind of a report, whichever form it was filed in (a dispositif report is DISPOSITIF since 0051, AIDE + « dispositif:… » before it)
  const KIND = { AIDE: t('admin:k5.submissions.kind.aide', 'Aide'), DEMARCHE: t('admin:k5.submissions.kind.demarche', 'Démarche'), STRUCTURE: t('admin:k5.submissions.kind.structure', 'Lieu'),
    DISPOSITIF: t('admin:k5.submissions.kind.dispositif', 'Dispositif'), ACTUALITE: t('admin:k5.submissions.kind.actualite', 'Actualité') };
  const [kind, setKind] = useState('');
  const SUGGESTION = { pending: t('admin:k5.submissions.suggestion.pending', 'à traiter'), contacted: t('admin:k5.submissions.suggestion.contacted', 'contactée'), approved: t('admin:k5.submissions.suggestion.approved', 'acceptée'), rejected: t('admin:k5.submissions.suggestion.rejected', 'refusée') };
  const load = useCallback(async () => {
    // R7: a refused or failed load is said as such — it used to read as an empty list (« Aucun. » / « Aucune. »)
    try {
      setProblem('');
      // R7: the two lists load independently — a failed suggestions list no longer hides the public reports
      const [rep, sug] = await Promise.allSettled([apiClient.admin.contentReports(status, kind), apiClient.admin.k5('partnerships')]);
      if (rep.status === 'rejected') throw rep.reason;
      const suggestions = sug.status === 'fulfilled' ? sug.value : null;
      setD({ loaded: true, reports: rep.value.reports || [], suggestionsFailed: !suggestions, suggestions: !suggestions ? [] : Array.isArray(suggestions) ? suggestions : suggestions.items || suggestions.data || [] });
    } catch (e) { setD({ reports: [], suggestions: [], failed: true }); setProblem(i18n.t('admin:k5.submissions.load_failed', 'La liste n’a pas pu être chargée : {{why}}', { why: explain(e) })); }
  }, [status, kind]);
  useEffect(() => { load(); }, [load]);
  const setReport = async (id, next) => {
    setMsg(''); setProblem('');
    try { await apiClient.admin.setContentReport(id, next, (notes[id] || '').trim()); setMsg(t('admin:k5.submissions.updated', 'Signalement mis à jour.')); await load(); } catch (e) { setProblem(explain(e)); }
  };
  const showHistory = async (id) => {
    if (history[id]) { setHistory((h) => ({ ...h, [id]: null })); return; }
    try { const r = await apiClient.admin.contentReportHistory(id); setHistory((h) => ({ ...h, [id]: r.history || [] })); } catch (e) { setProblem(explain(e)); }
  };
  return (
    <div className="space-y-4 p-4" data-testid="admin-submissions">
      <h1 className="text-2xl font-bold">{t('admin:k5.submissions.title', 'Signalements et suggestions')}</h1>
      <Status msg={msg} problem={problem} id="admin-submissions" />
      <section className="space-y-2" aria-labelledby="sub-r"><h2 id="sub-r" className="font-semibold">{t('admin:k5.submissions.reports_heading', 'Signalements de contenu')}</h2>
        <label htmlFor="sub-status" className="me-2 text-sm">{t('admin:k5.submissions.show', 'Afficher')}</label>
        <select id="sub-status" className="rounded border p-2" value={status} onChange={(e) => setStatus(e.target.value)}>{Object.entries(REPORT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label htmlFor="sub-kind" className="ms-4 me-2 text-sm">{t('admin:k5.submissions.kind_filter', 'Type de contenu')}</label>
        <select id="sub-kind" className="rounded border p-2" value={kind} onChange={(e) => setKind(e.target.value)} data-testid="admin-submissions-kind">
          <option value="">{t('admin:k5.submissions.kind.all', 'Tous')}</option>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <ul className="space-y-2">{d.reports.map((r) => (
          <li key={r.id} className="space-y-1 rounded border p-2 text-sm" data-testid="admin-submission-report">
            <p>{KIND[r.kind || r.contentType] || r.contentType} {r.target ?? r.contentId} — {r.reason} — {REPORT[r.status] || r.status}</p>
            {r.legacyDispositif ? <p className="text-xs text-slate-700" data-testid="admin-submission-legacy">{t('admin:k5.submissions.legacy_dispositif', 'Enregistré sous « Aide » (ancien classement des dispositifs).')}</p> : null}{r.message ? <p className="whitespace-pre-wrap">{r.message}</p> : null}
            <label htmlFor={`sub-note-${r.id}`} className="block text-xs">{t('admin:k5.submissions.note', 'Note (conservée dans le journal)')}</label>
            <input id={`sub-note-${r.id}`} className="w-full rounded border p-1" value={notes[r.id] || ''} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} />
            <div className="flex gap-2">{['IN_PROGRESS', 'FIXED', 'REJECTED'].filter((s) => s !== r.status).map((s) => <Button key={s} size="sm" variant="outline" onClick={() => setReport(r.id, s)}>{REPORT[s]}</Button>)}
              <Button size="sm" variant="ghost" aria-expanded={Boolean(history[r.id])} onClick={() => showHistory(r.id)} data-testid="admin-submission-history-toggle">{t('admin:k5.submissions.history', 'Historique')}</Button></div>
            {history[r.id] ? <ol className="list-decimal ps-5 text-xs text-slate-700" data-testid="admin-submission-history">{history[r.id].map((h, i) => <li key={i}>{new Date(h.at).toLocaleString()} — {h.from ? `${REPORT[h.from] || h.from} → ` : ''}{REPORT[h.to] || h.to || h.action}{h.actor ? ` (${h.actor})` : ''}{h.note ? ` : ${h.note}` : ''}{h.reviewItemId ? ` · ${t('admin:k5.submissions.review_item', 'relecture de la fiche demandée')}` : ''}</li>)}</ol> : null}
          </li>))}{d.loaded && !d.reports.length ? <li data-testid="admin-submissions-empty">{t('admin:k5.submissions.none_m', 'Aucun.')}</li> : null}</ul>
      </section>
      <section className="space-y-2" aria-labelledby="sub-s"><h2 id="sub-s" className="font-semibold">{t('admin:k5.submissions.suggestions_heading', 'Suggestions de structures')}</h2>
        <ul className="space-y-1 text-sm">{d.suggestions.map((s) => <li key={s.id} data-testid="admin-submission-suggestion"><RecordText>{s.structureName}</RecordText> — <RecordText>{s.city}</RecordText> — {SUGGESTION[s.status] || s.status}</li>)}{d.suggestionsFailed ? <li data-testid="admin-suggestions-problem"><span role="alert">{t('admin:k5.submissions.suggestions_failed', 'Les suggestions n’ont pas pu être chargées.')}</span></li> : d.loaded && !d.suggestions.length ? <li>{t('admin:k5.submissions.none_f', 'Aucune.')}</li> : null}</ul>
        <p className="text-xs text-slate-700">{t('admin:k5.submissions.never_published', 'Une suggestion n’est jamais publiée telle quelle : la fiche passe par la vérification (source officielle, MFA).')}</p>
      </section>
    </div>
  );
}
