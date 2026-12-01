// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT, formatDateTime } from '@/i18n';
import { labelOf, useCaseDocumentLabels } from '@/lib/caseDocumentLabels';

/**
 * R11 phase C — « Rapports & documents » of the structure: every individual document of the cases the member may open (the server applies the case
 * rule), filtered by type, state and author; each line opens its case. The structure's ACTIVITY reports are a different thing (aggregate, no individual
 * data): they stay in « Rapports d’activité » (/pro/reports), linked here with their period / denominator note — never mixed with these documents.
 */
const ctl = 'w-full max-w-full rounded-md border border-ada-line bg-ada-surface px-2 py-1.5 text-sm text-ada-ink';

export default function CaseDocumentsList() {
  const { t } = useT('casedocs');
  const L = useCaseDocumentLabels();
  const [q, setQ] = useState({ type: '', status: '', mine: false, page: 1 });
  const [out, setOut] = useState(null); const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setOut(await proRdvRequest('/api/pro/case-documents', { query: { view: 'list', type: q.type || undefined, status: q.status || undefined, mine: q.mine ? '1' : undefined, page: q.page } })); setError(''); }
    catch (e) { setError(e?.status === 503 ? t('casedocs:page.closed', 'Ce module n’est pas ouvert sur ce service.') : e?.payload?.message || t('casedocs:list.failed', 'Les documents n’ont pas pu être chargés.')); }
  }, [q]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4" data-testid="case-documents-page">
      <h1 className="text-2xl font-bold text-ada-ink">{t('casedocs:page.title', 'Rapports & documents')}</h1>
      <p className="text-ada-ink-2">{t('casedocs:page.intro', 'Les documents individuels des accompagnements que vous pouvez ouvrir. Chaque document se rédige depuis le dossier de la personne (onglet « Rapports & documents »).')}</p>
      <div className="rounded-md border border-ada-line bg-ada-sunken p-3 text-sm" data-testid="activity-reports-note">
        <h2 className="font-semibold text-ada-ink">{t('casedocs:page.activity_title', 'Rapports d’activité de la structure')}</h2>
        <p className="text-ada-ink-2">{t('casedocs:page.activity_text', 'Les rapports mensuels, trimestriels ou annuels sont des chiffres agrégés : ils ne contiennent aucun document individuel et ne se mélangent pas avec cette liste. Chaque chiffre y indique sa période et ce qu’il compte (personnes, rendez-vous ou demandes) ; une petite valeur peut être masquée.')}</p>
        <Link className="underline" to="/pro/reports">{t('casedocs:page.activity_link', 'Ouvrir les rapports d’activité')}</Link>
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <label className="min-w-0 max-w-full space-y-1 text-sm"><span className="block">{t('casedocs:list.type', 'Type')}</span>
          <select className={ctl} value={q.type} onChange={(e) => setQ({ ...q, type: e.target.value, page: 1 })}><option value="">{t('casedocs:list.all_types', 'Tous')}</option>{(out?.types || []).map((k) => <option key={k} value={k}>{labelOf(L.types, k)}</option>)}</select></label>
        <label className="min-w-0 max-w-full space-y-1 text-sm"><span className="block">{t('casedocs:list.status', 'État')}</span>
          <select className={ctl} value={q.status} onChange={(e) => setQ({ ...q, status: e.target.value, page: 1 })}><option value="">{t('casedocs:list.all_states', 'Tous')}</option>{['DRAFT', 'IN_REVIEW', 'FINALISED', 'SHARED', 'WITHDRAWN'].map((k) => <option key={k} value={k}>{labelOf(L.statuses, k)}</option>)}</select></label>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={q.mine} onChange={(e) => setQ({ ...q, mine: e.target.checked, page: 1 })} />{t('casedocs:list.only_mine', 'Mes documents')}</label>
        <Link className="ms-auto text-sm underline" to="/pro/dossiers/trames">{t('casedocs:page.trames_link', 'Trames de la structure')}</Link>
      </form>
      {error ? <p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{error} <Button size="sm" variant="outline" onClick={load}>{t('casedocs:common.retry', 'Réessayer')}</Button></p> : null}
      {!out && !error ? <p role="status" className="text-ada-ink-2">{t('casedocs:common.loading', 'Chargement…')}</p> : null}
      {out ? (out.documents.length ? (
        <table className="w-full text-start text-sm" data-testid="case-documents-table">
          <caption className="sr-only">{t('casedocs:page.title', 'Rapports & documents')}</caption>
          <thead><tr className="text-ada-ink-2"><th scope="col" className="text-start">{t('casedocs:list.type', 'Type')}</th><th scope="col" className="text-start">{t('casedocs:list.status', 'État')}</th>
            <th scope="col" className="text-start">{t('casedocs:list.version', 'Version')}</th><th scope="col" className="text-start">{t('casedocs:list.author', 'Auteur')}</th><th scope="col" className="text-start">{t('casedocs:list.updated', 'Mis à jour')}</th><th scope="col"><span className="sr-only">{t('casedocs:list.actions', 'Actions')}</span></th></tr></thead>
          <tbody>{out.documents.map((d) => (
            <tr key={d.id} className="border-t border-ada-line">
              <td>{labelOf(L.types, d.documentTypeCode)}</td>
              <td>{d.documentStatus === 'WITHDRAWN' ? L.statuses.WITHDRAWN : labelOf(L.statuses, d.status)}{d.pendingAcks ? ` · ${t('casedocs:list.pending', '{{n}} réponse(s) attendue(s)', { n: d.pendingAcks })}` : ''}</td>
              <td>v{d.versionNumber}</td><td>{d.mine ? t('casedocs:list.mine', 'vous') : t('casedocs:list.colleague', 'un collègue')}</td><td>{formatDateTime(d.updatedAt)}</td>
              <td><Link className="underline" to={`/pro/dossiers/${encodeURIComponent(d.caseId)}`}>{t('casedocs:list.open_case', 'Ouvrir le dossier')}</Link></td>
            </tr>))}</tbody>
        </table>) : <p className="text-ada-ink-2">{t('casedocs:list.none', 'Aucun document pour l’instant.')}</p>) : null}
      {out ? <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={q.page <= 1} onClick={() => setQ({ ...q, page: q.page - 1 })}>{t('casedocs:list.prev', 'Précédent')}</Button>
        <Button size="sm" variant="outline" disabled={!out.more} onClick={() => setQ({ ...q, page: q.page + 1 })}>{t('casedocs:list.next', 'Suivant')}</Button></div> : null}
    </div>
  );
}
