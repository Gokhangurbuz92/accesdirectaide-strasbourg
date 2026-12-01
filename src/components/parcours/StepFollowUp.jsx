// @ts-nocheck
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { citizenApi } from '@/lib/citizenApi';
import { formatDate, useT } from '@/i18n';
import { FOLLOWUP_ACTORS, FOLLOWUP_AWAITING, FOLLOWUP_CHANNELS, FOLLOWUP_DOCUMENTS, FOLLOWUP_OBSTACLES, FOLLOWUP_PRIORITIES, parisDay } from '@/lib/parcoursFollowup';
import { useJourneyLabels } from '@/lib/journeyLabels';
import useSaveQueue from '@/hooks/useSaveQueue';
import { HUMAN_HELP_DIRECTORY } from '@/components/HumanHelpBlock';
import SaveStateNote from './SaveStateNote';

/** the keys saved together on every change (submittedOn is saved apart, with the person's confirmation) */
const KEYS = ['priority', 'whoActs', 'awaiting', 'documents', 'channel', 'obstacles', 'remindOn', 'expectedBy', 'helpWanted'];
const full = (f) => Object.fromEntries(KEYS.map((k) => [k, k === 'obstacles' ? (f.obstacles && f.obstacles.length ? f.obstacles : null) : k === 'helpWanted' ? (f.helpWanted ? true : null) : (f[k] || null)]));
const day = (d) => (d ? formatDate(`${d}T12:00:00Z`) : '');

/**
 * R11-E (directive 03 §3.2, §3.5, §3.6; capability citizen.action_plan) — « Mon suivi » of ONE Mon Parcours step: every field is a choice from a closed list
 * or a date (no free text), saved on the server as soon as it changes (src/hooks/useSaveQueue.js: visible state, one request at a time, in-memory retry
 * after a network loss — nothing in browser storage). Three dates are kept apart: the OFFICIAL deadline (with its fiche, set above), the date ANNOUNCED
 * to the person (an estimate) and the person's own REMINDER. « Déposée » is recorded only when the person confirms they did it themselves. After an
 * unfavourable answer, the appeal routes of the reviewed list (RECOURS_ADMINISTRATIF, official fiches) and the « contester une décision » situation
 * are offered — never a promise of outcome.
 * @param {{ item: any, items: any[], onSaved?: () => void }} props
 */
export default function StepFollowUp({ item, items, onSaved }) {
  const { t } = useT('journey');
  const L = useJourneyLabels();
  const uid = useId();
  const [f, setF] = useState(() => ({ ...(item.followup || {}) }));
  const [submit, setSubmit] = useState({ date: item.followup?.submittedOn || '', confirmed: false });
  const [dep, setDep] = useState(item.dependsOn?.id || '');
  const queue = useSaveQueue(async (payload) => { const out = await citizenApi.parcoursFollowup(item.id, payload.followup, payload.extra || {}); onSaved?.(); return out; });
  const change = (patch) => { const next = { ...f, ...patch }; setF(next); void queue.save({ followup: full(next) }); };
  const others = (items || []).filter((x) => x.id !== item.id);
  const select = (key, values, labels, none) => (
    <div>
      <label htmlFor={`${uid}-${key}`} className="block text-sm font-medium text-ada-ink">{none}</label>
      <select id={`${uid}-${key}`} data-testid={`followup-${key}`} className="mt-1 w-full rounded-md border border-ada-line p-2" value={f[key] || ''} onChange={(e) => change({ [key]: e.target.value || null })}>
        <option value="">{t('journey:followup.not_set', '— Non renseigné —')}</option>
        {values.map((v) => <option key={v} value={v}>{labels[v]}</option>)}
      </select>
    </div>
  );
  const negative = item.status === 'DECISION_NEGATIVE';

  return (
    <section className="space-y-3 rounded-md border border-ada-line bg-ada-sunken p-3" aria-labelledby={`${uid}-title`} data-testid="step-followup">
      <h3 id={`${uid}-title`} className="text-sm font-semibold text-ada-ink">{t('journey:followup.title', 'Mon suivi de cette démarche')}</h3>
      <p className="text-xs text-ada-ink-2">{t('journey:followup.private', 'Visible par vous seul. Choisissez dans les listes : aucun texte libre n’est enregistré.')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {select('priority', FOLLOWUP_PRIORITIES, L.priority, t('journey:followup.priority', 'Ma priorité'))}
        {select('whoActs', FOLLOWUP_ACTORS, L.whoActs, t('journey:followup.who', 'Qui doit agir maintenant ?'))}
        {select('awaiting', FOLLOWUP_AWAITING, L.awaiting, t('journey:followup.awaiting', 'J’attends'))}
        {select('documents', FOLLOWUP_DOCUMENTS, L.documents, t('journey:followup.documents', 'Mes documents'))}
        {select('channel', FOLLOWUP_CHANNELS, L.channel, t('journey:followup.channel', 'Comment je fais cette démarche'))}
        <div>
          <label htmlFor={`${uid}-dep`} className="block text-sm font-medium text-ada-ink">{t('journey:followup.depends', 'À faire après')}</label>
          <select id={`${uid}-dep`} data-testid="followup-depends" className="mt-1 w-full rounded-md border border-ada-line p-2" value={dep}
            onChange={(e) => { const v = e.target.value; setDep(v); void queue.save({ followup: full(f), extra: { dependsOnItemId: v || null } }); }}>
            <option value="">{t('journey:followup.depends_none', 'Aucune autre étape')}</option>
            {others.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
        </div>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-ada-ink">{t('journey:followup.obstacles', 'Ce qui me bloque (facultatif)')}</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          {FOLLOWUP_OBSTACLES.map((o) => (
            <label key={o} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" data-testid={`followup-obstacle-${o}`} checked={(f.obstacles || []).includes(o)}
                onChange={(e) => change({ obstacles: e.target.checked ? [...(f.obstacles || []), o] : (f.obstacles || []).filter((x) => x !== o) })} />
              {L.obstacles[o]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex min-h-11 items-center gap-2 text-sm font-medium text-ada-ink">
        <input type="checkbox" data-testid="followup-help" checked={Boolean(f.helpWanted)} onChange={(e) => change({ helpWanted: e.target.checked })} />
        {t('journey:followup.help', 'J’ai besoin d’aide pour cette étape')}
      </label>
      {f.helpWanted || (f.obstacles || []).length ? (
        <p className="text-sm text-ada-ink-2" data-testid="followup-alternatives">
          {t('journey:followup.alternatives', 'Autres façons de faire : sur place avec une personne, par téléphone ou par courrier.')}{' '}
          <Link className="font-medium text-ada-link underline" to={HUMAN_HELP_DIRECTORY}>{t('journey:followup.find_help', 'Trouver une France services')}</Link>{' · '}
          <Link className="font-medium text-ada-link underline" to="/par-ou-commencer#assisted">{t('journey:followup.other_help', 'Autres aides pour faire vos démarches')}</Link>
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${uid}-exp`} className="block text-sm font-medium text-ada-ink">{L.marks.estimate}</label>
          <p id={`${uid}-exp-hint`} className="text-xs text-ada-ink-2">{t('journey:followup.estimate_hint', 'Une date qu’on vous a annoncée. Ce n’est pas un délai officiel.')}</p>
          <input id={`${uid}-exp`} aria-describedby={`${uid}-exp-hint`} type="date" data-testid="followup-expected" className="mt-1 w-full rounded-md border border-ada-line p-2" value={f.expectedBy || ''} onChange={(e) => change({ expectedBy: e.target.value || null })} />
        </div>
        <div>
          <label htmlFor={`${uid}-rem`} className="block text-sm font-medium text-ada-ink">{L.marks.reminder}</label>
          <p id={`${uid}-rem-hint`} className="text-xs text-ada-ink-2">{t('journey:followup.reminder_hint', 'Le jour où vous voulez relancer ou vérifier. Il s’affiche dans votre plan, rien n’est envoyé.')}</p>
          <input id={`${uid}-rem`} aria-describedby={`${uid}-rem-hint`} type="date" data-testid="followup-remind" className="mt-1 w-full rounded-md border border-ada-line p-2" value={f.remindOn || ''} onChange={(e) => change({ remindOn: e.target.value || null })} />
        </div>
      </div>
      <form className="space-y-2 rounded-md border border-ada-line bg-ada-surface p-3" data-testid="followup-submitted"
        onSubmit={(e) => { e.preventDefault(); if (!submit.confirmed || !submit.date) return; void queue.save({ followup: { ...full(f), submittedOn: submit.date }, extra: { confirmSubmitted: true } }).then(() => setSubmit((s) => ({ ...s, confirmed: false }))); }}>
        <p className="text-sm font-medium text-ada-ink">{f.submittedOn || item.followup?.submittedOn
          ? t('journey:followup.submitted_on', 'Vous avez indiqué avoir déposé cette démarche le {{date}}.', { date: day(item.followup?.submittedOn || f.submittedOn) })
          : t('journey:followup.submitted_none', 'Vous n’avez pas indiqué avoir déposé cette démarche.')}</p>
        <label htmlFor={`${uid}-sub`} className="block text-sm text-ada-ink">{t('journey:followup.submitted_date', 'Date à laquelle j’ai déposé la démarche')}</label>
        <input id={`${uid}-sub`} type="date" max={parisDay()} data-testid="followup-submitted-date" className="w-full rounded-md border border-ada-line p-2 sm:w-auto" value={submit.date} onChange={(e) => setSubmit({ ...submit, date: e.target.value })} />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" data-testid="followup-submitted-confirm" checked={submit.confirmed} onChange={(e) => setSubmit({ ...submit, confirmed: e.target.checked })} />
          {t('journey:followup.submitted_confirm', 'Je confirme avoir déposé moi-même cette démarche (AccesDirectAide ne dépose rien à ma place).')}
        </label>
        <Button type="submit" size="sm" variant="outline" disabled={!submit.confirmed || !submit.date || queue.state === 'saving'} data-testid="followup-submitted-save">{t('journey:followup.submitted_save', 'Enregistrer le dépôt')}</Button>
      </form>
      {negative ? (
        <div className="rounded-md border border-ada-line bg-ada-surface p-3 text-sm" data-testid="followup-appeal">
          <p className="font-medium text-ada-ink">{t('journey:followup.appeal_title', 'Réponse défavorable : ce que vous pouvez faire')}</p>
          <p className="mt-1 text-ada-ink-2">{t('journey:followup.appeal_body', 'Vous pouvez demander des explications à l’organisme, corriger ou compléter votre dossier, ou contester la décision. Les recours et leurs délais sont décrits dans les fiches officielles : l’organisme ou le juge décide.')}</p>
          <p className="mt-1"><Link className="font-medium text-ada-link underline" to="/situation/contester-decision" data-testid="followup-appeal-link">{t('journey:followup.appeal_link', 'Contester une décision : les démarches et les fiches officielles')}</Link></p>
        </div>
      ) : null}
      <SaveStateNote queue={queue} testid="followup-save-state" />
    </section>
  );
}
