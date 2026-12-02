// @ts-nocheck
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT, formatDateTime } from '@/i18n';
import { labelOf, useCaseworkLabels } from '@/lib/caseworkLabels';
import { postWithNarrative } from '@/lib/caseworkNarrative';
import { isNotOpenRefusal } from '@/lib/proModules';
import { memberLabel } from '@/lib/memberLabel';

/**
 * R11 phase B — « Suite de l'entretien » on an appointment (directive 01 §3, PRO-01). The professional records the meeting and picks ONE explicit next step;
 * the server decides everything else (api/_services/casework-intake.js): one-off help is recorded and ends there; a follow-up or an accompaniment is only
 * PROPOSED — the person accepts or refuses it in Mon Espace. A retry never duplicates (one idempotency key per form). No field is mandatory except the
 * next step; the summary is factual and goes to the protected store (the HDS service when deployed).
 */
const field = 'w-full rounded-md border border-ada-line bg-ada-surface px-3 py-2 text-sm text-ada-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ada-action';

export default function CaseIntakePanel({ appointmentId }) {
  const { t } = useT('casework');
  const L = useCaseworkLabels();
  const [state, setState] = useState({ loading: true, error: '', notOpen: false, data: null });
  const [form, setForm] = useState({ nextStep: '', channel: 'IN_PERSON', attendance: 'HELD', purposeCode: 'FIRST_MEETING', durationMinutes: '', summary: '', followUpAt: '', personInChargeId: '', caseId: '', sharedItems: ['MEETING_RECORDS', 'PLAN_AND_GOALS'] });
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState(''); const [done, setDone] = useState(null);
  const keyRef = useRef(globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-intake-key`);
  const problemRef = useRef(null);
  const load = useCallback(async () => {
    try { setState({ loading: false, error: '', notOpen: false, data: await proRdvRequest('/api/pro/casework', { query: { view: 'intake', appointment: appointmentId } }) }); }
    catch (e) { setState({ loading: false, notOpen: isNotOpenRefusal(e), error: isNotOpenRefusal(e) ? '' : (e?.payload?.message || t('casework:intake.load_failed', 'Le suivi de cet entretien n’a pas pu être chargé.')), data: null }); }
  }, [appointmentId]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const consented = ['FOLLOW_UP_PROPOSED', 'ONGOING_ACCEPTED'].includes(form.nextStep);

  if (state.loading) return <p role="status" className="text-sm text-ada-ink-2">{t('casework:intake.loading', 'Chargement du suivi de l’entretien…')}</p>;
  if (state.notOpen) return <p className="rounded-md border border-ada-line bg-ada-sunken p-3 text-sm text-ada-ink-2" data-testid="intake-not-open">{t('casework:intake.not_open', 'Le suivi des entretiens n’est pas encore ouvert sur ce service.')}</p>;
  if (state.error) return <p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-sm text-ada-ink">{state.error}</p>;
  const d = state.data;
  if (d.intake || done) {
    const ep = done?.episode || d.intake?.episode; const caseId = done?.caseId || d.intake?.caseId;
    return (
      <section aria-labelledby="intake-title" className="space-y-2" data-testid="intake-recorded">
        <h3 id="intake-title" className="font-semibold text-ada-ink">{t('casework:intake.title', 'Suite de l’entretien')}</h3>
        <p className="text-sm text-ada-ink-2" role="status">
          {ep ? t('casework:intake.recorded', 'Entretien enregistré : {{kind}} — {{status}}.', { kind: labelOf(L.kinds, ep.kind), status: labelOf(L.episodeStatus, ep.status) }) : t('casework:intake.recorded_simple', 'Entretien enregistré.')}
          {ep?.status === 'PROPOSED' ? ` ${t('casework:intake.awaiting_person', 'La personne peut accepter ou refuser la proposition dans son espace ; un refus n’a aucune conséquence sur ses autres démarches.')}` : ''}
        </p>
        {caseId ? <Button asChild size="sm" variant="outline"><Link to={`/pro/dossiers/${encodeURIComponent(caseId)}`} data-testid="intake-open-case">{t('casework:intake.open_case', 'Ouvrir le dossier')}</Link></Button> : null}
      </section>
    );
  }
  if (!d.appointment.hasAccount) {
    return <p className="rounded-md border border-ada-line bg-ada-sunken p-3 text-sm text-ada-ink-2" data-testid="intake-no-account">{t('casework:intake.no_account', 'Ce rendez-vous n’est rattaché à aucun compte : un suivi ne peut pas être ouvert (la personne n’aurait rien à accepter ni à consulter). Vous pouvez lui proposer de créer un compte.')}</p>;
  }
  const choosable = d.candidates.filter((c) => c.id);
  const submit = async (e) => {
    e.preventDefault(); setProblem('');
    if (!form.nextStep) { setProblem(t('casework:intake.choose_next', 'Choisissez la suite donnée à l’entretien.')); problemRef.current?.focus(); return; }
    setBusy(true);
    try {
      const body = { action: 'intake', appointmentId, idempotencyKey: keyRef.current, nextStep: form.nextStep, channel: form.channel, attendance: form.attendance, purposeCode: form.purposeCode,
        durationMinutes: form.durationMinutes === '' ? undefined : Number(form.durationMinutes), summary: form.summary, followUpAt: form.followUpAt ? new Date(form.followUpAt).toISOString() : undefined,
        personInChargeId: form.personInChargeId || undefined, caseId: form.caseId || undefined, sharedItems: consented ? form.sharedItems : undefined };
      const out = await postWithNarrative((b) => proRdvRequest('/api/pro/casework', { method: 'POST', body: b }), body, { mode: d.narrative, side: 'pro', textField: 'summary', visibility: 'INTERNAL' });
      setDone(out);
    } catch (err) { setProblem(err?.payload?.message || err?.serverMessage || t('casework:intake.failed', 'L’entretien n’a pas pu être enregistré. Réessayez : rien ne sera enregistré deux fois.')); problemRef.current?.focus(); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} aria-labelledby="intake-title" className="space-y-4" data-testid="intake-form" noValidate>
      <h3 id="intake-title" className="font-semibold text-ada-ink">{t('casework:intake.title', 'Suite de l’entretien')}</h3>
      <p className="text-sm text-ada-ink-2">{t('casework:intake.intro', 'Rien n’est créé par la seule prise de rendez-vous. Indiquez ce qui s’est passé et la suite choisie : une aide ponctuelle s’arrête là ; un suivi est proposé à la personne, qui l’accepte ou le refuse dans son espace.')}</p>
      <div ref={problemRef} tabIndex={-1} aria-live="assertive">{problem ? <p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-2 text-sm text-ada-ink" data-testid="intake-problem">{problem}</p> : null}</div>
      {d.candidates.length > 1 ? (
        <label className="block space-y-1 text-sm"><span className="font-medium text-ada-ink">{t('casework:intake.which_case', 'Dossier auquel rattacher l’entretien')}</span>
          <select className={field} value={form.caseId} onChange={set('caseId')} data-testid="intake-case">
            <option value="">{t('casework:intake.choose', 'Choisir…')}</option>
            {choosable.map((c) => <option key={c.id} value={c.id}>{t('casework:intake.case_option', 'Dossier {{ref}} ouvert le {{date}}', { ref: c.id.slice(0, 8), date: formatDateTime(c.openedAt) })}</option>)}
          </select></label>) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm"><span className="font-medium text-ada-ink">{t('casework:intake.attendance', 'Présence')}</span>
          <select className={field} value={form.attendance} onChange={set('attendance')}>{Object.entries(L.attendance).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="block space-y-1 text-sm"><span className="font-medium text-ada-ink">{t('casework:intake.channel', 'Canal')}</span>
          <select className={field} value={form.channel} onChange={set('channel')}>{Object.entries(L.channels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="block space-y-1 text-sm"><span className="font-medium text-ada-ink">{t('casework:intake.purpose', 'Objet')}</span>
          <select className={field} value={form.purposeCode} onChange={set('purposeCode')}>{Object.entries(L.purposes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="block space-y-1 text-sm"><span className="font-medium text-ada-ink">{t('casework:intake.duration', 'Durée en minutes (facultatif)')}</span>
          <input type="number" min="0" max="1440" inputMode="numeric" className={field} value={form.durationMinutes} onChange={set('durationMinutes')} /></label>
      </div>
      {d.narrative !== 'refused' ? (
        <label className="block space-y-1 text-sm"><span className="font-medium text-ada-ink">{t('casework:intake.summary', 'Note factuelle de l’entretien (facultative, interne à la structure)')}</span>
          <textarea rows={4} maxLength={4000} className={field} value={form.summary} onChange={set('summary')} aria-describedby="intake-summary-help" data-testid="intake-summary" />
          <span id="intake-summary-help" className="block text-xs text-ada-ink-3">{t('casework:intake.summary_help', 'Les faits utiles au suivi seulement : pas de diagnostic, pas d’information sans lien avec la demande.')}</span></label>) : null}
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-ada-ink">{t('casework:intake.next_step', 'Suite donnée (obligatoire)')}</legend>
        {Object.entries(L.nextSteps).map(([k, v]) => (
          <label key={k} className="flex min-h-11 items-start gap-2 text-sm text-ada-ink"><input type="radio" name="nextStep" value={k} checked={form.nextStep === k} onChange={set('nextStep')} className="mt-1" data-testid={`intake-next-${k}`} />{v}</label>
        ))}
      </fieldset>
      {consented ? (
        <fieldset className="space-y-2 rounded-md border border-ada-line p-3">
          <legend className="px-1 text-sm font-medium text-ada-ink">{t('casework:intake.shared_title', 'Ce que la proposition partage, et pourquoi (montré à la personne)')}</legend>
          {Object.entries(L.sharedItems).map(([k, v]) => (
            <label key={k} className="flex min-h-11 items-start gap-2 text-sm text-ada-ink"><input type="checkbox" className="mt-1" checked={form.sharedItems.includes(k)}
              onChange={(e) => setForm((f) => ({ ...f, sharedItems: e.target.checked ? [...f.sharedItems, k] : f.sharedItems.filter((x) => x !== k) }))} />{v}</label>
          ))}
        </fieldset>) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm"><span className="font-medium text-ada-ink">{t('casework:intake.follow_up_at', 'Date de suivi (facultatif)')}</span>
          <input type="date" className={field} value={form.followUpAt} onChange={set('followUpAt')} /></label>
        <label className="block space-y-1 text-sm"><span className="font-medium text-ada-ink">{t('casework:intake.in_charge', 'Personne en charge (facultatif)')}</span>
          <select className={field} value={form.personInChargeId} onChange={set('personInChargeId')}>
            <option value="">{t('casework:intake.in_charge_none', 'Personne (à attribuer)')}</option>
            {d.members.map((m) => <option key={m.id} value={m.id}>{memberLabel(m, t)}</option>)}
          </select></label>
      </div>
      <Button type="submit" disabled={busy} data-testid="intake-submit">{busy ? t('casework:common.saving', 'Enregistrement…') : t('casework:intake.submit', 'Enregistrer l’entretien')}</Button>
    </form>
  );
}
