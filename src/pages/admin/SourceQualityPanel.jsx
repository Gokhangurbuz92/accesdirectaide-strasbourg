// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/api/client';
import { useT } from '@/i18n';
import { useFrAttrs } from '@/lib/recordLang';

/**
 * R11-E2 (OPP-06/24, O004, OPP-11; D3 §19) — on /admin/sources: the source-quality items the veille raised (stale publishers, successors, conflicting
 * official texts, court sources, rules whose fiche changed — with the explained notice of what they affect), the human review (note required, MFA), the
 * public contradiction register (reviewed, neutral, non-personal entries only) and the per-language translation freshness. Nothing here publishes a record.
 */
const ctl = 'w-full rounded border border-ada-line-strong p-2 text-sm';
export default function SourceQualityPanel() {
  const { t } = useT('admin');
  const fr = useFrAttrs();
  const [status, setStatus] = useState('open'); const [items, setItems] = useState(null); const [problem, setProblem] = useState(''); const [msg, setMsg] = useState('');
  const [notes, setNotes] = useState({}); const [pub, setPub] = useState({}); const [tr, setTr] = useState(null);
  const REASON = { SOURCE_STALE: t('admin:quality.reason.stale', 'Source ou fiche en retard sur son rythme attendu'), SOURCE_SUCCESSOR: t('admin:quality.reason.successor', 'Source remplacée sans successeur actif'),
    SOURCE_CONFLICT: t('admin:quality.reason.conflict', 'Textes officiels contradictoires'), COURT_SOURCE_EXPERT_REVIEW: t('admin:quality.reason.court', 'Décision de justice : relecture experte'),
    RULE_SOURCE_CHANGED: t('admin:quality.reason.changed', 'Fiche officielle modifiée après la relecture de la règle'), CORRECTION_REQUEST: t('admin:quality.reason.correction', 'Signalement d’erreur à vérifier à la source') };
  const load = useCallback(async () => {
    try { setProblem(''); const r = await apiClient.admin.sourceQuality(status); setItems(r.items || []); } catch { setItems([]); setProblem(t('admin:quality.load_failed', 'La liste n’a pas pu être chargée.')); }
  }, [status]);   // eslint-disable-line react-hooks/exhaustive-deps -- message follows the language at load time
  useEffect(() => { load(); }, [load]);
  const act = async (body, ok) => {
    setMsg(''); setProblem('');
    try { await apiClient.admin.sourceQualityAction(body); setMsg(ok); await load(); } catch (e) { setProblem(e?.payload?.error || e?.message || t('admin:quality.failed', 'Action refusée.')); }
  };
  return (
    <section aria-labelledby="src-quality" className="space-y-3 rounded border border-ada-line-strong bg-white p-4" data-testid="admin-source-quality">
      <h2 id="src-quality" className="font-semibold">{t('admin:quality.title', 'Qualité des sources (à relire)')}</h2>
      <p className="text-sm text-ada-ink-2">{t('admin:quality.intro', 'Ce que la veille a relevé. Rien n’est publié ni retiré automatiquement : une personne décide, avec une note conservée au journal.')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div><label htmlFor="sq-status" className="block text-xs">{t('admin:quality.show', 'Afficher')}</label>
          <select id="sq-status" className="rounded border p-2 text-sm" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">{t('admin:quality.status.open', 'À relire')}</option><option value="resolved">{t('admin:quality.status.resolved', 'Traités')}</option>
            <option value="dismissed">{t('admin:quality.status.dismissed', 'Écartés')}</option><option value="all">{t('admin:quality.status.all', 'Tous')}</option></select></div>
        <Button size="sm" variant="outline" onClick={() => act({ action: 'scan' }, t('admin:quality.scanned', 'Contrôle effectué.'))}>{t('admin:quality.scan', 'Lancer le contrôle')}</Button>
        <Button size="sm" variant="outline" onClick={async () => { try { setTr(await apiClient.admin.translationFreshness()); } catch { setProblem(t('admin:quality.load_failed', 'La liste n’a pas pu être chargée.')); } }} data-testid="admin-translation-freshness-load">{t('admin:quality.translations', 'Fraîcheur des traductions')}</Button>
      </div>
      <div aria-live="polite">{msg ? <p role="status" className="text-sm">{msg}</p> : null}{problem ? <p role="alert" className="text-sm text-ada-danger">{problem}</p> : null}</div>
      {tr ? <p className="text-sm" data-testid="admin-translation-freshness">{t('admin:quality.translations_totals', 'Traductions : {{current}} à jour, {{stale}} à refaire (texte français modifié), {{missing}} absentes ; {{draft}} brouillon(s) automatique(s), {{reviewed}} relue(s).', { current: tr.totals.CURRENT, stale: tr.totals.STALE, missing: tr.totals.MISSING, draft: tr.totals.machineDraft, reviewed: tr.totals.reviewed })}</p> : null}
      <ul className="space-y-3">{(items || []).map((i) => {
        const reviewed = Boolean(i.details?.review); const published = i.details?.publicRegister?.published === true;
        const registrable = ['SOURCE_CONFLICT', 'RULE_SOURCE_CHANGED'].includes(i.reason) && ['rule', 'source', 'aide', 'demarche'].includes(i.entityType);
        return (
          <li key={i.id} className="space-y-1 rounded border p-2 text-sm" data-testid="admin-source-quality-item">
            <p className="font-medium">{REASON[i.reason] || i.reason} — <span {...fr}>{i.title || i.entityId}</span> ({i.severity})</p>
            {i.details?.notice ? <p className="whitespace-pre-wrap text-ada-ink-2" {...fr}>{i.details.notice}</p> : null}
            {reviewed ? <p className="text-xs text-ada-ink-2">{t('admin:quality.reviewed_by', 'Relu par {{by}} : {{note}}', { by: i.details.review.by, note: i.details.review.note })}</p> : null}
            {String(i.status).toLowerCase() === 'open' ? (
              <div className="space-y-1">
                <label htmlFor={`sq-note-${i.id}`} className="block text-xs">{t('admin:quality.note', 'Votre note (au moins 10 caractères, conservée au journal)')}</label>
                <input id={`sq-note-${i.id}`} className={ctl} value={notes[i.id] || ''} onChange={(e) => setNotes((n) => ({ ...n, [i.id]: e.target.value }))} />
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => act({ action: 'review', id: i.id, decision: 'resolved', note: notes[i.id] }, t('admin:quality.done', 'Décision enregistrée.'))}>{t('admin:quality.resolve', 'Traité')}</Button>
                  <Button size="sm" variant="outline" onClick={() => act({ action: 'review', id: i.id, decision: 'dismissed', note: notes[i.id] }, t('admin:quality.done', 'Décision enregistrée.'))}>{t('admin:quality.dismiss', 'Écarter')}</Button>
                </div>
              </div>
            ) : null}
            {registrable && reviewed ? (
              published ? <Button size="sm" variant="outline" onClick={() => act({ action: 'unpublish', id: i.id }, t('admin:quality.unpublished', 'Retiré du registre public.'))}>{t('admin:quality.unpublish', 'Retirer du registre public')}</Button> : (
                <div className="space-y-1" data-testid="admin-register-form">
                  <label htmlFor={`sq-pub-${i.id}`} className="block text-xs">{t('admin:quality.public_text', 'Texte public (neutre, sans donnée personnelle, 30 à 1 200 caractères)')}</label>
                  <textarea id={`sq-pub-${i.id}`} className={ctl} rows={3} lang="fr" value={pub[i.id]?.text || ''} onChange={(e) => setPub((p) => ({ ...p, [i.id]: { ...p[i.id], text: e.target.value } }))} />
                  <label htmlFor={`sq-pubr-${i.id}`} className="block text-xs">{t('admin:quality.publisher', 'Éditeur responsable de la source')}</label>
                  <input id={`sq-pubr-${i.id}`} className={ctl} lang="fr" value={pub[i.id]?.publisher || ''} onChange={(e) => setPub((p) => ({ ...p, [i.id]: { ...p[i.id], publisher: e.target.value } }))} />
                  <Button size="sm" onClick={() => act({ action: 'publish', id: i.id, ...(pub[i.id] || {}) }, t('admin:quality.published', 'Publié au registre public.'))}>{t('admin:quality.publish', 'Publier au registre public')}</Button>
                </div>
              )
            ) : null}
          </li>);
      })}{items && !items.length ? <li>{t('admin:quality.none', 'Rien à relire.')}</li> : null}</ul>
    </section>
  );
}
