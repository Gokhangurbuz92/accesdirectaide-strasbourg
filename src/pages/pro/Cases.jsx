// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import SEO from '@/components/SEO';
import { noteAuthor } from '@/lib/pro-case-notes';
import { memberLabel } from '@/lib/memberLabel';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { label } from '@/lib/caseLabels';
import { useCaseLabels } from '@/lib/caseLabelsI18n';
import { useT, formatDateTime } from '@/i18n';
import { ErrorSummary, FieldError } from '@/components/forms/FieldErrors';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { chooseMessage, fieldA11y, minLengthMessage, requiredMessage } from '@/lib/fieldErrors';
import Caseload from '@/components/casework/Caseload';
import CaseSections from '@/components/casework/CaseSections';
import { listNarratives, putNarrative } from '@/lib/caseworkNarrative';

const msgOf = (e, fallback) => e?.payload?.message || fallback;
const when = (d) => (d ? formatDateTime(d) : '');

/**
 * PKG-4 / R03 R06 R07 R08 R09 R11 — Dossiers suivis (/pro/dossiers, /pro/dossiers/:id). Every rule (grant, membership, assignment, visibility) is enforced by
 * /api/pro/cases and /api/pro/referrals; this screen only shows what the server returns and says why an action is refused.
 */
export default function ProCases() {
  const { id } = useParams();
  return id ? <CaseDetail id={id} /> : <CaseQueue />;
}

function CaseQueue() {
  const { t } = useT('pro');
  // R11 phase B: the SAME list, now served by the caseload views of /api/pro/casework (views, filters, sort, pagination, saved views)
  return (
    <div className="space-y-4">
      <SEO title={t('pro:cases.title', 'Dossiers suivis')} noindex />
      <h1 className="text-xl font-bold text-ada-ink">{t('pro:cases.title', 'Dossiers suivis')}</h1>
      <p className="text-sm text-ada-ink-2">{t('casework:list.intro', 'Un dossier apparaît ici quand la personne l’a partagé avec votre structure, ou quand un entretien a été enregistré à la suite d’un rendez-vous. Un dossier attribué n’est ouvert que par la personne qui en a la charge et les responsables.')}</p>
      <p className="text-sm"><Link className="underline" to="/pro/dossiers/documents" data-testid="link-case-documents-list">{t('casework:list.documents_link', 'Rapports & documents de la structure')}</Link></p>
      <Caseload />
    </div>
  );
}

function CaseDetail({ id }) {
  const { t } = useT('pro');
  const { caseStatus: CASE_STATUS_LABELS, outcome: OUTCOME_LABELS, reason: REASON_LABELS, referralStatus: REFERRAL_STATUS_LABELS, caseEvent: CASE_EVENT_LABELS } = useCaseLabels();
  const navigate = useNavigate();
  const [data, setData] = useState(null); const [error, setError] = useState('');
  const [message, setMessage] = useState(''); const [problem, setProblem] = useState(''); const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ visibility: 'INTERNAL', body: '', mentions: [] });
  const [closing, setClosing] = useState({ outcome: '', citizenSummary: '' });
  const [referral, setReferral] = useState({ q: '', receivers: [], toStructureId: '', reasonCode: '', message: '' });
  const [referrals, setReferrals] = useState([]);
  const [referralsProblem, setReferralsProblem] = useState(false);   // R18: a failed load of the sent referrals is said (it read as « none sent »)
  const [me, setMe] = useState({});
  const [referentForm, setReferentForm] = useState({ displayName: '', consent: false });   // M2 / G5
  // R43 (A5): each form has its own error summary (focused on a refused submit) and per-field messages; nothing is sent while a field is in error
  const noteErr = useFormErrors(); const referralErr = useFormErrors(); const closeErr = useFormErrors();
  useEffect(() => { proRdvRequest('/api/pro/me').then((out) => setMe(out?.user || {})).catch(() => setMe({})); }, []);
  const load = useCallback(async () => {
    try {
      const out = await proRdvRequest('/api/pro/cases', { query: { id } }); setData(out); setError('');
      const sent = await proRdvRequest('/api/pro/referrals', { query: { box: 'outbox' } }).then((x) => { setReferralsProblem(false); return x; }).catch(() => { setReferralsProblem(true); return { referrals: [] }; });
      setReferrals((sent.referrals || []).filter((r) => r.dossierId === out.case.dossierId));
    } catch (e) { setError(e?.status === 404 ? t('pro:cases.not_found', 'Ce dossier n’existe pas ou ne vous est pas ouvert (dossier attribué à un collègue ou partage retiré).') : msgOf(e, t('pro:cases.load_one_failed', 'Impossible de charger le dossier.'))); }
  }, [id]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  const run = async (body, ok) => {
    setBusy(true); setMessage(''); setProblem('');
    try { await proRdvRequest('/api/pro/cases', { method: 'POST', body: { id, ...body } }); setMessage(ok); await load(); return true; }
    catch (e) { setProblem(msgOf(e, t('pro:cases.action_failed', 'Action impossible.'))); if (e?.status === 404) await load(); return false; }
    finally { setBusy(false); }
  };
  const searchReceivers = async () => {
    try { const out = await proRdvRequest('/api/pro/referrals', { query: { receivers: referral.q } }); setReferral((r) => ({ ...r, receivers: out.receivers || [], searched: true, freeText: out.freeText !== false, message: out.freeText === false ? '' : r.message })); }
    catch (e) { setProblem(msgOf(e, t('pro:cases.search_failed', 'Recherche impossible.'))); }
  };
  const propose = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!referral.toStructureId) errs[referral.receivers.length ? 'case-referral-target' : 'case-referral-search'] = referral.receivers.length ? chooseMessage(t, t('pro:cases.target', 'Structure destinataire')) : t('pro:cases.target_search_first', 'Structure destinataire : recherchez une structure vérifiée, puis choisissez-la dans la liste.');
    if (!referral.reasonCode) errs['case-referral-reason'] = chooseMessage(t, t('pro:cases.reason', 'Motif de l’orientation'));
    if (!referralErr.check(errs)) return;
    setBusy(true); setMessage(''); setProblem('');
    try {
      const out = await proRdvRequest('/api/pro/referrals', { method: 'POST', body: { action: 'propose', caseId: id, toStructureId: referral.toStructureId, reasonCode: referral.reasonCode, message: referral.message, idempotencyKey: crypto.randomUUID() } });
      // G2: « she is told » only when an e-mail really left; otherwise the sender is asked to tell the person (the proposal is in her space either way)
      setMessage(out?.referral?.citizenNotified !== true
        ? t('pro:cases.referral_proposed_no_mail', 'Orientation proposée. Rien n’est transmis avant l’accord de la personne. Aucun e-mail n’a pu lui être envoyé : la proposition l’attend dans son espace, pensez à la prévenir.')
        : t('pro:cases.referral_proposed', 'Orientation proposée. Rien n’est transmis avant l’accord de la personne (elle est prévenue).')); setReferral({ q: '', receivers: [], toStructureId: '', reasonCode: '', message: '' }); await load();
    } catch (err) {
      setProblem(err?.payload?.error === 'NO_CITIZEN_ACCOUNT'
        ? t('pro:cases.referral_no_citizen_account', 'Cette orientation ne peut pas être proposée : le dossier n’est rattaché à aucun compte vérifié, personne ne pourrait donner son accord.')
        : msgOf(err, t('pro:cases.referral_failed', 'Orientation impossible.')));
    } finally { setBusy(false); }
  };
  // R11 phase B: deployed (HDS mode) the note text goes to the HDS service under the reference the server returns; the LAB keeps the sealed row
  const runNote = async (n, ok) => {
    if (data?.narrative !== 'hds') return run({ action: 'note', ...n }, ok);
    setBusy(true); setMessage(''); setProblem('');
    try {
      const out = await proRdvRequest('/api/pro/cases', { method: 'POST', body: { id, action: 'note', visibility: n.visibility, mentions: n.mentions } });
      await putNarrative({ side: 'pro', caseId: id, ref: out.narrativeRef, visibility: n.visibility, body: n.body });
      setMessage(ok); await load(); return true;
    } catch (e) { setProblem(e?.payload?.message || e?.serverMessage || t('pro:cases.action_failed', 'Action impossible.')); return false; } finally { setBusy(false); }
  };
  if (error) return <div className="space-y-3" data-testid="pro-case-detail"><h1 className="text-xl font-bold text-ada-ink">{t('pro:cases.detail_title', 'Dossier suivi')}</h1><p role="alert" data-testid="pro-case-error" className="rounded-md border border-ada-danger/40 bg-ada-danger-soft p-3 text-ada-danger">{error}</p><Button variant="outline" onClick={() => navigate('/pro/dossiers')}>{t('pro:cases.back_to_list', 'Retour aux dossiers')}</Button></div>;
  if (!data) return <p role="status">{t('pro:cases.loading', 'Chargement…')}</p>;
  const c = data.case; const closed = c.status === 'CLOSED';
  const mine = c.assignee && c.assignee.id === me.id;
  return (
    <div className="space-y-4" data-testid="pro-case-detail">
      <SEO title={t('pro:cases.detail_title', 'Dossier suivi')} noindex />
      <p><Link className="text-blue-800 underline" to="/pro/dossiers">← {t('pro:cases.title', 'Dossiers suivis')}</Link></p>
      <h1 className="text-xl font-bold text-ada-ink">{t('pro:cases.item_title', 'Dossier {{id}}', { id: c.dossierId.slice(0, 8) })} — <span data-testid="pro-case-detail-status">{label(CASE_STATUS_LABELS, c.status)}</span></h1>
      <div aria-live="polite" role="status" data-testid="pro-case-status-msg">{busy ? <span className="sr-only">{t('common:form.status.saving', 'Enregistrement en cours…')}</span> : null}{message ? <p className="rounded-md border border-ada-success/40 bg-ada-success-soft p-3 text-ada-success">{message}</p> : null}</div>
      {problem ? <p role="alert" data-testid="pro-case-problem" className="rounded-md border border-ada-danger/40 bg-ada-danger-soft p-3 text-ada-danger">{problem}</p> : null}
      <Card><CardHeader><CardTitle className="text-lg">{t('pro:cases.card_followup', 'Suivi')}</CardTitle></CardHeader><CardContent className="space-y-3 text-sm">
        <p>{t('pro:cases.followed_by_label', 'Suivi par :')} <strong data-testid="pro-case-assignee">{c.assignee ? (c.assignee.active === false ? t('pro:cases.inactive_account', 'compte inactif') : memberLabel(c.assignee, t)) : t('pro:cases.nobody_assigned', 'personne (à attribuer)')}</strong></p>
        <div className="flex flex-wrap items-end gap-2">
          {!c.assignee && !closed ? <Button type="button" size="sm" disabled={busy} data-testid="pro-case-take" onClick={() => run({ action: 'assign', userId: me.id }, t('pro:cases.assigned_to_me', 'Le dossier vous est attribué.'))}>{t('pro:cases.take', 'Me l’attribuer')}</Button> : null}
          {(data.canAssignOthers || mine) && !closed ? (
            <label className="min-w-0 max-w-full text-sm">{t('pro:cases.assign_to', 'Attribuer à')}{' '}
              <select data-testid="pro-case-assign" className="max-w-full rounded-md border border-ada-line-strong p-1" disabled={busy} value="" onChange={(e) => e.target.value && run({ action: 'assign', userId: e.target.value === '__none' ? null : e.target.value }, t('pro:cases.assignment_changed', 'Attribution modifiée.'))}>
                <option value="">{t('pro:cases.choose', 'Choisir…')}</option>
                {data.members.filter((m) => !c.assignee || m.id !== c.assignee.id).map((m) => <option key={m.id} value={m.id}>{memberLabel(m, t)}</option>)}
                {data.canAssignOthers && c.assignee ? <option value="__none">{t('pro:cases.unassign', 'Remettre dans la file')}</option> : null}
              </select>
            </label>
          ) : null}
          {!closed ? (
            <label className="min-w-0 max-w-full text-sm">{t('pro:cases.status', 'Statut')}{' '}
              <select data-testid="pro-case-status-select" className="max-w-full rounded-md border border-ada-line-strong p-1" disabled={busy} value={c.status} onChange={(e) => run({ action: 'status', status: e.target.value }, t('pro:cases.status_updated', 'Statut mis à jour.'))}>
                {Object.entries(CASE_STATUS_LABELS).filter(([k]) => k !== 'CLOSED').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          ) : null}
          <Button asChild size="sm" variant="outline"><Link to={`/pro/dossier/${encodeURIComponent(c.dossierId)}`} data-testid="pro-case-dossier">{t('pro:cases.view_shared', 'Voir le dossier partagé')}</Link></Button>
        </div>
        {closed ? (
          <div className="space-y-1" data-testid="pro-case-closed">
            <p>{t('pro:cases.outcome_label', 'Résultat :')} <strong>{label(OUTCOME_LABELS, c.outcome)}</strong>{c.outcomeCitizenSummary ? ` — ${t('pro:cases.message_to_person', 'message à la personne : « {{summary}} »', { summary: c.outcomeCitizenSummary })}` : ''}</p>
            <Button type="button" size="sm" variant="outline" disabled={busy} data-testid="pro-case-reopen" onClick={() => run({ action: 'reopen' }, t('pro:cases.reopened', 'Dossier rouvert.'))}>{t('pro:cases.reopen', 'Rouvrir')}</Button>
          </div>
        ) : null}
      </CardContent></Card>

      {/* M2 / G5 — the contact person of the person's path: declarative, no access, no legal responsibility; effective only with the person's agreement */}
      <Card data-testid="pro-case-referent"><CardHeader><CardTitle className="text-lg">{t('pro:referent.title', 'Personne de contact du parcours')}</CardTitle></CardHeader><CardContent className="space-y-3 text-sm">
        <p className="text-ada-ink-2">{t('pro:referent.notice', 'Rôle déclaratif : il ne donne aucun accès supplémentaire au dossier, ne remplace aucune désignation légale ou contractuelle et ne crée aucune obligation de résultat. Il ne prend effet qu’avec l’accord de la personne, qui peut y mettre fin à tout moment.')}</p>
        {data.referent ? (
          <div className="space-y-2">
            <p data-testid="pro-case-referent-current"><strong>{data.referent.displayName}</strong> — {data.referent.organization} — {data.referent.status === 'ACCEPTED_BY_CITIZEN' ? t('pro:referent.accepted', 'désignée avec l’accord de la personne') : t('pro:referent.proposed', 'proposée : en attente de l’accord de la personne')}</p>
            {data.referent.mine || (data.referent.ownOrganization && data.canAssignOthers) ? <Button type="button" size="sm" variant="outline" disabled={busy} data-testid="pro-case-referent-step-down" onClick={() => run({ action: 'referent_step_down' }, t('pro:referent.stepped_down', 'Ce rôle de personne de contact est terminé. La personne est prévenue.'))}>{t('pro:referent.step_down', 'Mettre fin à ce rôle')}</Button> : null}
          </div>
        ) : (
          <>
            <p data-testid="pro-case-referent-none">{t('pro:referent.none', 'Aucune personne de contact pour ce parcours.')}</p>
            {!closed ? (
              <form className="space-y-2" data-testid="pro-case-referent-form" onSubmit={async (e) => { e.preventDefault(); if (await run({ action: 'referent_volunteer', displayName: referentForm.displayName, displayNameConsent: referentForm.consent }, t('pro:referent.volunteered', 'Proposition envoyée : la personne décide depuis son espace.'))) setReferentForm({ displayName: '', consent: false }); }}>
                <label className="block" htmlFor="case-referent-name">{t('pro:referent.name', 'Nom à afficher (par exemple votre prénom et votre fonction)')}</label>
                <input id="case-referent-name" data-testid="pro-case-referent-name" maxLength={80} className="w-full rounded-md border border-ada-line-strong p-2" value={referentForm.displayName} onChange={(e) => setReferentForm({ ...referentForm, displayName: e.target.value })} />
                <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" data-testid="pro-case-referent-consent" checked={referentForm.consent} onChange={(e) => setReferentForm({ ...referentForm, consent: e.target.checked })} /><span>{t('pro:referent.consent', 'J’accepte que ce nom soit montré à la personne et aux structures qui ont accès à son dossier.')}</span></label>
                <Button type="submit" size="sm" variant="outline" disabled={busy || !referentForm.consent || referentForm.displayName.trim().length < 2} data-testid="pro-case-referent-volunteer">{t('pro:referent.volunteer', 'Me proposer comme personne de contact')}</Button>
              </form>
            ) : null}
          </>
        )}
      </CardContent></Card>

      <Card><CardHeader><CardTitle className="text-lg">{t('pro:cases.card_notes', 'Notes')}</CardTitle></CardHeader><CardContent className="space-y-3">
        {!closed ? (
          <form className="space-y-2" data-testid="pro-case-note-form" noValidate aria-busy={busy || undefined} onSubmit={async (e) => { e.preventDefault(); if (!noteErr.check(note.body.trim().length >= 2 ? {} : { 'case-note-body': note.body.trim() ? minLengthMessage(t, t('pro:cases.note', 'Note'), 2) : requiredMessage(t, t('pro:cases.note', 'Note')) })) return; if (await runNote(note, note.visibility === 'CITIZEN' ? t('pro:cases.note_citizen_added', 'Note visible par la personne ajoutée.') : t('pro:cases.note_internal_added', 'Note interne ajoutée.'))) setNote({ visibility: 'INTERNAL', body: '', mentions: [] }); }}>
            <ErrorSummary ref={noteErr.summaryRef} errors={noteErr.errors} order={['case-note-body']} testid="pro-case-note-errors" />
            <fieldset className="flex flex-wrap gap-4 text-sm"><legend className="sr-only">{t('pro:cases.visibility', 'Visibilité')}</legend>
              <label className="flex items-center gap-1"><input type="radio" name="vis" data-testid="pro-note-internal" checked={note.visibility === 'INTERNAL'} onChange={() => setNote({ ...note, visibility: 'INTERNAL' })} />{t('pro:cases.vis_internal', 'Interne à l’équipe (jamais montrée à la personne ni à une autre structure)')}</label>
              <label className="flex items-center gap-1"><input type="radio" name="vis" data-testid="pro-note-citizen" checked={note.visibility === 'CITIZEN'} onChange={() => setNote({ ...note, visibility: 'CITIZEN', mentions: [] })} />{t('pro:cases.vis_citizen', 'Visible par la personne')}</label>
            </fieldset>
            <div className="space-y-1"><label htmlFor="case-note-body" className="block text-sm">{t('pro:cases.note', 'Note')}</label><textarea id="case-note-body" data-testid="pro-note-body" aria-required="true" maxLength={4000} className="w-full rounded-md border border-ada-line-strong p-2" value={note.body} {...fieldA11y('case-note-body', noteErr.errors)} onChange={(e) => { setNote({ ...note, body: e.target.value }); noteErr.clear('case-note-body'); }} /><FieldError field="case-note-body" errors={noteErr.errors} /></div>
            {note.visibility === 'INTERNAL' && data.members.length > 1 ? (
              <fieldset className="text-sm"><legend>{t('pro:cases.mention', 'Mentionner (notification sans le contenu)')}</legend>
                {data.members.filter((m) => m.id !== me.id).map((m) => <label key={m.id} className="me-3 inline-flex items-center gap-1"><input type="checkbox" checked={note.mentions.includes(m.id)} onChange={(e) => setNote({ ...note, mentions: e.target.checked ? [...note.mentions, m.id] : note.mentions.filter((x) => x !== m.id) })} />{memberLabel(m, t)}</label>)}
              </fieldset>
            ) : null}
            <Button type="submit" size="sm" disabled={busy} data-testid="pro-note-add">{t('pro:cases.add_note', 'Ajouter la note')}</Button>
          </form>
        ) : null}
        {data.notes.length ? <ul className="space-y-2" data-testid="pro-case-notes">{data.notes.map((n) => (
          <li key={n.id} data-testid="pro-case-note" className={`rounded-md border p-2 text-sm ${n.visibility === 'CITIZEN' ? 'border-blue-200 bg-blue-50' : 'border-ada-line'}`}>
            <span className="text-xs font-semibold">{n.visibility === 'CITIZEN' ? t('pro:cases.vis_citizen', 'Visible par la personne') : t('pro:cases.internal', 'Interne')} · {when(n.at)} · <span data-testid="pro-case-note-author">{t('pro:cases.note_author', 'par {{author}}', { author: noteAuthor(n.authorId, data.members, t) })}</span></span><p className="whitespace-pre-wrap">{n.body}</p></li>
        ))}</ul> : <p className="text-sm text-ada-ink-2">{t('pro:cases.no_note', 'Aucune note.')}</p>}
      </CardContent></Card>

      {!closed ? (
        <Card><CardHeader><CardTitle className="text-lg">{t('pro:cases.card_refer', 'Orienter vers une autre structure')}</CardTitle></CardHeader><CardContent className="space-y-3 text-sm">
          <p>{t('pro:cases.refer_intro', 'La structure destinataire ne reçoit l’accès que si la personne l’accepte. Elle ne voit jamais vos notes internes.')}</p>
          <form className="space-y-2" data-testid="pro-referral-form" noValidate aria-busy={busy || undefined} onSubmit={propose}>
            <ErrorSummary ref={referralErr.summaryRef} errors={referralErr.errors} order={['case-referral-search', 'case-referral-target', 'case-referral-reason']} testid="pro-referral-errors" />
            <div className="flex flex-wrap items-end gap-2">
              <label htmlFor="case-referral-search">{t('pro:cases.structure_search', 'Structure (vérifiées uniquement)')}</label><input id="case-referral-search" data-testid="pro-referral-search" className="rounded-md border border-ada-line-strong p-1" value={referral.q} {...fieldA11y('case-referral-search', referralErr.errors)} onChange={(e) => { setReferral({ ...referral, q: e.target.value }); referralErr.clear('case-referral-search'); }} />
              <Button type="button" size="sm" variant="outline" onClick={searchReceivers} data-testid="pro-referral-search-btn">{t('pro:cases.search', 'Rechercher')}</Button>
            </div>
            <FieldError field="case-referral-search" errors={referralErr.errors} />
            {referral.receivers.length ? (
              <select id="case-referral-target" aria-label={t('pro:cases.target', 'Structure destinataire')} data-testid="pro-referral-target" aria-required="true" className="w-full rounded-md border border-ada-line-strong p-2" value={referral.toStructureId} {...fieldA11y('case-referral-target', referralErr.errors)} onChange={(e) => { setReferral({ ...referral, toStructureId: e.target.value }); referralErr.clear('case-referral-target'); referralErr.clear('case-referral-search'); }}>
                <option value="">{t('pro:cases.choose_structure', 'Choisir la structure…')}</option>{referral.receivers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.city ? ` (${s.city})` : ''}</option>)}
              </select>
            ) : null}
            {referral.searched && !referral.receivers.length ? <p role="status" data-testid="pro-referral-no-receiver">{t('pro:cases.no_receiver', 'Aucune structure vérifiée ne correspond et ne reçoit encore d’orientations sur AccesDirectAide. Vous pouvez donner à la personne les coordonnées publiques de la structure ; rien n’est transmis par ce moyen.')}</p> : null}
            <FieldError field="case-referral-target" errors={referralErr.errors} />
            <select id="case-referral-reason" aria-label={t('pro:cases.reason', 'Motif de l’orientation')} data-testid="pro-referral-reason" aria-required="true" className="w-full rounded-md border border-ada-line-strong p-2" value={referral.reasonCode} {...fieldA11y('case-referral-reason', referralErr.errors)} onChange={(e) => { setReferral({ ...referral, reasonCode: e.target.value }); referralErr.clear('case-referral-reason'); }}>
              <option value="">{t('pro:cases.reason_placeholder', 'Motif…')}</option>{Object.entries(REASON_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <FieldError field="case-referral-reason" errors={referralErr.errors} />
            {referral.freeText !== false ? <label className="block">{t('pro:cases.message_to_structure', 'Message à la structure (la personne pourra le lire)')}<textarea data-testid="pro-referral-message" maxLength={1500} className="mt-1 w-full rounded-md border border-ada-line-strong p-2" value={referral.message} onChange={(e) => setReferral({ ...referral, message: e.target.value })} /></label> : <p data-testid="pro-referral-no-free-text">{t('pro:cases.message_in_hds', 'Le message libre se transmet avec le dossier chiffré chez l’hébergeur certifié, pas ici.')}</p>}
            <Button type="submit" size="sm" disabled={busy} data-testid="pro-referral-propose">{t('pro:cases.propose', 'Proposer l’orientation')}</Button>
          </form>
          {referralsProblem ? <p role="alert" className="text-sm text-ada-danger">{t('pro:cases.referrals_failed', 'Les orientations envoyées n’ont pas pu être chargées.')}</p> : null}
          {referrals.length ? <ul className="space-y-1" data-testid="pro-case-referrals">{referrals.map((r) => <li key={r.id}><Link className="text-blue-800 underline" to={`/pro/orientations/${encodeURIComponent(r.id)}`}>{r.toName}</Link> — {label(REFERRAL_STATUS_LABELS, r.status)}</li>)}</ul> : null}
        </CardContent></Card>
      ) : null}

      {!closed ? (
        <Card><CardHeader><CardTitle className="text-lg">{t('pro:cases.card_close', 'Clôturer')}</CardTitle></CardHeader><CardContent>
          <form className="space-y-2 text-sm" data-testid="pro-case-close-form" noValidate aria-busy={busy || undefined} onSubmit={(e) => { e.preventDefault(); if (!closeErr.check(closing.outcome ? {} : { 'case-close-outcome': chooseMessage(t, t('pro:cases.outcome', 'Résultat de l’accompagnement')) })) return; run({ action: 'close', ...closing }, t('pro:cases.closed', 'Dossier clôturé.')); }}>
            <ErrorSummary ref={closeErr.summaryRef} errors={closeErr.errors} order={['case-close-outcome']} testid="pro-case-close-errors" />
            <select id="case-close-outcome" aria-label={t('pro:cases.outcome', 'Résultat de l’accompagnement')} data-testid="pro-case-outcome" aria-required="true" className="w-full rounded-md border border-ada-line-strong p-2" value={closing.outcome} {...fieldA11y('case-close-outcome', closeErr.errors)} onChange={(e) => { setClosing({ ...closing, outcome: e.target.value }); closeErr.clear('case-close-outcome'); }}>
              <option value="">{t('pro:cases.outcome_placeholder', 'Résultat de l’accompagnement…')}</option>{Object.entries(OUTCOME_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <FieldError field="case-close-outcome" errors={closeErr.errors} />
            <label className="block">{t('pro:cases.summary', 'Message à la personne (facultatif)')}<textarea data-testid="pro-case-summary" maxLength={1000} className="mt-1 w-full rounded-md border border-ada-line-strong p-2" value={closing.citizenSummary} onChange={(e) => setClosing({ ...closing, citizenSummary: e.target.value })} /></label>
            <Button type="submit" size="sm" disabled={busy} data-testid="pro-case-close">{t('pro:cases.close', 'Clôturer le dossier')}</Button>
          </form>
        </CardContent></Card>
      ) : null}

      {/* R11 phase B: the sections of the case (episodes, plan, interventions, démarches, coordination, documents, tasks, closure, timeline) */}
      <CaseSections caseId={id} onChanged={load} />
      {data.narrative === 'hds' ? <HdsNotes caseId={id} /> : null}

      <Card><CardHeader><CardTitle className="text-lg">{t('pro:cases.card_history', 'Historique')}</CardTitle></CardHeader><CardContent>
        <ol className="space-y-1 text-sm" data-testid="pro-case-history">{data.events.map((e, i) => <li key={i}>{when(e.at)} — {label(CASE_EVENT_LABELS, e.kind)}{e.toValue ? ` → ${label(CASE_STATUS_LABELS, e.toValue) || e.toValue}` : ''}</li>)}</ol>
      </CardContent></Card>
    </div>
  );
}

/** R11 phase B — deployed: the notes of the case are read at the HDS service (ticket bound to this case), never on this server */
function HdsNotes({ caseId }) {
  const { t } = useT('casework');
  const [notes, setNotes] = useState(null);
  useEffect(() => { listNarratives({ side: 'pro', caseId }).then((m) => setNotes(Object.entries(m).filter(([k]) => k.startsWith('note:')).map(([k, v]) => ({ ref: k, ...v })))).catch(() => setNotes([])); }, [caseId]);
  if (!notes) return <p role="status" className="text-sm text-ada-ink-2">{t('casework:common.loading', 'Chargement…')}</p>;
  return (
    <section aria-labelledby="hds-notes-title" className="space-y-2" data-testid="pro-case-hds-notes">
      <h2 id="hds-notes-title" className="text-lg font-semibold text-ada-ink">{t('casework:notes.hds_title', 'Notes (conservées chez l’hébergeur certifié)')}</h2>
      {notes.length ? <ul className="space-y-2">{notes.map((n) => <li key={n.ref} className="rounded-md border border-ada-line p-2 text-sm"><span className="text-xs text-ada-ink-3">{n.visibility === 'CITIZEN' ? t('casework:notes.citizen', 'Visible par la personne') : t('casework:notes.internal', 'Interne')} · {when(n.at)}</span><p className="whitespace-pre-wrap">{n.body}</p></li>)}</ul>
        : <p className="text-sm text-ada-ink-2">{t('casework:notes.none', 'Aucune note.')}</p>}
    </section>
  );
}
