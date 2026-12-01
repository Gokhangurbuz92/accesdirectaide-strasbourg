// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT, formatDate, formatDateTime, formatTime, useLanguage } from '@/i18n';
import { downloadText, labelOf, useCaseDocumentLabels } from '@/lib/caseDocumentLabels';
import { DOCUMENT_TYPES, SHARE_PURPOSES, typePolicy, WITHDRAW_REASONS, AMEND_REASONS, CANCEL_REASONS, DECLINE_REASONS } from '@/lib/caseDocumentPolicy';
import { fillRefs, getDocumentBody, putDocumentBody } from '@/lib/caseDocumentsHds';
import { listNarratives } from '@/lib/caseworkNarrative';
import CaseDocumentView from './CaseDocumentView';

/**
 * R11 phase C — « Rapports & documents » of a case (directive 01 §7): the list (type, status, version, author, date, pending answers), a new document from an
 * ACTIVE trame of the structure, and the editor: prefilled facts with their source, per-field state (renseigné / sans objet / inconnu / non renseigné),
 * field selection, labelled manual override, autosave with conflict detection, stale-source warning, preview of exactly what is included, optional review,
 * finalisation, new version, withdrawal, exports (explicit downloads), sharing with the person, acknowledgement requests and the paper alternative.
 * The body never rides in an address; in « hds » mode it goes directly between this page and the HDS service.
 */
const ctl = 'w-full rounded-md border border-ada-line bg-ada-surface px-2 py-1.5 text-sm text-ada-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ada-action';
const newKey = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-casedoc`;
const api = (body) => proRdvRequest('/api/pro/case-documents', { method: 'POST', body });
const get = (query) => proRdvRequest('/api/pro/case-documents', { query });
const pick = (i18n, lang) => (i18n && typeof i18n === 'object' ? i18n[lang] || i18n.fr || '' : String(i18n || ''));
const errText = (e, fallback) => e?.payload?.message || e?.serverMessage || fallback;

export default function CaseDocuments({ caseId }) {
  const { t } = useT('casedocs');
  const L = useCaseDocumentLabels();
  const language = useLanguage().code;
  const [list, setList] = useState(null); const [trames, setTrames] = useState({ trames: [], domains: [] });
  const [open, setOpen] = useState(null); const [error, setError] = useState('');
  const [form, setForm] = useState({ templateKey: '', audience: '', language: 'fr', from: '', to: '' });
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    try {
      const [l, tr] = await Promise.all([get({ view: 'list', caseId }), get({ view: 'trames' })]);
      setList(l.documents); setTrames(tr); setError('');
    } catch (e) { setError(errText(e, t('casedocs:list.failed', 'Les documents n’ont pas pu être chargés.'))); }
  }, [caseId]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  const active = trames.trames.filter((x) => x.active);
  const chosen = active.find((x) => x.key === form.templateKey);
  const audiences = chosen ? chosen.audiences.filter((a) => typePolicy(chosen.documentType)?.audiences.includes(a)) : [];
  const create = async (e) => {
    e.preventDefault(); setBusy(true); setMsg('');
    try {
      const out = await api({ action: 'create', caseId, templateKey: form.templateKey, audience: form.audience || audiences[0], language: form.language, from: form.from || undefined, to: form.to || undefined, idempotencyKey: newKey() });
      if (out.mode === 'hds' && out.prefill) {
        const texts = await listNarratives({ side: 'pro', caseId }).catch(() => ({}));
        await putDocumentBody({ caseId, versionId: out.versionId, body: fillRefs(out.prefill.body, out.prefill.refs, texts), audience: form.audience || audiences[0] });
      }
      setMsg(t('casedocs:create.done', 'Brouillon créé et prérempli à partir du dossier. Vérifiez chaque information.'));
      await load(); setOpen(out.versionId);
    } catch (e2) { setMsg(errText(e2, t('casedocs:common.failed', 'Action impossible.'))); }
    finally { setBusy(false); }
  };
  if (error) return <p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-sm text-ada-ink">{error} <Button size="sm" variant="outline" onClick={load}>{t('casedocs:common.retry', 'Réessayer')}</Button></p>;
  if (!list) return <p role="status" className="text-sm text-ada-ink-2">{t('casedocs:common.loading', 'Chargement…')}</p>;
  return (
    <div className="space-y-4 text-sm" data-testid="case-documents">
      <p className="text-ada-ink-2">{t('casedocs:intro', 'Documents individuels de l’accompagnement (comptes rendus, bilans, accords…). Ils sont distincts des rapports d’activité de la structure. Le préremplissage reprend les données du dossier, sans IA.')}</p>
      <div aria-live="polite">{msg ? <p role="status" className="rounded-md border border-ada-line bg-ada-sunken p-2">{msg}</p> : null}</div>
      {list.length ? (
        <table className="w-full text-start" data-testid="case-documents-list">
          <caption className="sr-only">{t('casedocs:list.caption', 'Documents du dossier')}</caption>
          <thead><tr className="text-ada-ink-2"><th scope="col" className="text-start">{t('casedocs:list.type', 'Type')}</th><th scope="col" className="text-start">{t('casedocs:list.status', 'État')}</th>
            <th scope="col" className="text-start">{t('casedocs:list.version', 'Version')}</th><th scope="col" className="text-start">{t('casedocs:list.updated', 'Mis à jour')}</th><th scope="col"><span className="sr-only">{t('casedocs:list.actions', 'Actions')}</span></th></tr></thead>
          <tbody>
            {list.map((d) => (
              <tr key={d.id} className="border-t border-ada-line">
                <td>{labelOf(L.types, d.documentTypeCode)}{d.mine ? ` · ${t('casedocs:list.mine', 'vous')}` : ''}</td>
                <td>{d.documentStatus === 'WITHDRAWN' ? L.statuses.WITHDRAWN : labelOf(L.statuses, d.status)}{d.pendingAcks ? ` · ${t('casedocs:list.pending', '{{n}} réponse(s) attendue(s)', { n: d.pendingAcks })}` : ''}</td>
                <td>v{d.versionNumber}</td><td>{formatDateTime(d.updatedAt)}</td>
                <td><Button size="sm" variant={open === d.versionId ? 'default' : 'outline'} onClick={() => setOpen(open === d.versionId ? null : d.versionId)} aria-expanded={open === d.versionId} data-testid="case-document-open">{t('casedocs:list.open', 'Ouvrir')}</Button></td>
              </tr>))}
          </tbody>
        </table>) : <p className="text-ada-ink-2">{t('casedocs:list.none', 'Aucun document pour l’instant.')}</p>}
      {open ? <DocumentEditor key={open} versionId={open} caseId={caseId} domains={trames.domains} onChanged={load} onOpen={setOpen} lang={language} /> : null}
      <form onSubmit={create} className="grid gap-2 rounded-md border border-ada-line p-3 sm:grid-cols-2" data-testid="case-document-new">
        <h3 className="font-semibold text-ada-ink sm:col-span-2">{t('casedocs:create.title', 'Nouveau document')}</h3>
        <label className="space-y-1 sm:col-span-2"><span className="block font-medium">{t('casedocs:create.trame', 'Trame')}</span>
          <select className={ctl} required value={form.templateKey} onChange={(e) => setForm({ ...form, templateKey: e.target.value, audience: '' })} data-testid="case-document-trame">
            <option value="">{t('casedocs:create.choose', 'Choisir une trame')}</option>
            {active.map((x) => <option key={x.key} value={x.key}>{pick(x.label, language)} — {labelOf(L.types, x.documentType)}{x.kind === 'VARIANT' ? ` (${t('casedocs:create.variant', 'variante de la structure')})` : ''}</option>)}
          </select></label>
        {chosen?.description ? <p className="text-ada-ink-2 sm:col-span-2">{pick(chosen.description, language)}</p> : null}
        <label className="space-y-1"><span className="block font-medium">{t('casedocs:create.audience', 'Destiné à')}</span>
          <select className={ctl} value={form.audience || audiences[0] || ''} onChange={(e) => setForm({ ...form, audience: e.target.value })}>{audiences.map((a) => <option key={a} value={a}>{labelOf(L.audiences, a)}</option>)}</select></label>
        <label className="space-y-1"><span className="block font-medium">{t('casedocs:create.language', 'Langue du document')}</span>
          <select className={ctl} value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>{['fr', 'en', 'de', 'tr', 'uk', 'ar'].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}</select></label>
        <label className="space-y-1"><span className="block font-medium">{t('casedocs:create.from', 'Période : du (facultatif)')}</span><input type="date" className={ctl} value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></label>
        <label className="space-y-1"><span className="block font-medium">{t('casedocs:create.to', 'au (facultatif)')}</span><input type="date" className={ctl} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></label>
        <p className="text-ada-ink-2 sm:col-span-2">{t('casedocs:create.internal_note', 'Les notes et comptes rendus internes ne sont repris que dans un document destiné à l’équipe.')}</p>
        <div className="sm:col-span-2"><Button type="submit" disabled={busy || !form.templateKey} data-testid="case-document-create">{t('casedocs:create.submit', 'Créer le brouillon')}</Button></div>
      </form>
      <p className="text-ada-ink-2"><Link className="underline" to="/pro/dossiers/documents">{t('casedocs:list.all', 'Tous les documents de la structure')}</Link></p>
    </div>
  );
}

function DocumentEditor({ versionId, caseId, domains, onChanged, onOpen, lang }) {
  const { t } = useT('casedocs');
  const L = useCaseDocumentLabels();
  const [v, setV] = useState(null); const [body, setBody] = useState(null); const [answers, setAnswers] = useState({}); const [excluded, setExcluded] = useState([]);
  const [saved, setSaved] = useState(''); const [problem, setProblem] = useState(''); const [errors, setErrors] = useState({}); const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false); const [msg, setMsg] = useState('');
  const dirty = useRef(false); const timer = useRef(null); const updatedAt = useRef(null);
  const load = useCallback(async () => {
    try {
      const out = await get({ view: 'version', id: versionId });
      let b = out.body;
      if (!b && out.mode === 'hds') b = (await getDocumentBody({ side: 'pro', caseId, versionId }))?.body || null;
      setV(out); setBody(b); setAnswers(b?.answers || {}); setExcluded(out.version.excluded || []); updatedAt.current = out.version.updatedAt; dirty.current = false; setProblem('');
    } catch (e) { setProblem(errText(e, t('casedocs:editor.failed', 'Le document n’a pas pu être chargé.'))); }
  }, [versionId, caseId]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  const draft = v && v.version.status === 'DRAFT' && v.version.documentStatus === 'ACTIVE';
  const save = useCallback(async () => {
    if (!dirty.current || !v) return;
    try {
      if (v.mode === 'hds') {
        await putDocumentBody({ caseId, versionId, body: { ...body, answers, excluded }, audience: v.version.audience });
        const out = await api({ action: 'save_draft', versionId, excluded, expectedUpdatedAt: updatedAt.current });
        updatedAt.current = out.updatedAt;
      } else {
        const out = await api({ action: 'save_draft', versionId, answers, excluded, expectedUpdatedAt: updatedAt.current });
        updatedAt.current = out.updatedAt; setBody(out.body);
      }
      dirty.current = false; setErrors({}); setSaved(t('casedocs:editor.saved', 'Brouillon enregistré à {{time}}', { time: formatTime(new Date()) }));
    } catch (e) {
      if (e?.payload?.errors) setErrors(Object.fromEntries(e.payload.errors.map((x) => [x.field, x.code])));
      setProblem(e?.payload?.error === 'CONFLICT' ? t('casedocs:editor.conflict', 'Ce brouillon a été modifié ailleurs. Rechargez pour voir la dernière version enregistrée (vos dernières modifications ne sont pas enregistrées).') : errText(e, t('casedocs:editor.save_failed', 'Le brouillon n’a pas été enregistré.')));
    }
  }, [v, body, answers, excluded, caseId, versionId]);   // eslint-disable-line react-hooks/exhaustive-deps -- messages follow the language at save time
  useEffect(() => { if (!dirty.current) return undefined; clearTimeout(timer.current); timer.current = setTimeout(save, 2500); return () => clearTimeout(timer.current); }, [answers, excluded, save]);
  const setA = (k, a) => { dirty.current = true; setSaved(''); setAnswers((x) => { const n = { ...x }; if (a === undefined) delete n[k]; else n[k] = a; return n; }); };
  const toggle = (k) => { dirty.current = true; setExcluded((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k])); };
  const run = async (body2, ok, after) => {
    setBusy(true); setMsg(''); setProblem('');
    try { await save(); const out = await api({ versionId, ...body2 }); setMsg(typeof ok === 'function' ? ok(out) : ok); if (after) await after(out); else await load(); onChanged?.(); return out; }
    catch (e) {
      if (e?.payload?.errors) setErrors(Object.fromEntries(e.payload.errors.map((x) => [x.field, x.code])));
      setProblem(errText(e, t('casedocs:common.failed', 'Action impossible.'))); return null;
    } finally { setBusy(false); }
  };
  const download = async (format) => {
    try {
      if (v.mode === 'hds') {
        const { renderHtml, renderCsv, canonicalJson, safeFileName } = await import('@/lib/caseDocumentRender');
        const c = format === 'json' ? canonicalJson(body) : format === 'csv' ? renderCsv(body) : renderHtml(body, { sha256: v.version.contentSha256, draft: !v.version.finalisedAt });
        downloadText(safeFileName(v.version.documentType, v.version.number, format), format === 'json' ? 'application/json' : format === 'csv' ? 'text/csv' : 'text/html', c);
        return;
      }
      const out = await get({ view: 'export', id: versionId, format });
      downloadText(out.fileName, out.mime, out.content);
    } catch (e) { setProblem(errText(e, t('casedocs:common.failed', 'Action impossible.'))); }
  };
  const evidence = async () => {
    try { const out = await get({ view: 'evidence', id: versionId }); downloadText(`preuve-v${v.version.number}.json`, 'application/json', JSON.stringify(out.evidence, null, 2)); }
    catch (e) { setProblem(errText(e, t('casedocs:common.failed', 'Action impossible.'))); }
  };
  if (problem && !v) return <p role="alert" className="text-ada-danger">{problem}</p>;
  if (!v) return <p role="status" className="text-ada-ink-2">{t('casedocs:common.loading', 'Chargement…')}</p>;
  const ver = v.version; const tr = v.trame;
  const provOf = Object.fromEntries((ver.provenance || []).map((p) => [p.field, p]));
  const policy = typePolicy(ver.documentType) || DOCUMENT_TYPES.OUTIL_SUIVI;
  const finalNow = ['FINALISED', 'SHARED'].includes(ver.status) && ver.documentStatus === 'ACTIVE';
  const shares = v.acknowledgements.filter((r) => r.signerOrder === 20);
  const reqs = v.acknowledgements.filter((r) => r.signerOrder < 20);
  return (
    <section aria-labelledby={`doc-${versionId}`} className="space-y-3 rounded-md border border-ada-line bg-ada-sunken p-3" data-testid="case-document-editor">
      <h3 id={`doc-${versionId}`} className="text-base font-semibold text-ada-ink">{labelOf(L.types, ver.documentType)} · v{ver.number} · {ver.documentStatus === 'WITHDRAWN' ? L.statuses.WITHDRAWN : labelOf(L.statuses, ver.approved ? 'APPROVED' : ver.status)}</h3>
      <p className="text-ada-ink-2">{labelOf(L.audiences, ver.audience)} · {t('casedocs:editor.trame', 'Trame {{key}} version {{version}}', { key: ver.templateKey, version: ver.templateVersion })}{ver.amendmentReasonCode ? ` · ${labelOf(L.amendReasons, ver.amendmentReasonCode)}` : ''}</p>
      <p className="text-ada-ink-2" data-testid="case-document-legal">{labelOf(L.legal, policy.legal)}</p>
      <div aria-live="polite" className="space-y-1">
        {saved ? <p role="status" className="text-ada-ink-2">{saved}</p> : null}
        {msg ? <p role="status" className="text-ada-ink">{msg}</p> : null}
        {problem ? <p role="alert" className="text-ada-danger">{problem} <Button size="sm" variant="outline" onClick={load}>{t('casedocs:common.reload', 'Recharger')}</Button></p> : null}
      </div>
      {v.integrity && !v.integrity.ok ? <p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-2">{t('casedocs:editor.integrity', 'Le contenu stocké ne correspond plus à son empreinte : ce document ne peut être ni exporté ni partagé. Signalez-le au responsable.')}</p> : null}
      {v.stale.length ? (
        <div role="alert" className="rounded-md border border-ada-line bg-ada-surface p-2" data-testid="case-document-stale">
          <p>{t('casedocs:editor.stale', 'Des données du dossier ont changé depuis le préremplissage : {{fields}}. Vérifiez-les ou actualisez.', { fields: v.stale.map((s) => pick(tr?.sections.flatMap((x) => x.fields).find((f) => f.key === s.field)?.label, lang)).join(', ') })}</p>
          {draft ? <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'refresh_prefill', expectedUpdatedAt: updatedAt.current }, t('casedocs:editor.refreshed', 'Données du dossier actualisées (vos saisies manuelles sont gardées).'))}>{t('casedocs:editor.refresh', 'Actualiser les données du dossier')}</Button> : null}
        </div>) : null}
      {draft && tr ? (
        <div className="space-y-3">
          {tr.sections.map((s) => (
            <fieldset key={s.key} className="space-y-2 rounded-md border border-ada-line bg-ada-surface p-2">
              <legend className="px-1 font-semibold text-ada-ink">{pick(s.label, lang)}</legend>
              {s.fields.filter((f) => !f.internalOnly || ver.audience === 'INTERNAL').map((f) => (
                <FieldEditor key={f.key} f={f} a={answers[f.key]} onChange={(a) => setA(f.key, a)} included={!excluded.includes(f.key)} onToggle={() => toggle(f.key)}
                  prov={provOf[f.key]} error={errors[f.key]} L={L} lang={lang} domains={domains} t={t} />
              ))}
            </fieldset>))}
          <AiPanel v={v} body={body} run={run} busy={busy} t={t} lang={lang} />
        </div>) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setPreview((p) => !p)} aria-expanded={preview} data-testid="case-document-preview">{preview ? t('casedocs:editor.hide_preview', 'Masquer l’aperçu') : t('casedocs:editor.preview', 'Aperçu de ce qui sera inclus')}</Button>
        {draft ? <Button size="sm" variant="outline" disabled={busy} onClick={save}>{t('casedocs:editor.save', 'Enregistrer maintenant')}</Button> : null}
        {draft ? <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'submit_review' }, t('casedocs:editor.sent_review', 'Envoyé en relecture.'))}>{t('casedocs:editor.submit_review', 'Envoyer en relecture')}</Button> : null}
        {ver.status === 'IN_REVIEW' && !ver.mine && !ver.approved ? <>
          <Button size="sm" disabled={busy} onClick={() => run({ action: 'review', decision: 'approve' }, t('casedocs:editor.approved', 'Relecture approuvée.'))}>{t('casedocs:editor.approve', 'Approuver')}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'review', decision: 'request_changes' }, t('casedocs:editor.changes', 'Modifications demandées : le document redevient un brouillon.'))}>{t('casedocs:editor.request_changes', 'Demander des modifications')}</Button></> : null}
        {(draft || ver.approved) ? <Button size="sm" disabled={busy} data-testid="case-document-finalise" onClick={() => run({ action: 'finalise', expectedUpdatedAt: updatedAt.current, acknowledgeStale: v.stale.length > 0 && window.confirm(t('casedocs:editor.confirm_stale', 'Des données ont changé depuis le préremplissage. Finaliser quand même ?')) },
          t('casedocs:editor.finalised', 'Document finalisé : cette version ne changera plus.'))}>{t('casedocs:editor.finalise', 'Finaliser')}</Button> : null}
        {['DRAFT', 'IN_REVIEW'].includes(ver.status) ? <Button size="sm" variant="outline" disabled={busy} onClick={() => window.confirm(t('casedocs:editor.confirm_delete', 'Supprimer définitivement ce brouillon ?')) && run({ action: 'delete_draft' }, t('casedocs:editor.deleted', 'Brouillon supprimé.'), async () => onOpen(null))}>{t('casedocs:editor.delete', 'Supprimer le brouillon')}</Button> : null}
        <Button size="sm" variant="outline" onClick={() => download('html')}>{t('casedocs:editor.export_html', 'Télécharger (HTML accessible)')}</Button>
        {ver.finalisedAt ? <Button size="sm" variant="outline" onClick={() => download('json')}>{t('casedocs:editor.export_json', 'Fichier exact (JSON)')}</Button> : null}
        <Button size="sm" variant="outline" onClick={() => download('csv')}>{t('casedocs:editor.export_csv', 'Tableau (CSV)')}</Button>
        <Button size="sm" variant="outline" asChild><Link to={`/pro/dossiers/documents/${versionId}/imprimer`}>{t('casedocs:editor.print', 'Version imprimable')}</Link></Button>
        {ver.finalisedAt ? <Button size="sm" variant="outline" onClick={evidence}>{t('casedocs:editor.evidence', 'Dossier de preuve (JSON)')}</Button> : null}
      </div>
      {preview ? <CaseDocumentView body={{ ...body, answers, excluded }} draft={!ver.finalisedAt} sha256={ver.contentSha256} headingLevel={4} /> : null}
      {finalNow ? <FinalActions v={v} run={run} busy={busy} L={L} t={t} policy={policy} shares={shares} reqs={reqs} /> : null}
      {v.versions.length > 1 ? (
        <div><h4 className="font-semibold text-ada-ink">{t('casedocs:editor.versions', 'Versions')}</h4>
          <ul>{v.versions.map((x) => <li key={x.id}><button type="button" className="underline" onClick={() => onOpen(x.id)}>v{x.versionNumber}</button> · {labelOf(L.statuses, x.status)}{x.finalisedAt ? ` · ${formatDate(x.finalisedAt)}` : ''}{x.amendmentReasonCode ? ` · ${labelOf(L.amendReasons, x.amendmentReasonCode)}` : ''}</li>)}</ul></div>) : null}
    </section>
  );
}

function FieldEditor({ f, a, onChange, included, onToggle, prov, error, L, lang, domains, t }) {
  const id = `fld-${f.key}`; const errId = `${id}-err`;
  const state = a?.state || (a ? 'VALUE' : 'NOT_COLLECTED');
  const value = a?.value;
  const setVal = (val) => onChange({ state: 'VALUE', origin: 'MANUAL', value: val });
  const label = pick(f.label, lang);
  if (f.type === 'statement') return <div className="text-ada-ink-2"><p className="font-medium text-ada-ink">{label}</p><p>{pick(f.text, lang)}</p></div>;
  const described = [f.help ? `${id}-help` : null, error ? errId : null].filter(Boolean).join(' ') || undefined;
  let input = null;
  if (state === 'VALUE' || !a || (f.type === 'prefill' && a.origin === 'PREFILL')) {   // a prefilled fact the record does not know is shown as such, with the override
    switch (f.type) {
      case 'text': input = <input id={id} className={ctl} maxLength={f.maxLength || 400} value={typeof value === 'string' ? value : ''} onChange={(e) => setVal(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={described} />; break;
      case 'longtext': input = <textarea id={id} className={ctl} rows={4} maxLength={f.maxLength || 4000} value={typeof value === 'string' ? value : ''} onChange={(e) => setVal(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={described} />; break;
      case 'date': input = <input id={id} type="date" className={ctl} value={typeof value === 'string' ? value : ''} onChange={(e) => setVal(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={described} />; break;
      case 'number': case 'money': input = <input id={id} inputMode="decimal" className={ctl} value={value ?? ''} onChange={(e) => setVal(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={described} />; break;
      case 'select': input = <select id={id} className={ctl} value={value || ''} onChange={(e) => (e.target.value ? setVal(e.target.value) : onChange(undefined))} aria-invalid={Boolean(error)} aria-describedby={described}>
        <option value="">—</option>{(f.options || []).map((o) => <option key={o.code} value={o.code}>{pick(o.label, lang)}</option>)}</select>; break;
      case 'boolean': input = <select id={id} className={ctl} value={value === true ? 'yes' : value === false ? 'no' : ''} onChange={(e) => (e.target.value ? setVal(e.target.value === 'yes') : onChange(undefined))} aria-describedby={described}>
        <option value="">—</option><option value="yes">{t('casedocs:field.yes', 'Oui')}</option><option value="no">{t('casedocs:field.no', 'Non')}</option></select>; break;
      case 'multiselect': case 'domains': {
        const opts = f.type === 'domains' ? domains.map((d) => ({ code: d.id, label: { fr: d.fr } })) : f.options || [];
        const cur = Array.isArray(value) ? value : [];
        input = <div id={id} role="group" aria-describedby={described} className="grid gap-1 sm:grid-cols-2">{opts.map((o) => <label key={o.code} className="flex items-center gap-2"><input type="checkbox" checked={cur.includes(o.code)} onChange={(e) => { const n = e.target.checked ? [...cur, o.code] : cur.filter((x) => x !== o.code); if (n.length) setVal(n); else onChange(undefined); }} />{pick(o.label, lang)}</label>)}</div>;
        break;
      }
      case 'checklist': {
        const cur = value && typeof value === 'object' ? value : {};
        const stLabel = { PROVIDED: t('casedocs:field.provided', 'Fournie'), MISSING: t('casedocs:field.missing', 'Manquante'), REQUESTED: t('casedocs:field.requested', 'Demandée'), NOT_APPLICABLE: t('casedocs:field.na', 'Sans objet') };
        input = <div id={id} role="group" aria-describedby={described} className="space-y-1">{(f.options || []).map((o) => <label key={o.code} className="grid gap-1 sm:grid-cols-2"><span>{pick(o.label, lang)}</span>
          <select className={ctl} value={cur[o.code] || ''} onChange={(e) => { const n = { ...cur }; if (e.target.value) n[o.code] = e.target.value; else delete n[o.code]; if (Object.keys(n).length) setVal(n); else onChange(undefined); }}>
            <option value="">—</option>{(f.states || []).map((s) => <option key={s} value={s}>{stLabel[s] || s}</option>)}</select></label>)}</div>;
        break;
      }
      case 'deadline_list': {
        const cur = Array.isArray(value) ? value : [];
        const upd = (i, k, val) => setVal(cur.map((x, j) => (j === i ? { ...x, [k]: val } : x)));
        input = <div id={id} role="group" aria-describedby={described} className="space-y-2">
          {cur.map((d, i) => <div key={i} className="grid gap-1 sm:grid-cols-4">
            <label><span className="sr-only">{t('casedocs:field.deadline_label', 'Intitulé')}</span><input className={ctl} placeholder={t('casedocs:field.deadline_label', 'Intitulé')} maxLength={200} value={d.label || ''} onChange={(e) => upd(i, 'label', e.target.value)} /></label>
            <label><span className="sr-only">{t('casedocs:field.deadline_date', 'Date')}</span><input type="date" className={ctl} value={d.date || ''} onChange={(e) => upd(i, 'date', e.target.value)} /></label>
            <label><span className="sr-only">{t('casedocs:field.deadline_kind', 'Nature')}</span><select className={ctl} value={d.kind || 'DEADLINE'} onChange={(e) => upd(i, 'kind', e.target.value)}>
              <option value="DEADLINE">{t('casedocs:field.kind_deadline', 'Échéance')}</option><option value="RENEWAL">{t('casedocs:field.kind_renewal', 'Renouvellement')}</option><option value="APPEAL">{t('casedocs:field.kind_appeal', 'Recours')}</option></select></label>
            <label><span className="sr-only">{t('casedocs:field.deadline_source', 'Fiche ADA (aide:… ou demarche:…)')}</span><input className={ctl} placeholder={t('casedocs:field.deadline_source', 'Fiche ADA (aide:… ou demarche:…)')} value={d.sourceRef || ''} onChange={(e) => upd(i, 'sourceRef', e.target.value || null)} /></label>
          </div>)}
          <Button type="button" size="sm" variant="outline" onClick={() => setVal([...cur, { label: '', date: '', kind: 'DEADLINE', sourceRef: null }])}>{t('casedocs:field.add_deadline', 'Ajouter une échéance')}</Button></div>;
        break;
      }
      case 'prefill': {
        if (a?.origin === 'OVERRIDE') input = <div className="space-y-1">
          <textarea id={id} className={ctl} rows={3} value={a.value || ''} onChange={(e) => onChange({ ...a, value: e.target.value })} aria-describedby={described} />
          <label className="block"><span className="block text-xs">{t('casedocs:field.override_reason', 'Pourquoi remplacer la donnée du dossier (obligatoire)')}</span><input className={ctl} maxLength={200} value={a.overrideReason || ''} onChange={(e) => onChange({ ...a, overrideReason: e.target.value })} /></label>
          <Button type="button" size="sm" variant="outline" onClick={() => onChange(undefined)}>{t('casedocs:field.back_to_record', 'Revenir à la donnée du dossier (à l’enregistrement)')}</Button></div>;
        else input = <div id={id} className="space-y-1">
          {Array.isArray(value) ? <ul className="list-disc ps-5">{value.map((l, i) => <li key={i}>{l}</li>)}</ul> : <p className="text-ada-ink-2">{t('casedocs:field.unknown_fact', 'Inconnu dans le dossier (rien n’est deviné).')}</p>}
          <Button type="button" size="sm" variant="outline" onClick={() => onChange({ state: 'VALUE', origin: 'OVERRIDE', value: Array.isArray(value) ? value.join('\n') : '', overrideReason: '' })}>{t('casedocs:field.override', 'Remplacer par une saisie manuelle')}</Button></div>;
        break;
      }
      default: input = null;
    }
  }
  return (
    <div className={`space-y-1 ${included ? '' : 'opacity-70'}`} data-testid={`field-${f.key}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="font-medium text-ada-ink">{label}{f.requirement === 'required' ? <span aria-hidden="true"> *</span> : null}{f.requirement === 'required' ? <span className="sr-only"> ({t('casedocs:field.required', 'obligatoire')})</span> : null}</label>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {f.type !== 'prefill' || a?.origin === 'OVERRIDE' ? <label className="flex items-center gap-1"><span>{t('casedocs:field.state', 'État')}</span>
            <select className="rounded border border-ada-line bg-ada-surface p-1" value={state} onChange={(e) => (e.target.value === 'VALUE' ? onChange(a?.state === 'VALUE' ? a : { state: 'VALUE', origin: 'MANUAL', value: '' }) : onChange({ state: e.target.value }))}>
              {Object.entries(L.states).map(([k, lab]) => <option key={k} value={k}>{lab}</option>)}</select></label> : null}
          <label className="flex items-center gap-1"><input type="checkbox" checked={included} onChange={onToggle} />{t('casedocs:field.include', 'Inclure dans le document')}</label>
        </div>
      </div>
      {f.help ? <p id={`${id}-help`} className="text-xs text-ada-ink-2">{pick(f.help, lang)}</p> : null}
      {prov ? <p className="text-xs text-ada-ink-2">{t('casedocs:field.provenance', 'Source : {{source}} · relevé le {{date}} · accès vérifié', { source: prov.source, date: formatDateTime(prov.snapshotAt) })}</p> : null}
      {input}
      {state !== 'VALUE' && a && !(f.type === 'prefill' && a.origin === 'PREFILL') ? <p className="text-ada-ink-2">{labelOf(L.states, state)}</p> : null}
      {error ? <p id={errId} role="alert" className="text-xs text-ada-danger">{labelOf(L.fieldErrors, error)}</p> : null}
    </div>
  );
}

function AiPanel({ v, body, run, busy, t, lang }) {
  const fields = (v.trame?.sections || []).flatMap((s) => s.fields).filter((f) => ['readable_summary', 'progress_summary'].includes(f.key));
  const [edit, setEdit] = useState({});
  if (!fields.length || v.mode !== 'sealed-row') return null;
  const pending = body?.aiSuggestions || [];
  return (
    <div className="space-y-2 rounded-md border border-ada-line bg-ada-surface p-2" data-testid="case-document-ai">
      <p className="font-medium text-ada-ink">{t('casedocs:ai.title', 'Aide à la formulation (facultative)')}</p>
      <p className="text-xs text-ada-ink-2">{t('casedocs:ai.intro', 'Un modèle d’IA local peut proposer une phrase à partir des seuls faits repris du dossier, si la personne l’a autorisé. Rien n’est repris sans votre relecture ; rien n’est envoyé.')}</p>
      {fields.map((f) => <Button key={f.key} size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'ai_suggest', field: f.key }, t('casedocs:ai.ready', 'Proposition prête : relisez-la avant de la reprendre.'))}>{t('casedocs:ai.ask', 'Proposer pour « {{field}} »', { field: pick(f.label, lang) })}</Button>)}
      {pending.map((s) => (
        <div key={s.id} className="space-y-1 rounded border border-ada-line p-2">
          <p className="text-xs font-semibold">{t('casedocs:ai.pending', 'Proposition d’une IA locale — non relue')}</p>
          <label className="block"><span className="sr-only">{t('casedocs:ai.edit', 'Texte proposé (modifiable)')}</span><textarea className={ctl} rows={3} value={edit[s.id] ?? s.text} onChange={(e) => setEdit({ ...edit, [s.id]: e.target.value })} /></label>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => run({ action: 'ai_decide', decision: 'adopt', suggestionId: s.id, text: edit[s.id] ?? s.text }, t('casedocs:ai.adopted', 'Texte relu et repris.'))}>{t('casedocs:ai.adopt', 'J’ai relu : reprendre ce texte')}</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'ai_decide', decision: 'discard', suggestionId: s.id }, t('casedocs:ai.discarded', 'Proposition écartée.'))}>{t('casedocs:ai.discard', 'Écarter')}</Button>
          </div>
        </div>))}
    </div>
  );
}

function FinalActions({ v, run, busy, L, t, policy, shares, reqs }) {
  const ver = v.version;
  const [share, setShare] = useState({ purposeCode: 'FOR_INFORMATION', expiresInDays: 90 });
  const [ack, setAck] = useState({ intent: policy.intents[0] || '', citizen: true, pro: false, expiresInDays: 30 });
  const [paper, setPaper] = useState({ signerKind: 'CITIZEN', signedOn: '', file: null });
  const [reason, setReason] = useState({ withdraw: 'ERROR_IN_CONTENT', amend: 'FACTUAL_CORRECTION', cancel: 'NO_LONGER_NEEDED' });
  const liveShare = shares.find((s) => ['PENDING', 'ACKNOWLEDGED'].includes(s.status));
  const events = useMemo(() => v.ackEvents || [], [v]);
  const opened = (id) => events.some((e) => e.requestId === id && e.kind === 'VIEWED');
  const sendPaper = async (e) => {
    e.preventDefault();
    let scanBase64; let scanMime;
    if (paper.file) { scanMime = paper.file.type; scanBase64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.readAsDataURL(paper.file); }); }
    await run({ action: 'paper', signerKind: paper.signerKind, intent: ack.intent || 'AGREE_CONTENT', signedOn: paper.signedOn, scanBase64, scanMime }, t('casedocs:paper.done', 'Signature papier enregistrée comme telle. Gardez l’original.'));
  };
  return (
    <div className="space-y-3">
      {ver.audience === 'CITIZEN' ? (
        <div className="space-y-2 rounded-md border border-ada-line bg-ada-surface p-2" data-testid="case-document-share">
          <h4 className="font-semibold text-ada-ink">{t('casedocs:share.title', 'Transmettre à la personne (Mon Espace)')}</h4>
          {shares.map((s) => <p key={s.id}>{labelOf(L.purposes, (s.textVersion || '').split('.')[2])} · {labelOf(L.shareStatuses, s.status)}{opened(s.id) ? ` · ${t('casedocs:share.opened', 'ouvert par la personne')}` : ''} · {t('casedocs:share.until', 'jusqu’au {{date}}', { date: formatDate(s.expiresAt) })}</p>)}
          {liveShare ? <>
            <p className="text-xs text-ada-ink-2">{t('casedocs:share.withdraw_note', 'Retirer le partage ferme l’accès dans Mon Espace ; une copie déjà téléchargée par la personne ne peut pas être reprise.')}</p>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'withdraw_share', reasonCode: reason.cancel }, t('casedocs:share.withdrawn_done', 'Partage retiré.'))}>{t('casedocs:share.withdraw', 'Retirer le partage')}</Button></>
            : <div className="grid gap-2 sm:grid-cols-3">
              <label className="space-y-1"><span className="block text-xs">{t('casedocs:share.purpose', 'Objet')}</span><select className={ctl} value={share.purposeCode} onChange={(e) => setShare({ ...share, purposeCode: e.target.value })}>{SHARE_PURPOSES.map((p) => <option key={p} value={p}>{labelOf(L.purposes, p)}</option>)}</select></label>
              <label className="space-y-1"><span className="block text-xs">{t('casedocs:share.days', 'Disponible pendant (jours)')}</span><input type="number" min={1} max={365} className={ctl} value={share.expiresInDays} onChange={(e) => setShare({ ...share, expiresInDays: Number(e.target.value) })} /></label>
              <div className="flex items-end"><Button size="sm" disabled={busy} onClick={() => run({ action: 'share', ...share }, t('casedocs:share.done', 'Document transmis dans l’espace de la personne.'))} data-testid="case-document-share-submit">{t('casedocs:share.submit', 'Transmettre cette version')}</Button></div>
            </div>}
        </div>) : <p className="text-ada-ink-2">{t('casedocs:share.internal', 'Document interne : il ne se transmet pas à la personne. Un partenaire ne le reçoit que par une orientation, avec l’accord de la personne.')}</p>}
      {policy.intents.length ? (
        <div className="space-y-2 rounded-md border border-ada-line bg-ada-surface p-2" data-testid="case-document-ack">
          <h4 className="font-semibold text-ada-ink">{t('casedocs:ack.title', 'Accusé ou accord')}</h4>
          <p className="text-xs text-ada-ink-2">{labelOf(L.legal, policy.legal)}</p>
          {reqs.map((r) => <p key={r.id}>{labelOf(L.signers, r.signerKind)} · {labelOf(L.intents, r.intent)} · {labelOf(L.requestStatuses, r.status)} · {labelOf(L.evidence, r.evidenceLevel)}{r.decidedAt ? ` · ${formatDateTime(r.decidedAt)}` : ''}</p>)}
          {reqs.filter((r) => r.mine && r.signerKind === 'PROFESSIONAL' && r.status === 'PENDING').map((r) => <ProSignerAnswer key={`signer-${r.id}`} request={r} run={run} busy={busy} L={L} t={t} />)}
          {reqs.some((r) => r.status === 'PENDING') ? <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'remind' }, (out) => (out?.reminded   // R11-H (AUD-208): no « Rappel envoyé » when the 72-hour throttle sent nothing
              ? t('casedocs:ack.reminded', 'Rappel envoyé dans l’espace de la personne (au plus un tous les 3 jours).')
              : t('casedocs:ack.not_reminded', 'Aucun rappel envoyé : la personne a déjà été relancée il y a moins de 3 jours (ou aucune demande n’est en attente).')))}>{t('casedocs:ack.remind', 'Relancer')}</Button>
            <label className="flex items-center gap-1 text-xs"><span>{t('casedocs:ack.cancel_reason', 'Motif')}</span><select className="rounded border border-ada-line bg-ada-surface p-1" value={reason.cancel} onChange={(e) => setReason({ ...reason, cancel: e.target.value })}>{CANCEL_REASONS.map((c) => <option key={c} value={c}>{labelOf(L.cancelReasons, c)}</option>)}</select></label>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'cancel_requests', reasonCode: reason.cancel }, t('casedocs:ack.cancelled', 'Demande annulée.'))}>{t('casedocs:ack.cancel', 'Annuler la demande')}</Button></div>
            : <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1"><span className="block text-xs">{t('casedocs:ack.intent', 'Ce qui est demandé')}</span><select className={ctl} value={ack.intent} onChange={(e) => setAck({ ...ack, intent: e.target.value })}>{policy.intents.map((i) => <option key={i} value={i}>{labelOf(L.intents, i)}</option>)}</select></label>
              <fieldset className="space-y-1"><legend className="text-xs">{t('casedocs:ack.signers', 'Qui répond')}</legend>
                <label className="flex items-center gap-1"><input type="checkbox" checked={ack.citizen} disabled={ver.audience !== 'CITIZEN'} onChange={(e) => setAck({ ...ack, citizen: e.target.checked })} />{L.signers.CITIZEN}</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={ack.pro} onChange={(e) => setAck({ ...ack, pro: e.target.checked })} />{t('casedocs:ack.me', 'Moi, pour la structure')}</label></fieldset>
              <div className="sm:col-span-2"><Button size="sm" disabled={busy || !ack.intent} onClick={() => run({ action: 'request_ack', intent: ack.intent, expiresInDays: ack.expiresInDays, signers: [...(ack.citizen && ver.audience === 'CITIZEN' ? [{ kind: 'CITIZEN' }] : []), ...(ack.pro ? [{ kind: 'PROFESSIONAL' }] : [])] },
                t('casedocs:ack.requested', 'Demande créée : la personne la verra dans son espace.'))} data-testid="case-document-ack-submit">{t('casedocs:ack.submit', 'Demander la réponse')}</Button></div>
            </div>}
          <form onSubmit={sendPaper} className="grid gap-2 border-t border-ada-line pt-2 sm:grid-cols-3" data-testid="case-document-paper">
            <p className="text-xs text-ada-ink-2 sm:col-span-3">{t('casedocs:paper.intro', 'Alternative : signature manuscrite sur papier. Elle est enregistrée comme telle, avec sa date ; une copie numérisée est facultative et vérifiée par un second membre.')}</p>
            <label className="space-y-1"><span className="block text-xs">{t('casedocs:paper.who', 'Signataire')}</span><select className={ctl} value={paper.signerKind} onChange={(e) => setPaper({ ...paper, signerKind: e.target.value })}>{['CITIZEN', 'PROFESSIONAL', 'REPRESENTATIVE'].map((k) => <option key={k} value={k}>{labelOf(L.signers, k)}</option>)}</select></label>
            <label className="space-y-1"><span className="block text-xs">{t('casedocs:paper.date', 'Signé le')}</span><input type="date" required className={ctl} value={paper.signedOn} onChange={(e) => setPaper({ ...paper, signedOn: e.target.value })} /></label>
            <label className="space-y-1"><span className="block text-xs">{t('casedocs:paper.scan', 'Copie (PDF, PNG ou JPEG, facultatif)')}</span><input type="file" accept="application/pdf,image/png,image/jpeg" className="text-xs" onChange={(e) => setPaper({ ...paper, file: e.target.files?.[0] || null })} /></label>
            <div className="sm:col-span-3"><Button type="submit" size="sm" variant="outline" disabled={busy}>{t('casedocs:paper.submit', 'Enregistrer la signature papier')}</Button></div>
          </form>
          {reqs.filter((r) => r.evidenceLevel === 'PAPER_RECORDED').map((r) => <Button key={r.id} size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'paper_verify', requestId: r.id }, t('casedocs:paper.checked_done', 'Copie vérifiée sur l’original.'))}>{t('casedocs:paper.verify', 'J’ai vérifié la copie sur l’original')}</Button>)}
        </div>) : null}
      <div className="flex flex-wrap items-end gap-2 rounded-md border border-ada-line bg-ada-surface p-2">
        <label className="space-y-1"><span className="block text-xs">{t('casedocs:amend.reason', 'Motif de la nouvelle version')}</span><select className={ctl} value={reason.amend} onChange={(e) => setReason({ ...reason, amend: e.target.value })}>{AMEND_REASONS.map((r) => <option key={r} value={r}>{labelOf(L.amendReasons, r)}</option>)}</select></label>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run({ action: 'amend', reasonCode: reason.amend }, t('casedocs:amend.done', 'Nouvelle version créée (brouillon). La version finalisée reste inchangée.'))}>{t('casedocs:amend.submit', 'Créer une nouvelle version')}</Button>
        <label className="space-y-1"><span className="block text-xs">{t('casedocs:withdraw.reason', 'Motif du retrait')}</span><select className={ctl} value={reason.withdraw} onChange={(e) => setReason({ ...reason, withdraw: e.target.value })}>{WITHDRAW_REASONS.map((r) => <option key={r} value={r}>{labelOf(L.withdrawReasons, r)}</option>)}</select></label>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => window.confirm(t('casedocs:withdraw.confirm', 'Retirer ce document ? Il reste conservé (ce n’est pas une suppression) ; les partages et demandes en cours sont fermés.')) && run({ action: 'withdraw', reasonCode: reason.withdraw }, t('casedocs:withdraw.done', 'Document retiré.'))}>{t('casedocs:withdraw.submit', 'Retirer le document')}</Button>
      </div>
    </div>
  );
}

/**
 * R11-H (AUD-221) — the professional as a SIGNER: open the request (each opening is evidence of the review), read the commitment sentence, then confirm
 * (ack_give, bound to the nonce and the document's SHA-256) or decline with a coded reason (ack_decline). The server enforces MFA when required.
 */
export function ProSignerAnswer({ request, run, busy, L, t }) {
  const [open, setOpen] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState('NO_REASON_GIVEN');
  const read = () => run({ action: 'ack_open', requestId: request.id }, t('casedocs:signer.opened', 'Demande ouverte : lisez la phrase d’engagement avant de répondre.'), (out) => { setOpen(out); setConfirm(false); });
  return (
    <div className="space-y-2 rounded-md border border-ada-line-strong bg-ada-sunken p-2" data-testid="case-document-signer">
      <p className="font-medium text-ada-ink">{t('casedocs:signer.title', 'Votre réponse est demandée, pour la structure')}</p>
      {!open ? <Button size="sm" disabled={busy} onClick={read} data-testid="signer-open">{t('casedocs:signer.open', 'Lire et répondre')}</Button> : (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run({ action: 'ack_give', requestId: request.id, nonce: open.nonce, contentSha256: open.document?.contentSha256, confirm }, t('casedocs:signer.done', 'Votre réponse est enregistrée.')); }}>
          <label className="flex items-start gap-2" lang={open.statement?.language} dir={open.statement?.language === 'ar' ? 'rtl' : 'ltr'}>
            <input type="checkbox" className="mt-1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} required data-testid="signer-confirm" />
            <span>{open.statement?.statement}</span></label>
          {open.statement?.notice ? <p className="text-xs text-ada-ink-2" lang={open.statement?.language}>{open.statement.notice}</p> : null}
          <div className="flex flex-wrap items-end gap-2">
            <Button type="submit" size="sm" disabled={busy || !confirm || !open.nonce} data-testid="signer-give">{t('casedocs:signer.confirm', 'Confirmer')}</Button>
            <label className="space-y-1"><span className="block text-xs">{t('casedocs:signer.decline_reason', 'Ou refuser, motif')}</span>
              <select className={ctl} value={reason} onChange={(e) => setReason(e.target.value)}>{DECLINE_REASONS.map((x) => <option key={x} value={x}>{labelOf(L.declineReasons, x)}</option>)}</select></label>
            <Button type="button" size="sm" variant="outline" disabled={busy} data-testid="signer-decline" onClick={() => run({ action: 'ack_decline', requestId: request.id, reasonCode: reason }, t('casedocs:signer.declined', 'Votre refus est enregistré.'))}>{t('casedocs:signer.decline', 'Refuser')}</Button>
          </div>
        </form>)}
    </div>
  );
}
