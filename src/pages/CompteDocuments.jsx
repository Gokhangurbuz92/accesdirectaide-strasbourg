// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SEO from '@/components/SEO';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure } from '@/lib/degradedState';
import { Button } from '@/components/ui/button';
import { citizenApi } from '@/lib/citizenApi';
import { useT, formatDate, formatDateTime } from '@/i18n';
import { downloadText, labelOf, sha256Hex, useCaseDocumentLabels } from '@/lib/caseDocumentLabels';
import { DECLINE_REASONS } from '@/lib/caseDocumentPolicy';
import { canonicalJson, renderHtml, safeFileName } from '@/lib/caseDocumentRender';
import { getDocumentBody } from '@/lib/caseDocumentsHds';
import { putNarrative } from '@/lib/caseworkNarrative';
import CaseDocumentView from '@/components/casework/CaseDocumentView';

/**
 * R11 phase C — « Documents de mes accompagnements » (/compte/documents-accompagnement). What an organisation transmitted to me, and what it asks me to
 * confirm: I read the exact version first, I can download it and check its fingerprint, then I answer — confirm (after a recent sign-in), refuse (with
 * or without a reason), ask a question or a correction. My answer is recorded with the server's time: it is not a certified electronic signature, and I
 * can always sign on paper instead. Refusing changes nothing for my other rights, appointments and procedures. Only in my own session.
 */
export default function CompteDocuments() {
  const { t } = useT('casedocs');
  const L = useCaseDocumentLabels();
  const [state, setState] = useState({ loading: true, error: '', auth: false, items: [], narrative: 'sealed-row' });
  const [open, setOpen] = useState(null); const [msg, setMsg] = useState(''); const [problem, setProblem] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const out = await citizenApi.caseDocuments(); setState({ loading: false, error: '', auth: false, items: out.items || [], narrative: out.narrative }); }
    catch (err) {
      // R11-H (AUD-228): a closed function is the neutral « pas encore ouvert », never a red error with « Réessayer »
      const f = classifyFailure(err); if (f.kind === 'NOT_OPEN') { setState({ loading: false, error: '', auth: false, items: [], narrative: 'sealed-row', closed: f }); return; }
      setState({ loading: false, error: err.status === 401 ? t('casedocs:citizen.login', 'Connectez-vous pour voir vos documents.') : (err.message || t('casedocs:citizen.failed', 'Vos documents n’ont pas pu être chargés.')), auth: err.status === 401, items: [], narrative: 'sealed-row' }); }
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  const read = async (item) => {
    setBusy(true); setMsg(''); setProblem('');
    try {
      const out = await citizenApi.caseDocumentAction({ action: 'open', requestId: item.id });
      let body = out.body;
      if (!body && out.mode === 'hds') body = (await getDocumentBody({ side: 'citizen', caseId: item.caseId, versionId: item.versionId }))?.body || null;
      setOpen({ item, ...out, body, confirm: false, reason: 'NO_REASON_GIVEN', comment: '', commentKind: 'QUESTION', verified: null, reauth: false });
    } catch (err) { setProblem(err.message || t('casedocs:common.failed', 'Action impossible.')); }
    finally { setBusy(false); }
  };
  const act = async (body, ok) => {
    setBusy(true); setMsg(''); setProblem('');
    try { const out = await citizenApi.caseDocumentAction({ requestId: open.item.id, ...body }); setMsg(ok); await load(); return out; }
    catch (err) {
      if (err.code === 'REAUTH_REQUIRED') setOpen((o) => ({ ...o, reauth: true }));
      setProblem(err.message || t('casedocs:common.failed', 'Action impossible.')); return null;
    } finally { setBusy(false); }
  };
  const download = async (format) => {
    try {
      let file;
      if (state.narrative === 'hds') file = { fileName: safeFileName(open.document.documentType, open.document.versionNumber, format), mime: format === 'json' ? 'application/json' : 'text/html', content: format === 'json' ? canonicalJson(open.body) : renderHtml(open.body, { sha256: open.document.contentSha256 }) };
      else file = await citizenApi.caseDocumentAction({ action: 'download', requestId: open.item.id, format });
      downloadText(file.fileName, file.mime, file.content);
      if (format === 'json') setOpen((o) => ({ ...o, lastJson: file.content }));
    } catch (err) { setProblem(err.message || t('casedocs:common.failed', 'Action impossible.')); }
  };
  const verify = async () => {
    const text = open.lastJson || canonicalJson(open.body);
    setOpen((o) => ({ ...o, verified: null }));
    const h = await sha256Hex(text);
    setOpen((o) => ({ ...o, verified: h === open.document.contentSha256 }));
  };
  const FRAME = 'container mx-auto max-w-3xl space-y-4 px-4 py-8';
  if (state.loading) return <div className={FRAME} role="status">{t('casedocs:common.loading', 'Chargement…')}</div>;
  const pending = open && open.request.status === 'PENDING';
  return (
    <div className={FRAME} data-testid="compte-documents">
      <SEO title={t('casedocs:citizen.title', 'Documents de mes accompagnements')} noindex />
      <h1 className="text-2xl font-bold text-ada-ink">{t('casedocs:citizen.title', 'Documents de mes accompagnements')}</h1>
      <p className="text-ada-ink-2">{t('casedocs:citizen.intro', 'Les documents qu’une structure vous a transmis, et les réponses qu’elle vous demande. Lisez toujours le document avant de répondre. Vous pouvez refuser, poser une question ou signer sur papier : cela ne change rien à vos autres droits, rendez-vous et démarches.')}</p>
      {state.error ? (state.auth
        ? <p className="rounded-md border border-ada-line bg-ada-sunken p-3 text-ada-ink">{state.error} <Link className="underline" to="/auth/login?next=/compte/documents-accompagnement">{t('casedocs:citizen.sign_in', 'Se connecter')}</Link></p>
        : <p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{state.error} <Button size="sm" variant="outline" onClick={load}>{t('casedocs:common.retry', 'Réessayer')}</Button></p>) : null}
      <div aria-live="polite">{msg ? <p role="status" className="rounded-md border border-ada-line bg-ada-sunken p-3 text-ada-ink">{msg}</p> : null}{problem ? <p role="alert" className="text-ada-danger">{problem}</p> : null}</div>
      {state.closed ? <DegradedNotice failure={state.closed} audience="citizen" what={t('casedocs:citizen.what', 'vos documents d’accompagnement')} testId="documents-not-open" /> : null}
      {!state.error && !state.closed && !state.items.length ? <p className="text-ada-ink-2">{t('casedocs:citizen.none', 'Aucun document pour l’instant.')}</p> : null}
      <ul className="space-y-3">
        {state.items.map((it) => (
          <li key={it.id} className="space-y-1 rounded-md border border-ada-line bg-ada-surface p-3" data-testid="citizen-document">
            <p className="font-semibold text-ada-ink">{labelOf(L.types, it.documentType)} · {it.structureName} · v{it.versionNumber}</p>
            <p className="text-sm text-ada-ink-2">{it.kind === 'SHARE' ? `${labelOf(L.purposes, it.purpose)} · ${labelOf(L.shareStatuses, it.status)}` : `${labelOf(L.intents, it.intent)} · ${labelOf(L.requestStatuses, it.status)}`}
              {it.status === 'PENDING' ? ` · ${t('casedocs:citizen.until', 'jusqu’au {{date}}', { date: formatDate(it.expiresAt) })}` : ''}{it.decidedAt ? ` · ${formatDateTime(it.decidedAt)}` : ''}</p>
            {it.superseded ? <p className="text-sm text-ada-ink-2">{t('casedocs:citizen.superseded', 'Une version plus récente de ce document existe.')}</p> : null}
            {it.withdrawn ? <p className="text-sm text-ada-ink-2">{t('casedocs:citizen.withdrawn', 'La structure a retiré ce document ou cette demande : il n’est plus consultable ici. Une copie que vous avez déjà téléchargée reste la vôtre.')}</p> : null}
            {it.canOpen ? <Button size="sm" variant={open?.item.id === it.id ? 'default' : 'outline'} disabled={busy} onClick={() => read(it)} data-testid="citizen-document-open">{t('casedocs:citizen.read', 'Lire le document')}</Button> : null}
          </li>))}
      </ul>
      {open ? (
        <section aria-labelledby="doc-open-title" className="space-y-3 rounded-md border border-ada-line bg-ada-sunken p-3" data-testid="citizen-document-reader">
          <h2 id="doc-open-title" className="text-xl font-semibold text-ada-ink">{labelOf(L.types, open.document.documentType)} · v{open.document.versionNumber}</h2>
          <CaseDocumentView body={open.body} sha256={open.document.contentSha256} headingLevel={3} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => download('html')}>{t('casedocs:citizen.download_html', 'Télécharger (page lisible)')}</Button>
            <Button size="sm" variant="outline" onClick={() => download('json')}>{t('casedocs:citizen.download_json', 'Télécharger le fichier exact')}</Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}>{t('casedocs:citizen.print', 'Imprimer')}</Button>
            <Button size="sm" variant="outline" onClick={verify}>{t('casedocs:citizen.verify', 'Vérifier l’empreinte')}</Button>
          </div>
          {open.verified !== null ? <p role="status" className="text-sm">{open.verified ? t('casedocs:citizen.verified_ok', 'L’empreinte correspond : c’est bien la version qui vous est demandée.') : t('casedocs:citizen.verified_ko', 'L’empreinte ne correspond pas : ne répondez pas et contactez la structure.')}</p> : null}
          {pending ? (
            <form className="space-y-2 rounded-md border border-ada-line bg-ada-surface p-3" onSubmit={async (e) => {
              e.preventDefault();
              const out = await act({ action: 'acknowledge', nonce: open.nonce, contentSha256: open.document.contentSha256, confirm: open.confirm }, t('casedocs:citizen.done', 'Votre réponse est enregistrée.'));
              if (out?.receipt) setOpen((o) => ({ ...o, request: { ...o.request, status: 'ACKNOWLEDGED' }, receipt: out.receipt }));
            }}>
              <h3 className="font-semibold text-ada-ink">{t('casedocs:citizen.answer', 'Votre réponse')}</h3>
              <label className="flex items-start gap-2" lang={open.statement?.language} dir={open.statement?.language === 'ar' ? 'rtl' : 'ltr'}>
                <input type="checkbox" className="mt-1" checked={open.confirm} onChange={(e) => setOpen({ ...open, confirm: e.target.checked })} required data-testid="citizen-ack-confirm" />
                <span>{open.statement?.statement}</span></label>
              <p className="text-sm text-ada-ink-2" lang={open.statement?.language}>{open.statement?.notice}</p>
              {open.reauth ? <p role="alert" className="text-sm">{t('casedocs:citizen.reauth', 'Pour confirmer, reconnectez-vous (connexion de moins de {{n}} minutes). Si c’est difficile, demandez à la structure une signature sur papier.', { n: open.reauthMinutes })} <Link className="underline" to="/auth/login?next=/compte/documents-accompagnement">{t('casedocs:citizen.sign_in_again', 'Se reconnecter')}</Link></p> : null}
              <Button type="submit" disabled={busy || !open.confirm} data-testid="citizen-ack-submit">{t('casedocs:citizen.confirm', 'Confirmer')}</Button>
            </form>) : null}
          {open.receipt ? <p role="status" className="rounded-md border border-ada-line bg-ada-surface p-2 text-sm" data-testid="citizen-ack-receipt">{t('casedocs:citizen.receipt', 'Réponse enregistrée le {{date}} (heure du serveur). Ce n’est pas une signature électronique certifiée.', { date: formatDateTime(open.receipt.decidedAt) })}</p> : null}
          {pending ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className="space-y-1 text-sm"><span className="block">{t('casedocs:citizen.decline_reason', 'Si vous refusez, pourquoi ? (facultatif)')}</span>
                <select className="rounded-md border border-ada-line bg-ada-surface p-1.5" value={open.reason} onChange={(e) => setOpen({ ...open, reason: e.target.value })}>{DECLINE_REASONS.map((r) => <option key={r} value={r}>{labelOf(L.declineReasons, r)}</option>)}</select></label>
              <Button size="sm" variant="outline" disabled={busy} onClick={async () => { if (await act({ action: 'decline', reasonCode: open.reason }, t('casedocs:citizen.declined', 'Votre refus est enregistré. Il ne vaut ni abandon de l’accompagnement ni renoncement à vos droits.'))) setOpen(null); }}>{t('casedocs:citizen.decline', 'Refuser')}</Button>
            </div>) : null}
          <form className="space-y-2" onSubmit={async (e) => {
            e.preventDefault();
            const text = open.comment;
            const out = await act({ action: 'comment', kind: open.commentKind, text: state.narrative === 'hds' ? '' : text }, t('casedocs:citizen.commented', 'Votre message est transmis à la structure.'));
            if (out?.narrativeRef && text) await putNarrative({ side: 'citizen', caseId: open.item.caseId, ref: out.narrativeRef, visibility: 'CITIZEN', body: text }).catch(() => {});
            if (out) setOpen((o) => ({ ...o, comment: '' }));
          }}>
            <fieldset className="flex flex-wrap gap-3 text-sm"><legend className="font-medium text-ada-ink">{t('casedocs:citizen.message', 'Une question ou une correction ?')}</legend>
              <label className="flex items-center gap-1"><input type="radio" name="ck" checked={open.commentKind === 'QUESTION'} onChange={() => setOpen({ ...open, commentKind: 'QUESTION' })} />{t('casedocs:citizen.question', 'Poser une question')}</label>
              <label className="flex items-center gap-1"><input type="radio" name="ck" checked={open.commentKind === 'CORRECTION'} onChange={() => setOpen({ ...open, commentKind: 'CORRECTION' })} />{t('casedocs:citizen.correction', 'Demander une correction')}</label></fieldset>
            <label className="block"><span className="sr-only">{t('casedocs:citizen.message_text', 'Votre message')}</span><textarea className="w-full rounded-md border border-ada-line bg-ada-surface p-2" rows={3} maxLength={2000} value={open.comment} onChange={(e) => setOpen({ ...open, comment: e.target.value })} required /></label>
            <Button type="submit" size="sm" variant="outline" disabled={busy}>{t('casedocs:citizen.send', 'Envoyer à la structure')}</Button>
          </form>
        </section>) : null}
      <p><Link className="underline" to="/compte/accompagnements">{t('casedocs:citizen.back', 'Mes accompagnements')}</Link></p>
    </div>
  );
}
