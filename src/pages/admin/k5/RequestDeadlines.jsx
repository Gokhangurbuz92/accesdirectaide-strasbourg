// @ts-nocheck
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/api/client';
import { useK5, explain } from './helpers.js';
import { Status } from './ui.jsx';
import { useT } from '@/i18n';
import { formatDueDate } from '@/components/support/dueDate';

/**
 * R12 S2 (support AIPD risk S2) — « Délais des demandes et absence », on the support and privacy pages (GET/POST /api/admin/request-deadlines, MFA):
 *   - every open support and rights request with its due date (one month, GDPR art. 12(3); the extended date once extended) — references, never content;
 *   - extend a rights request ONCE by one or two months, before the first month ends, with the reason the person receives (told first, else nothing);
 *   - record the operator's absence (dates, planned or not): a planned absence is refused while a rights request would fall due before the return — the
 *     list of those requests is shown, to answer or extend first. The public forms then say so (src/components/support/OperatorAvailabilityNotice.jsx).
 */
export default function RequestDeadlines() {
  const { t } = useT('admin');
  const k = useK5('request-deadlines');
  const [open, setOpen] = useState(null); const [months, setMonths] = useState('1'); const [reason, setReason] = useState(''); const [informed, setInformed] = useState(false);
  const [noticeText, setNoticeText] = useState('');
  const [from, setFrom] = useState(''); const [until, setUntil] = useState(''); const [planned, setPlanned] = useState('planned');
  const [conflicts, setConflicts] = useState(null); const [msg, setMsg] = useState(''); const [problem, setProblem] = useState('');
  const KIND = { SUPPORT: t('admin:k5.deadlines.kind_support', 'Demande d’aide'), DSR: t('admin:k5.deadlines.kind_dsr', 'Demande de droits (RGPD)') };
  const items = k.data?.items || []; const c = k.data?.counts; const absence = k.data?.absence;
  const post = async (body, ok) => {
    setMsg(''); setProblem(''); setConflicts(null);
    try { const out = await apiClient.admin.k5('request-deadlines', body); setMsg(ok); await k.load(); return out; }
    catch (e) {
      const p = e?.payload || {};
      if (p.error === 'ABSENCE_CONFLICTS') setConflicts(p.conflicts || []);
      if (p.error === 'INFORM_OTHERWISE') setNoticeText(p.noticeText || '');
      setProblem(explain(e)); return null;
    }
  };
  const extend = async (i) => {
    const out = await post({ action: 'extend', kind: i.kind, id: i.id, months: Number(months), reason, ...(informed ? { informedOtherwise: true } : {}) },
      t('admin:k5.deadlines.extended_done', 'Délai prolongé ; la personne a été informée.'));
    if (out) { setOpen(null); setReason(''); setInformed(false); setNoticeText(''); }
  };
  const state = (i) => (i.overdue ? t('admin:k5.deadlines.overdue', 'En retard') : t('admin:k5.deadlines.days_left', '{{n}} j', { n: i.daysLeft }));
  return (
    <section className="space-y-3 rounded border p-3" aria-labelledby="rd-title" data-testid="admin-request-deadlines">
      <h2 id="rd-title" className="text-lg font-semibold">{t('admin:k5.deadlines.title', 'Délais des demandes et absence')}</h2>
      <p className="text-sm">{t('admin:k5.deadlines.intro', 'Une demande de droits (RGPD) appelle une réponse dans le mois de sa réception ; ce délai peut être prolongé de deux mois au plus, une fois, avant la fin du premier mois, en informant la personne de la raison. Les autres demandes ont le même objectif interne, jamais promis à la personne. Un récapitulatif est envoyé à l’adresse d’alerte à J-10, J-5, J-2 et en cas de retard.')}</p>
      <Status msg={msg} problem={problem || k.error} id="admin-request-deadlines" />
      {c ? <p className="text-sm" data-testid="admin-request-deadlines-counts">{t('admin:k5.deadlines.counts', '{{open}} ouverte(s) · {{soon}} à échéance dans 10 jours ou moins · {{overdue}} en retard · {{extended}} prolongée(s)', { open: c.open, soon: c.dueSoon, overdue: c.overdue, extended: c.extended })}</p> : null}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('admin:k5.deadlines.caption', 'Demandes ouvertes et leur échéance')}</caption>
          <thead><tr className="border-b">
            <th scope="col" className="p-1 text-start">{t('admin:k5.deadlines.col_ref', 'Référence')}</th>
            <th scope="col" className="p-1 text-start">{t('admin:k5.deadlines.col_kind', 'Type')}</th>
            <th scope="col" className="p-1 text-start">{t('admin:k5.deadlines.col_received', 'Reçue le')}</th>
            <th scope="col" className="p-1 text-start">{t('admin:k5.deadlines.col_due', 'Échéance')}</th>
            <th scope="col" className="p-1 text-start">{t('admin:k5.deadlines.col_state', 'État')}</th>
            <th scope="col" className="p-1 text-start"><span className="sr-only">{t('admin:k5.deadlines.col_action', 'Action')}</span></th>
          </tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={`${i.kind}:${i.id}`} className="border-b align-top" data-testid="admin-request-deadline" data-state={i.overdue ? 'overdue' : i.threshold || 'ok'}>
                <th scope="row" className="p-1 text-start font-mono text-xs font-normal" dir="ltr">{i.reference}</th>
                <td className="p-1">{KIND[i.kind] || i.kind} · <span className="font-mono text-xs" dir="ltr">{i.category}</span> · {i.statutory ? t('admin:k5.deadlines.statutory', 'délai légal') : t('admin:k5.deadlines.internal', 'objectif interne')}</td>
                <td className="p-1">{formatDueDate(i.receivedAt)}</td>
                <td className="p-1">{formatDueDate(i.dueAt)}{i.extended ? ` (${t('admin:k5.deadlines.extended', 'prolongée de {{n}} mois', { n: i.extendedMonths })})` : ''}</td>
                <td className="p-1">{state(i)}</td>
                <td className="p-1">
                  {i.statutory && i.canExtend ? (
                    open === `${i.kind}:${i.id}` ? (
                      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); extend(i); }}>
                        <div className="space-y-1">
                          <label htmlFor={`rd-months-${i.id}`} className="block">{t('admin:k5.deadlines.months_label', 'Prolonger de')}</label>
                          <select id={`rd-months-${i.id}`} className="rounded border p-1" value={months} onChange={(e) => setMonths(e.target.value)}>
                            <option value="1">{t('admin:k5.deadlines.months_1', '1 mois')}</option>
                            <option value="2">{t('admin:k5.deadlines.months_2', '2 mois')}</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label htmlFor={`rd-reason-${i.id}`} className="block">{t('admin:k5.deadlines.reason_label', 'Raison communiquée à la personne (au moins 20 caractères, sans donnée sensible)')}</label>
                          <textarea id={`rd-reason-${i.id}`} rows={3} maxLength={1000} className="w-full rounded border p-1" value={reason} onChange={(e) => setReason(e.target.value)} />
                        </div>
                        {noticeText ? <p className="whitespace-pre-line rounded border p-2 text-xs" lang="fr" data-testid="admin-request-deadline-notice">{noticeText}</p> : null}
                        {i.kind === 'SUPPORT' ? (
                          <label className="flex items-start gap-2"><input type="checkbox" checked={informed} onChange={(e) => setInformed(e.target.checked)} />
                            <span>{t('admin:k5.deadlines.informed_otherwise', 'Le contact laissé n’est pas une adresse e-mail : j’ai lu l’avis à la personne (téléphone).')}</span></label>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                          <Button type="submit" size="sm" disabled={reason.trim().length < 20}>{t('admin:k5.deadlines.extend_confirm', 'Informer la personne et prolonger')}</Button>
                          <Button type="button" size="sm" variant="outline" onClick={() => { setOpen(null); setNoticeText(''); }}>{t('admin:k5.deadlines.cancel', 'Annuler')}</Button>
                        </div>
                      </form>
                    ) : <Button type="button" size="sm" variant="outline" onClick={() => { setOpen(`${i.kind}:${i.id}`); setReason(''); setNoticeText(''); }}>{t('admin:k5.deadlines.extend', 'Prolonger')}</Button>
                  ) : null}
                </td>
              </tr>
            ))}
            {!items.length && !k.loading ? <tr><td colSpan={6} className="p-2">{t('admin:k5.deadlines.none', 'Aucune demande ouverte.')}</td></tr> : null}
          </tbody>
        </table>
      </div>

      <div className="space-y-2 border-t pt-3">
        <h3 className="font-semibold">{t('admin:k5.deadlines.absence_title', 'Absence de l’exploitant')}</h3>
        {absence && !absence.ended ? (
          <p className="text-sm" data-testid="admin-absence-current">{t('admin:k5.deadlines.absence_current', 'Absence enregistrée du {{from}} au {{until}} ({{kind}}). Les formulaires l’indiquent au public.', {
            from: formatDueDate(`${absence.from}T12:00:00Z`), until: formatDueDate(`${absence.until}T12:00:00Z`), kind: absence.planned ? t('admin:k5.deadlines.planned', 'prévue') : t('admin:k5.deadlines.unplanned', 'imprévue') })}{' '}
            <Button type="button" size="sm" variant="outline" onClick={() => post({ action: 'absence_clear' }, t('admin:k5.deadlines.absence_cleared', 'Absence levée.'))}>{t('admin:k5.deadlines.absence_clear', 'Lever l’absence')}</Button></p>
        ) : null}
        <form className="flex flex-wrap items-end gap-3 text-sm" onSubmit={(e) => { e.preventDefault(); post({ action: 'absence', from, until, planned: planned === 'planned' }, t('admin:k5.deadlines.absence_saved', 'Absence enregistrée.')); }}>
          <div className="space-y-1"><label htmlFor="rd-from" className="block">{t('admin:k5.deadlines.absence_from', 'Du')}</label><input id="rd-from" type="date" required className="rounded border p-1" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="space-y-1"><label htmlFor="rd-until" className="block">{t('admin:k5.deadlines.absence_until', 'Au (inclus)')}</label><input id="rd-until" type="date" required className="rounded border p-1" value={until} onChange={(e) => setUntil(e.target.value)} /></div>
          <fieldset className="space-y-1">
            <legend>{t('admin:k5.deadlines.absence_kind', 'Nature de l’absence')}</legend>
            <label className="me-3 inline-flex items-center gap-1"><input type="radio" name="rd-planned" value="planned" checked={planned === 'planned'} onChange={() => setPlanned('planned')} />{t('admin:k5.deadlines.planned', 'prévue')}</label>
            <label className="inline-flex items-center gap-1"><input type="radio" name="rd-planned" value="unplanned" checked={planned === 'unplanned'} onChange={() => setPlanned('unplanned')} />{t('admin:k5.deadlines.unplanned', 'imprévue')}</label>
          </fieldset>
          <Button type="submit" size="sm" disabled={!from || !until}>{t('admin:k5.deadlines.absence_save', 'Enregistrer l’absence')}</Button>
        </form>
        {conflicts ? (
          <div role="alert" className="rounded border p-2 text-sm" data-testid="admin-absence-conflicts">
            <p className="font-semibold">{t('admin:k5.deadlines.conflicts_title', 'À traiter avant de partir : répondez à ces demandes ou prolongez-les.')}</p>
            <ul className="list-disc ps-5">{conflicts.map((x) => <li key={`${x.kind}:${x.id}`}><span className="font-mono text-xs" dir="ltr">{x.reference}</span> — {KIND[x.kind] || x.kind} — {formatDueDate(x.dueAt)}{x.canExtend ? ` — ${t('admin:k5.deadlines.can_extend', 'prolongation encore possible')}` : ''}</li>)}</ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
