// @ts-nocheck
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';
import { HUMAN_HELP_DIRECTORY } from '@/components/HumanHelpBlock';
import { SESSION_MINUTES, STEPS_PER_SESSION, effortPlan, moveStep } from '@/lib/effortBudget';
import { parisDay } from '@/lib/parcoursFollowup';

const day = (d) => (d ? formatDate(`${String(d).slice(0, 10)}T12:00:00Z`) : '');

/**
 * R12.1 D1-§11B-17 — « Mon rythme »: the person chooses how many steps she takes on at a time and an indicative session length; the plan shows the next
 * chunk, keeps the rest visible, lists EVERY official deadline with its date (urgent ones marked), lets her change the order, and always offers human help.
 * The choice stays in this page: nothing is sent or stored, and nothing about the person is concluded from it (src/lib/effortBudget.js).
 * @param {{ items: any[], typeLabel: (code: string, fallback: string) => string, today?: string }} props
 */
export default function EffortBudget({ items, typeLabel, today = parisDay() }) {
  const { t } = useT('journey');
  const uid = useId();
  const [budget, setBudget] = useState({ perSession: 1, minutes: 20, order: [] });
  const plan = effortPlan(items, budget, today);
  if (!plan.now.length && !plan.deadlines.length) return null;
  const shown = [...plan.now, ...plan.later].map((i) => i.id);
  const move = (id, delta) => setBudget((b) => ({ ...b, order: moveStep(shown, id, delta) }));
  const title = (i) => typeLabel(i.stepType, i.title);
  const line = (i, idx) => (
    <li key={i.id} className="flex flex-wrap items-center gap-2 text-sm" data-testid="effort-step">
      <span className="font-medium text-ada-ink">{title(i)}</span>
      <Button type="button" size="sm" variant="outline" disabled={idx === 0} onClick={() => move(i.id, -1)} aria-label={t('journey:effort.up', 'Monter « {{step}} »', { step: title(i) })} data-testid={`effort-up-${i.id}`}>↑</Button>
      <Button type="button" size="sm" variant="outline" disabled={idx === shown.length - 1} onClick={() => move(i.id, 1)} aria-label={t('journey:effort.down', 'Descendre « {{step}} »', { step: title(i) })} data-testid={`effort-down-${i.id}`}>↓</Button>
    </li>
  );

  return (
    <section className="space-y-3 rounded-xl border border-ada-line bg-ada-surface p-4" aria-labelledby={`${uid}-t`} data-testid="effort-budget">
      <h2 id={`${uid}-t`} className="text-lg font-bold text-ada-ink">{t('journey:effort.title', 'Mon rythme')}</h2>
      <p className="text-sm text-ada-ink-2">{t('journey:effort.intro', 'Choisissez combien de démarches vous voulez faire à la fois et combien de temps vous voulez y passer. Ce choix reste sur cette page : il n’est pas enregistré et ne dit rien de vous.')}</p>
      <div className="flex flex-wrap gap-4">
        <div>
          <label htmlFor={`${uid}-n`} className="block text-sm font-medium text-ada-ink">{t('journey:effort.per_session', 'Démarches à la fois')}</label>
          <select id={`${uid}-n`} data-testid="effort-per-session" className="mt-1 rounded-md border border-ada-line p-2" value={budget.perSession} onChange={(e) => setBudget((b) => ({ ...b, perSession: Number(e.target.value) }))}>
            {STEPS_PER_SESSION.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${uid}-m`} className="block text-sm font-medium text-ada-ink">{t('journey:effort.minutes', 'Temps par séance (indicatif)')}</label>
          <select id={`${uid}-m`} data-testid="effort-minutes" className="mt-1 rounded-md border border-ada-line p-2" value={budget.minutes} onChange={(e) => setBudget((b) => ({ ...b, minutes: Number(e.target.value) }))}>
            {SESSION_MINUTES.map((n) => <option key={n} value={n}>{t('journey:effort.minutes_n', '{{n}} minutes', { n })}</option>)}
          </select>
        </div>
      </div>
      {plan.deadlines.length ? (
        <div className="rounded-md border border-ada-accent bg-ada-action-soft p-3" data-testid="effort-deadlines">
          <h3 className="text-sm font-semibold text-ada-ink">{t('journey:effort.deadlines', 'Toutes vos dates limites officielles')}</h3>
          <ul className="mt-1 space-y-1">
            {plan.deadlines.map((d) => (
              <li key={d.id} className="text-sm" data-testid="effort-deadline">
                {d.title} — {day(d.date)}
                {d.overdue ? <strong className="ms-2" data-testid="effort-overdue">{t('journey:effort.overdue', 'date passée : contactez l’organisme ou une personne qui peut vous aider')}</strong>
                  : d.urgent ? <strong className="ms-2" data-testid="effort-urgent">{t('journey:effort.urgent', 'urgent')}</strong> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {plan.now.length ? (
        <div>
          <h3 className="text-sm font-semibold text-ada-ink">{t('journey:effort.now', 'Maintenant')}</h3>
          <ul className="mt-1 space-y-2" data-testid="effort-now">{plan.now.map((i, k) => line(i, k))}</ul>
        </div>
      ) : null}
      {plan.later.length ? (
        <div>
          <h3 className="text-sm font-semibold text-ada-ink">{t('journey:effort.later', 'Ensuite, quand vous le souhaitez')}</h3>
          <ul className="mt-1 space-y-2" data-testid="effort-later">{plan.later.map((i, k) => line(i, k + plan.now.length))}</ul>
        </div>
      ) : null}
      <p className="text-sm">
        {t('journey:effort.help', 'C’est trop ? Une personne peut faire les démarches avec vous.')}{' '}
        <Link className="font-medium text-ada-link underline" to={HUMAN_HELP_DIRECTORY} data-testid="effort-help">{t('journey:effort.help_link', 'Trouver une aide humaine près de chez vous')}</Link>
      </p>
    </section>
  );
}
