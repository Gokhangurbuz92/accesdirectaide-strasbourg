// @ts-nocheck
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure } from '@/lib/degradedState';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT } from '@/i18n';
import { getDocumentBody } from '@/lib/caseDocumentsHds';
import CaseDocumentView from '@/components/casework/CaseDocumentView';

/**
 * R11 phase C — the printable view of a case document (accessible HTML; the browser's « Imprimer / Enregistrer en PDF » gives the PDF): the same model
 * as the downloaded file, the document's language and direction, headings and lists for screen readers, no remote asset. The print starts only when the
 * professional asks for it.
 */
export default function CaseDocumentPrint() {
  const { versionId } = useParams();
  const { t } = useT('casedocs');
  const [s, setS] = useState({ loading: true, error: '', body: null, version: null });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const out = await proRdvRequest('/api/pro/case-documents', { query: { view: 'version', id: versionId } });
        const body = out.body || (out.mode === 'hds' ? (await getDocumentBody({ side: 'pro', caseId: out.version.caseId, versionId }))?.body : null);
        if (alive) setS({ loading: false, error: '', body, version: out.version });
      } catch (e) {
        // R11-H (AUD-228): a closed function is the neutral « pas encore ouvert », not a red error
        const f = classifyFailure(e); if (f.kind === 'NOT_OPEN') { if (alive) setS({ loading: false, error: '', body: null, version: null, closed: f }); return; }
        if (alive) setS({ loading: false, error: e?.payload?.message || t('casedocs:editor.failed', 'Le document n’a pas pu être chargé.'), body: null, version: null }); }
    })();
    return () => { alive = false; };
  }, [versionId]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  // AUD-308: the loading, not-open and error states keep the page's title (one h1 on every state)
  const title = <h1 className="text-xl font-bold text-ada-ink">{t('casedocs:print.title', 'Document à imprimer')}</h1>;
  if (s.loading) return <div className="m-4 space-y-2">{title}<p role="status" className="text-ada-ink-2">{t('casedocs:common.loading', 'Chargement…')}</p></div>;
  if (s.closed) return <div className="m-4 space-y-2">{title}<DegradedNotice failure={s.closed} what={t('casedocs:editor.what', 'ce document')} testId="case-document-print-not-open" /></div>;
  if (s.error) return <div className="m-4 space-y-2">{title}<p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{s.error}</p></div>;
  return (
    <div className="mx-auto max-w-3xl space-y-3 p-4" data-testid="case-document-print">
      <div className="flex flex-wrap gap-2 print:hidden">
        <Button onClick={() => window.print()}>{t('casedocs:print.print', 'Imprimer ou enregistrer en PDF')}</Button>
        <Button variant="outline" asChild><Link to={`/pro/dossiers/${encodeURIComponent(s.version.caseId)}`}>{t('casedocs:print.back', 'Retour au dossier')}</Link></Button>
      </div>
      <p className="text-sm text-ada-ink-2 print:hidden">{t('casedocs:print.note', 'Le PDF produit par le navigateur reprend cette page ; la version HTML téléchargée reste la version accessible de référence.')}</p>
      <CaseDocumentView body={s.body} sha256={s.version.contentSha256} draft={!s.version.finalisedAt} headingLevel={1} />
    </div>
  );
}
