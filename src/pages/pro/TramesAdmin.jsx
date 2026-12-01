// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure } from '@/lib/degradedState';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT, useLanguage } from '@/i18n';
import { labelOf, useCaseDocumentLabels } from '@/lib/caseDocumentLabels';

/**
 * R11 phase C — the trames of the structure (directive 01 §5): every member previews them; an administrator activates the approved ones, asks for an internal
 * review before finalisation, and duplicates a NON-SENSITIVE trame into a variant (name, optional fields hidden, fields made required). A trame awaiting expert
 * validation can never be activated; a sensitive one (professional analysis, amounts, internal notes) cannot be duplicated without ADA’s review. Documents
 * keep the exact trame version they were written with.
 */
const pick = (i18n, lang) => (i18n && typeof i18n === 'object' ? i18n[lang] || i18n.fr || '' : String(i18n || ''));

export default function TramesAdmin() {
  const { t } = useT('casedocs');
  const L = useCaseDocumentLabels();
  const lang = useLanguage().code;
  const [data, setData] = useState(null); const [error, setError] = useState(''); const [closed, setClosed] = useState(null); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(''); const [dup, setDup] = useState(null);
  const load = useCallback(async () => {
    try { setData(await proRdvRequest('/api/pro/case-documents', { query: { view: 'trames' } })); setError(''); }
    catch (e) {
      // R11-H (AUD-228): a closed function is the neutral « pas encore ouvert », not a red error
      const f = classifyFailure(e); if (f.kind === 'NOT_OPEN') { setClosed(f); return; }
      setError(e?.payload?.message || t('casedocs:trames.failed', 'Les trames n’ont pas pu être chargées.'));
    }
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  const op = async (body, ok) => {
    setBusy(true); setMsg('');
    try { setData({ ...data, ...(await proRdvRequest('/api/pro/case-documents', { method: 'POST', body: { action: 'trames_admin', ...body } })) }); setMsg(ok); setDup(null); }
    catch (e) { setMsg(e?.payload?.message || t('casedocs:common.failed', 'Action impossible.')); }
    finally { setBusy(false); }
  };
  if (closed) return <div className="m-4"><DegradedNotice failure={closed} what={t('casedocs:trames.what', 'les trames')} testId="trames-not-open" /></div>;
  if (error) return <p role="alert" className="m-4 rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{error}</p>;
  if (!data) return <p role="status" className="m-4 text-ada-ink-2">{t('casedocs:common.loading', 'Chargement…')}</p>;
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4" data-testid="trames-admin">
      <h1 className="text-2xl font-bold text-ada-ink">{t('casedocs:trames.title', 'Trames de suivi')}</h1>
      <p className="text-ada-ink-2">{t('casedocs:trames.intro', 'Modèles de documents d’ADA, relus par l’équipe éditoriale. Ce ne sont ni des formulaires officiels ni des échelles d’évaluation réglementaires. Les documents gardent la version de trame avec laquelle ils ont été écrits.')}</p>
      {!data.admin ? <p className="text-ada-ink-2">{t('casedocs:trames.read_only', 'Seuls les responsables de la structure modifient ces réglages.')}</p> : null}
      <div aria-live="polite">{msg ? <p role="status" className="rounded-md border border-ada-line bg-ada-sunken p-2">{msg}</p> : null}</div>
      <ul className="space-y-2">
        {data.trames.map((x) => (
          <li key={x.key} className="space-y-1 rounded-md border border-ada-line bg-ada-surface p-3 text-sm" data-testid="trame-row">
            <p className="font-semibold text-ada-ink">{pick(x.label, lang)} <span className="font-normal text-ada-ink-2">· {labelOf(L.types, x.documentType)} · v{x.version}{x.kind === 'VARIANT' ? ` · ${t('casedocs:trames.variant', 'variante de la structure')}` : ''}</span></p>
            <p className="text-ada-ink-2">{x.reviewState === 'APPROVED' ? (x.active ? t('casedocs:trames.active', 'Activée') : t('casedocs:trames.inactive', 'Désactivée')) : t('casedocs:trames.draft', 'Projet en attente de validation par un expert : non utilisable')}
              {x.sensitive ? ` · ${t('casedocs:trames.sensitive', 'contient des champs sensibles')}` : ''}{x.reviewRequired ? ` · ${t('casedocs:trames.review_required', 'relecture obligatoire avant finalisation')}` : ''}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setPreview(preview === x.key ? '' : x.key)} aria-expanded={preview === x.key}>{t('casedocs:trames.preview', 'Aperçu')}</Button>
              {data.admin && x.activatable ? <Button size="sm" variant="outline" disabled={busy} onClick={() => op({ op: x.active ? 'deactivate' : 'activate', key: x.key }, t('casedocs:trames.saved', 'Réglage enregistré.'))}>{x.active ? t('casedocs:trames.deactivate', 'Désactiver') : t('casedocs:trames.activate', 'Activer')}</Button> : null}
              {data.admin && x.activatable ? <Button size="sm" variant="outline" disabled={busy} onClick={() => op({ op: 'review_required', key: x.key, value: !x.reviewRequired }, t('casedocs:trames.saved', 'Réglage enregistré.'))}>{x.reviewRequired ? t('casedocs:trames.review_off', 'Ne plus exiger de relecture') : t('casedocs:trames.review_on', 'Exiger une relecture')}</Button> : null}
              {data.admin && x.duplicable ? <Button size="sm" variant="outline" disabled={busy} onClick={() => setDup({ key: x.key, label: `${pick(x.label, 'fr')} — ${t('casedocs:trames.copy', 'variante')}`, hidden: [], required: [] })}>{t('casedocs:trames.duplicate', 'Dupliquer')}</Button> : null}
              {data.admin && x.kind === 'VARIANT' ? <Button size="sm" variant="outline" disabled={busy} onClick={() => op({ op: 'retire_variant', key: x.key }, t('casedocs:trames.retired', 'Variante retirée (les documents existants la gardent).'))}>{t('casedocs:trames.retire', 'Retirer la variante')}</Button> : null}
            </div>
            {preview === x.key ? (
              <div className="space-y-1 rounded border border-ada-line p-2">
                {x.sections.map((s) => <div key={s.key}><p className="font-medium">{pick(s.label, lang)}</p>
                  <ul className="list-disc ps-5">{s.fields.map((f) => <li key={f.key}>{pick(f.label, lang)}{f.requirement === 'required' ? ` (${t('casedocs:field.required', 'obligatoire')})` : ''}{f.type === 'prefill' ? ` — ${t('casedocs:trames.prefilled', 'prérempli depuis le dossier')}` : ''}{f.internalOnly ? ` — ${t('casedocs:trames.internal_only', 'interne uniquement')}` : ''}</li>)}</ul></div>)}
              </div>) : null}
            {dup?.key === x.key ? (
              <form className="space-y-2 rounded border border-ada-line p-2" onSubmit={(e) => { e.preventDefault(); op({ op: 'duplicate', key: x.key, label: dup.label, hidden: dup.hidden, required: dup.required }, t('casedocs:trames.duplicated', 'Variante créée et activée.')); }}>
                <label className="block"><span className="block text-xs">{t('casedocs:trames.variant_name', 'Nom de la variante')}</span><input className="w-full rounded border border-ada-line p-1" maxLength={120} required value={dup.label} onChange={(e) => setDup({ ...dup, label: e.target.value })} /></label>
                <fieldset><legend className="text-xs">{t('casedocs:trames.hide', 'Champs facultatifs à masquer')}</legend>
                  {x.sections.flatMap((s) => s.fields).filter((f) => f.requirement === 'optional').map((f) => <label key={f.key} className="me-3 inline-flex items-center gap-1"><input type="checkbox" checked={dup.hidden.includes(f.key)} onChange={(e) => setDup({ ...dup, hidden: e.target.checked ? [...dup.hidden, f.key] : dup.hidden.filter((k) => k !== f.key) })} />{pick(f.label, lang)}</label>)}</fieldset>
                <Button type="submit" size="sm" disabled={busy}>{t('casedocs:trames.create_variant', 'Créer la variante')}</Button>
              </form>) : null}
          </li>))}
      </ul>
      <Link className="underline" to="/pro/dossiers/documents">{t('casedocs:trames.back', 'Retour aux documents')}</Link>
    </div>
  );
}
