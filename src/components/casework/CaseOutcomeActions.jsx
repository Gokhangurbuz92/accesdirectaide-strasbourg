// @ts-nocheck
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/i18n';
import { labelOf } from '@/lib/caseworkLabels';

/**
 * R11-H (AUD-220) — the « Bilan & fin » actions that had a server route but no screen (api/_handlers/pro/casework.js):
 *   outcome              a result observed during the accompaniment: the service actually given (SERVICE_DELIVERED, professional or partner source)
 *                        or one goal's achievement (GOAL_ACHIEVEMENT) — feeds the pilotage rows out.service_delivered / out.goal_achievement_professional;
 *   observation_correct  a correction of a professional / partner observation (a new row pointing at it; the person's own answer is never changed here);
 *   link_appointment     one of the person's appointments at this structure linked to the case.
 * Codes only; every rule stays server-side (a refusal is said with the server's reason by `run`).
 */
const ctl = 'w-full rounded-md border border-ada-line bg-ada-surface px-2 py-1.5 text-sm text-ada-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ada-action';
const CORRECTABLE = ['SERVICE_DELIVERED', 'GOAL_ACHIEVEMENT', 'CLOSURE_REASON'];

export default function CaseOutcomeActions({ s, L, t, busy, run }) {
  const served = {
    DELIVERED: t('casework:outcome.delivered', 'Service rendu'), PARTLY_DELIVERED: t('casework:outcome.partly_delivered', 'Service rendu en partie'),
    NOT_DELIVERED: t('casework:outcome.not_delivered', 'Service non rendu'), UNKNOWN: t('casework:outcome.unknown', 'Inconnu'),
  };
  const dims = { SERVICE_DELIVERED: t('casework:outcome.dim_service', 'Service rendu'), GOAL_ACHIEVEMENT: t('casework:outcome.dim_goal', 'Objectif'), CLOSURE_REASON: t('casework:outcome.dim_closure', 'Motif de fin') };
  const valuesOf = (dim) => (dim === 'SERVICE_DELIVERED' ? served : dim === 'GOAL_ACHIEVEMENT' ? L.achievement : L.closureReasons);
  const goals = (s.plan?.goals || []).filter((g) => g.status !== 'ABANDONED');
  const [o, setO] = useState({ dimension: 'SERVICE_DELIVERED', valueCode: 'DELIVERED', source: 'PROFESSIONAL', goalKey: '' });
  const correctable = (s.observations || []).filter((x) => CORRECTABLE.includes(x.dimension) && x.source !== 'CITIZEN');
  const [c, setC] = useState({ observationId: '', valueCode: '', correctionReasonCode: 'WRONG_STATUS' });
  const target = correctable.find((x) => x.id === c.observationId);
  const [appt, setAppt] = useState('');
  const record = (e) => {
    e.preventDefault();
    run({ action: 'outcome', dimension: o.dimension, valueCode: o.valueCode, ...(o.dimension === 'GOAL_ACHIEVEMENT' ? { goalKey: o.goalKey } : { source: o.source }) },
      t('casework:outcome.recorded', 'Résultat enregistré. Il s’ajoute à l’historique, rien n’est effacé.'));
  };
  const correct = (e) => {
    e.preventDefault();
    run({ action: 'observation_correct', observationId: c.observationId, valueCode: c.valueCode, correctionReasonCode: c.correctionReasonCode },
      t('casework:outcome.corrected', 'Correction enregistrée : l’ancienne valeur reste visible dans l’historique.')).then((ok) => { if (ok) setC({ ...c, observationId: '', valueCode: '' }); });
  };
  return (
    <div className="space-y-4 border-t border-ada-line pt-3 text-sm" data-testid="case-outcome-actions">
      <form onSubmit={record} className="space-y-2" aria-labelledby="case-outcome-h">
        <h3 id="case-outcome-h" className="font-semibold text-ada-ink">{t('casework:outcome.title', 'Résultat observé')}</h3>
        <p className="text-ada-ink-2">{t('casework:outcome.intro', 'À noter quand vous le constatez, pas seulement à la fin. Un rendez-vous pris ou une orientation envoyée ne sont pas un service rendu.')}</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="space-y-1"><span className="block font-medium">{t('casework:outcome.what', 'Ce qui est observé')}</span>
            <select className={ctl} value={o.dimension} data-testid="outcome-dimension"
              onChange={(e) => setO({ ...o, dimension: e.target.value, valueCode: e.target.value === 'SERVICE_DELIVERED' ? 'DELIVERED' : 'UNKNOWN', goalKey: goals[0]?.goalKey || '' })}>
              <option value="SERVICE_DELIVERED">{dims.SERVICE_DELIVERED}</option>
              {goals.length ? <option value="GOAL_ACHIEVEMENT">{dims.GOAL_ACHIEVEMENT}</option> : null}
            </select></label>
          {o.dimension === 'GOAL_ACHIEVEMENT' ? (
            <label className="space-y-1"><span className="block font-medium">{t('casework:outcome.goal', 'Objectif')}</span>
              <select className={ctl} value={o.goalKey} onChange={(e) => setO({ ...o, goalKey: e.target.value })} required>
                {goals.map((g) => <option key={g.goalKey} value={g.goalKey}>{t('casework:outcome.goal_n', 'Objectif v{{v}} ({{status}})', { v: g.version, status: labelOf(L.goalStatuses, g.status) })}</option>)}
              </select></label>
          ) : (
            <label className="space-y-1"><span className="block font-medium">{t('casework:outcome.source', 'Selon')}</span>
              <select className={ctl} value={o.source} onChange={(e) => setO({ ...o, source: e.target.value })}>
                <option value="PROFESSIONAL">{t('casework:outcome.src_pro', 'Moi (professionnel·le)')}</option><option value="PARTNER">{t('casework:outcome.src_partner', 'Le partenaire qui a rendu le service')}</option>
              </select></label>
          )}
          <label className="space-y-1"><span className="block font-medium">{t('casework:outcome.value', 'Résultat')}</span>
            <select className={ctl} value={o.valueCode} data-testid="outcome-value" onChange={(e) => setO({ ...o, valueCode: e.target.value })}>
              {Object.entries(o.dimension === 'SERVICE_DELIVERED' ? served : L.achievement).filter(([k]) => k !== 'PREFER_NOT_TO_SAY').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>
        </div>
        <Button type="submit" size="sm" disabled={busy || (o.dimension === 'GOAL_ACHIEVEMENT' && !o.goalKey)} data-testid="outcome-submit">{t('casework:outcome.submit', 'Enregistrer le résultat')}</Button>
      </form>

      {correctable.length ? (
        <form onSubmit={correct} className="space-y-2" aria-labelledby="case-correct-h">
          <h3 id="case-correct-h" className="font-semibold text-ada-ink">{t('casework:outcome.correct_title', 'Corriger un résultat enregistré')}</h3>
          <p className="text-ada-ink-2">{t('casework:outcome.correct_intro', 'La réponse de la personne ne se corrige pas ici : enregistrez votre propre observation, les deux restent visibles.')}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="space-y-1"><span className="block font-medium">{t('casework:outcome.which', 'Résultat à corriger')}</span>
              <select className={ctl} value={c.observationId} data-testid="correct-observation" onChange={(e) => setC({ ...c, observationId: e.target.value, valueCode: '' })} required>
                <option value="">{t('casework:intake.choose', 'Choisir…')}</option>
                {correctable.map((x) => <option key={x.id} value={x.id}>{formatDateTime(x.observedAt)} · {dims[x.dimension]} · {labelOf(valuesOf(x.dimension), x.valueCode)}</option>)}
              </select></label>
            <label className="space-y-1"><span className="block font-medium">{t('casework:outcome.new_value', 'Valeur juste')}</span>
              <select className={ctl} value={c.valueCode} data-testid="correct-value" onChange={(e) => setC({ ...c, valueCode: e.target.value })} required disabled={!target}>
                <option value="">{t('casework:intake.choose', 'Choisir…')}</option>
                {target ? Object.entries(valuesOf(target.dimension)).filter(([k]) => k !== 'PREFER_NOT_TO_SAY' && k !== target.valueCode).map(([k, v]) => <option key={k} value={k}>{v}</option>) : null}
              </select></label>
            <label className="space-y-1"><span className="block font-medium">{t('casework:contacts.why', 'Ce qui est corrigé')}</span>
              <select className={ctl} value={c.correctionReasonCode} onChange={(e) => setC({ ...c, correctionReasonCode: e.target.value })}>
                {Object.entries(L.corrections).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></label>
          </div>
          <Button type="submit" size="sm" variant="outline" disabled={busy || !c.observationId || !c.valueCode} data-testid="correct-submit">{t('casework:outcome.correct_submit', 'Enregistrer la correction')}</Button>
        </form>
      ) : null}

      {s.linkable?.length ? (
        <form onSubmit={(e) => { e.preventDefault(); run({ action: 'link_appointment', appointmentId: appt }, t('casework:outcome.linked', 'Rendez-vous rattaché au dossier.')).then((ok) => { if (ok) setAppt(''); }); }}
          className="space-y-2" aria-labelledby="case-link-h">
          <h3 id="case-link-h" className="font-semibold text-ada-ink">{t('casework:outcome.link_title', 'Rattacher un rendez-vous de la personne')}</h3>
          <label className="block space-y-1"><span className="block font-medium">{t('casework:outcome.appointment', 'Rendez-vous')}</span>
            <select className={ctl} value={appt} data-testid="link-appointment" onChange={(e) => setAppt(e.target.value)} required>
              <option value="">{t('casework:intake.choose', 'Choisir…')}</option>
              {s.linkable.map((a) => <option key={a.id} value={a.id}>{formatDateTime(a.startAt)} · {a.status}</option>)}
            </select></label>
          <Button type="submit" size="sm" variant="outline" disabled={busy || !appt} data-testid="link-submit">{t('casework:outcome.link', 'Rattacher')}</Button>
        </form>
      ) : null}
    </div>
  );
}
