// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SEO from '@/components/SEO';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure } from '@/lib/degradedState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { citizenApi } from '@/lib/citizenApi';
import { useT, formatDate } from '@/i18n';
import { labelOf, useCaseworkLabels } from '@/lib/caseworkLabels';
import { listNarratives, putNarrative } from '@/lib/caseworkNarrative';
import { useFrAttrs } from '@/lib/recordLang';
import ShareChangeBox from '@/components/casework/ShareChangeBox';

/**
 * R11 phase B — « Mes accompagnements » (/compte/accompagnements; directive 01 §3–4, directive 03 M06, M14). What an organisation proposes or does with
 * me: I accept or refuse a proposal (refusing changes nothing else: my other appointments, rights and services stay), I can stop at any time, I see the
 * goals and the actions asked of me, I can say whether I agree with a goal and whether I received what was planned, and I can ask for another
 * professional without any consequence. Internal notes of the team are never shown here.
 */
export default function CompteAccompagnements() {
  const { t } = useT('casework');
  const fr = useFrAttrs();
  const L = useCaseworkLabels();
  const [state, setState] = useState({ loading: true, error: '', auth: false, list: [], narrative: 'sealed-row', changeSharing: false, sharedChanges: {} });
  const [texts, setTexts] = useState({});
  const [msg, setMsg] = useState(''); const [problem, setProblem] = useState(''); const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState({});
  const load = useCallback(async () => {
    try {
      const out = await citizenApi.accompaniments();
      setState({ loading: false, error: '', auth: false, list: out.accompaniments || [], narrative: out.narrative, changeSharing: out.changeSharing === true, sharedChanges: out.sharedChanges || {} });
      if (out.narrative === 'hds') {
        const all = {};
        for (const a of out.accompaniments || []) Object.assign(all, Object.fromEntries(Object.entries(await listNarratives({ side: 'citizen', caseId: a.caseId }).catch(() => ({}))).map(([k, v]) => [`${a.caseId}|${k}`, v.body])));
        setTexts(all);
      }
    } catch (err) {
      // R11-H (AUD-228): a closed function is the neutral « pas encore ouvert », never a red error with « Réessayer »
      const f = classifyFailure(err); if (f.kind === 'NOT_OPEN') { setState({ loading: false, error: '', auth: false, list: [], narrative: 'sealed-row', closed: f }); return; }
      setState({ loading: false, error: err.status === 401 ? t('casework:citizen.login', 'Connectez-vous pour voir vos accompagnements.') : (err.message || t('casework:citizen.failed', 'Vos accompagnements n’ont pas pu être chargés.')), auth: err.status === 401, list: [], narrative: 'sealed-row' }); }
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time
  useEffect(() => { load(); }, [load]);
  const act = async (body, ok) => {
    setBusy(true); setMsg(''); setProblem('');
    try {
      const text = body.comment;
      const out = await citizenApi.accompanimentAction(state.narrative === 'hds' ? { ...body, comment: undefined } : body);
      if (state.narrative === 'hds' && text && out?.narrativeRef) await putNarrative({ side: 'citizen', caseId: body.caseId, ref: out.narrativeRef, visibility: 'CITIZEN', body: text });
      setMsg(ok); await load();
    } catch (err) { setProblem(err.message || t('casework:common.failed', 'Action impossible.')); }
    finally { setBusy(false); }
  };
  const txt = (caseId, value, ref) => value ?? texts[`${caseId}|${ref}`] ?? null;
  const FRAME = 'container mx-auto max-w-3xl space-y-4 px-4 py-8';
  if (state.loading) return <div className={FRAME} role="status">{t('casework:common.loading', 'Chargement…')}</div>;
  return (
    <div className={FRAME} data-testid="compte-accompagnements">
      <SEO title={t('casework:citizen.title', 'Mes accompagnements')} noindex />
      <h1 className="text-2xl font-bold text-ada-ink">{t('casework:citizen.title', 'Mes accompagnements')}</h1>
      <p className="text-ada-ink-2">{t('casework:citizen.intro', 'Une structure peut vous proposer un suivi après un rendez-vous. Vous choisissez : accepter, refuser, ou arrêter plus tard. Refuser ou arrêter ne change rien à vos autres rendez-vous, droits ou démarches.')}</p>
      <p><Link className="underline" to="/compte/documents-accompagnement" data-testid="link-case-documents">{t('casework:citizen.documents_link', 'Documents de mes accompagnements (à lire, à confirmer)')}</Link></p>
      {state.error ? (state.auth
        ? <p className="rounded-md border border-ada-line bg-ada-sunken p-3 text-ada-ink">{state.error} <Link className="underline" to="/auth/login?next=/compte/accompagnements">{t('casework:citizen.sign_in', 'Se connecter')}</Link></p>
        : <p role="alert" className="rounded-md border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{state.error} <Button size="sm" variant="outline" onClick={load}>{t('casework:common.retry', 'Réessayer')}</Button></p>) : null}
      <div aria-live="polite">{msg ? <p role="status" className="rounded-md border border-ada-line bg-ada-sunken p-3 text-ada-ink">{msg}</p> : null}{problem ? <p role="alert" className="text-ada-danger">{problem}</p> : null}</div>
      {state.closed ? <DegradedNotice failure={state.closed} audience="citizen" what={t('casework:citizen.what', 'vos accompagnements')} testId="accompagnements-not-open" /> : null}
      {!state.error && !state.closed && !state.list.length ? <p className="text-ada-ink-2" data-testid="accompagnements-empty">{t('casework:citizen.empty', 'Aucun accompagnement pour le moment.')}</p> : null}
      {state.list.map((a) => (
        <Card key={a.caseId} data-testid="accompagnement">
          <CardHeader><CardTitle className="text-lg"><span {...fr}>{a.organization}</span></CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm text-ada-ink">
            {a.triage ? <p className="text-ada-ink-2">{t('casework:citizen.triage', 'Votre demande a été reçue par la structure : aucun accompagnement n’a encore été proposé.')}</p> : null}
            <p className="text-ada-ink-2">{a.contact ? t('casework:citizen.contact', 'Votre contact : {{name}}', { name: a.contact.displayName }) : t('casework:citizen.no_contact', 'Pas de personne de contact désignée pour l’instant.')}</p>
            {a.episodes.filter((e) => e.kind !== 'TRIAGE').map((e) => (
              <div key={e.id} className="rounded-md border border-ada-line p-3" data-testid="accompagnement-episode">
                <p className="font-semibold">{labelOf(L.kinds, e.kind)} — {labelOf(L.episodeStatus, e.status)}{e.closureReasonCode ? ` (${labelOf(L.closureReasons, e.closureReasonCode)})` : ''}</p>
                <p className="text-ada-ink-2">{t('casework:citizen.since', 'Depuis le {{date}}', { date: formatDate(e.openedAt) })}</p>
                {e.canAnswer ? (
                  <div className="mt-2 space-y-2">
                    {a.sharedItems.length ? (<><p className="font-medium">{t('casework:citizen.shared', 'Si vous acceptez, la structure tiendra à jour pour votre suivi :')}</p>
                      <ul className="list-disc ps-5">{a.sharedItems.map((k) => <li key={k}>{labelOf(L.sharedItems, k)}</li>)}</ul></>) : null}
                    <p className="text-ada-ink-2">{t('casework:citizen.no_documents', 'Vos documents personnels ne sont pas partagés : vous choisissez vous-même ce que vous partagez, quand vous le voulez.')}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={busy} data-testid="accompagnement-accept" onClick={() => act({ action: 'decide', episodeId: e.id, decision: 'accept' }, t('casework:citizen.accepted', 'Vous avez accepté. Vous pouvez arrêter à tout moment.'))}>{t('casework:citizen.accept', 'Accepter')}</Button>
                      <Button variant="outline" disabled={busy} data-testid="accompagnement-refuse" onClick={() => act({ action: 'decide', episodeId: e.id, decision: 'refuse' }, t('casework:citizen.refused', 'Vous avez refusé. Cela ne change rien à vos autres démarches.'))}>{t('casework:citizen.refuse', 'Refuser')}</Button>
                    </div>
                  </div>) : null}
                {e.canWithdraw ? <Button className="mt-2" size="sm" variant="outline" disabled={busy} data-testid="accompagnement-withdraw" onClick={() => act({ action: 'withdraw', episodeId: e.id }, t('casework:citizen.withdrawn', 'L’accompagnement est terminé à votre demande. Vos autres démarches continuent.'))}>{t('casework:citizen.withdraw', 'Arrêter cet accompagnement')}</Button> : null}
              </div>))}
            {a.goals.length ? (
              <section aria-label={t('casework:citizen.goals', 'Objectifs')} className="space-y-2">
                <h2 className="font-semibold">{t('casework:citizen.goals', 'Objectifs')}</h2>
                {a.goals.map((g) => (
                  <div key={g.goalKey} className="rounded-md border border-ada-line p-2">
                    <p>{txt(a.caseId, g.label, g.ref) || t('casework:citizen.goal_untitled', 'Objectif')} — {labelOf(L.goalStatuses, g.status)} · {labelOf(L.agreement, g.agreement)}</p>
                    <label className="mt-1 block"><span className="block text-ada-ink-2">{t('casework:citizen.comment', 'Votre avis (facultatif)')}</span>
                      <textarea rows={2} maxLength={1000} className="w-full rounded-md border border-ada-line bg-ada-surface p-2" value={comment[g.goalKey] || ''} onChange={(ev) => setComment({ ...comment, [g.goalKey]: ev.target.value })} /></label>
                    <div className="mt-1 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: 'goal', caseId: a.caseId, goalKey: g.goalKey, agreement: 'AGREED', comment: comment[g.goalKey] }, t('casework:citizen.goal_saved', 'Votre avis est enregistré.'))}>{t('casework:citizen.agree', 'Je suis d’accord')}</Button>
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: 'goal', caseId: a.caseId, goalKey: g.goalKey, agreement: 'DISAGREED', comment: comment[g.goalKey] }, t('casework:citizen.goal_saved', 'Votre avis est enregistré.'))}>{t('casework:citizen.disagree', 'Je ne suis pas d’accord')}</Button>
                      <label className="min-w-0 max-w-full text-ada-ink-2"><span className="sr-only">{t('casework:citizen.achieved_q', 'Cet objectif est-il atteint pour vous ?')}</span>
                        <select className="w-full max-w-full rounded-md border border-ada-line bg-ada-surface p-1" disabled={busy} value="" onChange={(ev) => ev.target.value && act({ action: 'confirm', caseId: a.caseId, dimension: 'GOAL_ACHIEVEMENT', goalKey: g.goalKey, valueCode: ev.target.value }, t('casework:citizen.confirmed', 'Merci, votre réponse est enregistrée à côté de celle de la structure.'))}>
                          <option value="">{t('casework:citizen.achieved_q', 'Cet objectif est-il atteint pour vous ?')}</option>{['ACHIEVED', 'PARTLY_ACHIEVED', 'NOT_ACHIEVED', 'UNKNOWN', 'PREFER_NOT_TO_SAY'].map((k) => <option key={k} value={k}>{L.achievement[k]}</option>)}
                        </select></label>
                    </div>
                  </div>))}
              </section>) : null}
            {a.tasks.length ? (
              <section aria-label={t('casework:citizen.tasks', 'Ce qui vous est proposé de faire')} className="space-y-1">
                <h2 className="font-semibold">{t('casework:citizen.tasks', 'Ce qui vous est proposé de faire')}</h2>
                <ul className="space-y-1">{a.tasks.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center justify-between gap-2"><span>{labelOf(L.taskTypes, x.type)}{txt(a.caseId, x.detail, x.ref) ? ` — ${txt(a.caseId, x.detail, x.ref)}` : ''}{x.dueAt ? ` · ${formatDate(x.dueAt)}` : ''} · {labelOf(L.taskStatuses, x.status)}</span>
                    {x.status !== 'CANCELLED' ? <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: 'task', taskId: x.id, done: x.status !== 'DONE' }, t('casework:citizen.task_saved', 'C’est noté.'))}>{x.status === 'DONE' ? t('casework:citizen.task_undo', 'Pas encore fait') : t('casework:citizen.task_done', 'C’est fait')}</Button> : null}</li>))}</ul>
              </section>) : null}
            {a.contacts.length ? (
              <section aria-label={t('casework:citizen.messages', 'Ce que la structure a écrit pour vous')} className="space-y-1">
                <h2 className="font-semibold">{t('casework:citizen.messages', 'Ce que la structure a écrit pour vous')}</h2>
                <ul>{a.contacts.map((x) => <li key={x.id}>{formatDate(x.at)} · {labelOf(L.channels, x.channel)}{txt(a.caseId, x.summary, x.ref) ? ` — ${txt(a.caseId, x.summary, x.ref)}` : ''}</li>)}</ul>
              </section>) : null}
            {a.live ? (
              <div className="space-y-1">
                <label className="block"><span className="sr-only">{t('casework:citizen.received_q', 'Avez-vous reçu l’aide prévue ?')}</span>
                  <select className="w-full max-w-full rounded-md border border-ada-line bg-ada-surface p-1" disabled={busy} value="" onChange={(ev) => ev.target.value && act({ action: 'confirm', caseId: a.caseId, dimension: 'CITIZEN_REPORTED_RECEIPT', valueCode: ev.target.value }, t('casework:citizen.confirmed', 'Merci, votre réponse est enregistrée à côté de celle de la structure.'))}>
                    <option value="">{t('casework:citizen.received_q', 'Avez-vous reçu l’aide prévue ?')}</option>
                    <option value="RECEIVED">{t('casework:citizen.r_yes', 'Oui')}</option><option value="PARTLY_RECEIVED">{t('casework:citizen.r_partly', 'En partie')}</option><option value="NOT_RECEIVED">{t('casework:citizen.r_no', 'Non')}</option><option value="PREFER_NOT_TO_SAY">{t('casework:achv.prefer_not', 'Je préfère ne pas répondre')}</option>
                  </select></label>
                {a.changeRequested ? <p className="text-ada-ink-2">{t('casework:citizen.change_pending', 'Votre demande de changement de professionnel·le est en cours d’examen par la structure.')}</p>
                  : <Button size="sm" variant="ghost" disabled={busy} data-testid="accompagnement-other-pro" onClick={() => act({ action: 'other_professional', caseId: a.caseId }, t('casework:citizen.change_sent', 'Votre demande est transmise aux responsables de la structure, sans conséquence pour votre suivi.'))}>{t('casework:citizen.change', 'Demander un·e autre professionnel·le')}</Button>}
              </div>) : null}
            {a.live && state.changeSharing ? <ShareChangeBox organization={a.organization} caseId={a.caseId} shared={state.sharedChanges[a.caseId] || []} busy={busy} onSend={act} /> : null}
          </CardContent>
        </Card>))}
    </div>
  );
}
