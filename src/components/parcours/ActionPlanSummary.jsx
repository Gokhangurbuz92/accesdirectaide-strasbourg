// @ts-nocheck
import { Link } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';
import { datedMarks, parisDay, planOverview } from '@/lib/parcoursFollowup';
import { useJourneyLabels } from '@/lib/journeyLabels';
import { HUMAN_HELP_DIRECTORY } from '@/components/HumanHelpBlock';

const day = (d) => (d ? formatDate(`${String(d).slice(0, 10)}T12:00:00Z`) : '');

/**
 * R11-E (directive 03 §3.2, M06 citizen side; D3-§3.2-01) — « Mon plan d'action »: ONE view over the person's Mon Parcours steps (no second store): the
 * needs (the domains of the reviewed list), what to do now in the person's priority order, what is awaited and from whom, the dated marks kept apart
 * (official deadline with its fiche · announced estimate · own reminder · confirmed submission), what blocks, and what is left unresolved with the
 * ways to continue. Private (the steps are visible only to the person); printable for a phone call, a counter or an assisted session.
 * @param {{ items: any[], typeLabel: (code: string, fallback: string) => string, domainOf: (code: string) => string | null, domainLabel: (d: string) => string, today?: string }} props
 */
export default function ActionPlanSummary({ items, typeLabel, domainOf, domainLabel, today = parisDay() }) {
  const { t } = useT('journey');
  const L = useJourneyLabels();
  const o = planOverview(items, today);
  if (!items.length) return null;
  const title = (i) => typeLabel(i.stepType, i.title);
  const marks = (i) => datedMarks(i).map((m) => `${L.marks[m.kind]} : ${day(m.date)}`).join(' · ');
  const line = (i) => (
    <li key={i.id} className="text-sm" data-testid="plan-line">
      <span className="font-medium text-ada-ink">{title(i)}</span>
      {i.followup?.priority ? <span className="ms-2 rounded-full border border-ada-line px-2 text-xs text-ada-ink-2">{L.priority[i.followup.priority]}</span> : null}
      {i.followup?.whoActs ? <span className="block text-ada-ink-2">{t('journey:plan.who', 'Qui agit : {{who}}', { who: L.whoActs[i.followup.whoActs] })}{i.followup?.awaiting && i.followup.awaiting !== 'NOTHING' ? ` — ${t('journey:plan.awaiting', 'en attente : {{what}}', { what: L.awaiting[i.followup.awaiting].toLowerCase() })}` : ''}</span> : null}
      {i.waiting && i.dependsOn ? <span className="block text-ada-ink-2">{t('journey:plan.after', 'À faire après : {{step}}', { step: i.dependsOn.title })}</span> : null}
      {marks(i) ? <span className="block text-ada-ink-2" data-testid="plan-marks">{marks(i)}</span> : null}
    </li>
  );
  // the needs: steps grouped by the domain of their step type (a step of the former contract goes under « Autres »)
  const groups = new Map();
  for (const i of o.ordered) { const d = domainOf(i.stepType) || ''; if (!groups.has(d)) groups.set(d, []); groups.get(d).push(i); }

  return (
    <section className="space-y-4 rounded-xl border border-ada-line bg-ada-surface p-4" aria-labelledby="action-plan-title" data-testid="action-plan-summary">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="action-plan-title" className="text-lg font-bold text-ada-ink">{t('journey:plan.title', 'Mon plan d’action')}</h2>
          <p className="text-sm text-ada-ink-2">{t('journey:plan.intro', 'Vos démarches par besoin, dans l’ordre que vous choisissez. Ce plan vous aide à vous organiser : il ne dit pas si une aide vous sera accordée, l’organisme décide.')}</p>
        </div>
        <Button type="button" variant="outline" size="sm" className="print:hidden" onClick={() => window.print()} data-testid="plan-print"><Printer className="me-1 h-4 w-4" aria-hidden="true" />{t('journey:plan.print', 'Imprimer mon plan')}</Button>
      </div>
      {o.remindersDue.length ? (
        <div className="rounded-md border border-ada-accent bg-ada-action-soft p-3" data-testid="plan-reminders-due">
          <h3 className="text-sm font-semibold text-ada-ink">{t('journey:plan.reminders_due', 'Vos rappels du jour ou passés')}</h3>
          <ul className="mt-1 space-y-1">{o.remindersDue.map(line)}</ul>
        </div>
      ) : null}
      <div>
        <h3 className="text-sm font-semibold text-ada-ink">{t('journey:plan.needs', 'Mes besoins et mes démarches en cours')}</h3>
        {o.ordered.length ? [...groups.entries()].map(([d, list]) => (
          <div key={d || 'other'} className="mt-2" data-testid="plan-need">
            <p className="text-sm font-semibold text-ada-ink-2">{d ? domainLabel(d) : t('journey:plan.other_need', 'Autres démarches')}</p>
            <ul className="mt-1 space-y-2 ps-3">{list.map(line)}</ul>
          </div>
        )) : <p className="text-sm text-ada-ink-2">{t('journey:plan.nothing_open', 'Aucune démarche en cours.')}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div data-testid="plan-todo"><h3 className="text-sm font-semibold text-ada-ink">{t('journey:plan.todo', 'Ce que je dois faire')}</h3><p className="text-sm text-ada-ink-2">{t('journey:plan.todo_count', '{{n}} démarche(s)', { n: o.toDo.length })}</p></div>
        <div data-testid="plan-awaiting"><h3 className="text-sm font-semibold text-ada-ink">{t('journey:plan.awaited', 'En attente d’une réponse ou d’une autre personne')}</h3><p className="text-sm text-ada-ink-2">{t('journey:plan.todo_count', '{{n}} démarche(s)', { n: o.awaiting.length })}</p></div>
      </div>
      {o.blocked.length ? (
        <div data-testid="plan-blocked">
          <h3 className="text-sm font-semibold text-ada-ink">{t('journey:plan.blocked', 'Ce qui bloque')}</h3>
          <ul className="mt-1 space-y-1">{o.blocked.map((i) => <li key={i.id} className="text-sm"><span className="font-medium text-ada-ink">{title(i)}</span> — {(i.followup?.obstacles || []).map((x) => L.obstacles[x]).join(', ') || t('journey:followup.help', 'J’ai besoin d’aide pour cette étape')}</li>)}</ul>
          <p className="mt-1 text-sm"><Link className="font-medium text-ada-link underline" to={HUMAN_HELP_DIRECTORY}>{t('journey:followup.find_help', 'Trouver une France services')}</Link></p>
        </div>
      ) : null}
      {o.unresolved.length ? (
        <div data-testid="plan-unresolved">
          <h3 className="text-sm font-semibold text-ada-ink">{t('journey:plan.unresolved', 'Besoins pas encore résolus')}</h3>
          <ul className="mt-1 space-y-1">{o.unresolved.map((i) => <li key={i.id} className="text-sm text-ada-ink">{title(i)}</li>)}</ul>
          <p className="mt-1 text-sm text-ada-ink-2">{t('journey:plan.unresolved_next', 'Vous pouvez chercher une autre démarche, demander de l’aide sur place ou contester une décision.')}{' '}
            <Link className="font-medium text-ada-link underline" to="/situation">{t('journey:route.situation', 'Ma situation')}</Link>{' · '}
            <Link className="font-medium text-ada-link underline" to="/situation/contester-decision">{t('journey:plan.contest', 'Contester une décision')}</Link></p>
        </div>
      ) : null}
    </section>
  );
}
