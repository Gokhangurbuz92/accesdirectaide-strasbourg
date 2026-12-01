// @ts-nocheck
import { Link } from 'react-router-dom';
import { HandHelping, ListChecks, Hourglass, Scale, RefreshCw } from 'lucide-react';
import { useT } from '@/i18n';
import { frontendEnv } from '@/config/env';
import { openLinks } from '@/lib/publicBeta';

const CARD = 'rounded-xl border border-ada-line bg-ada-surface p-4';
const LINK = 'inline-flex min-h-11 items-center font-semibold text-ada-link underline underline-offset-2';

/**
 * R11-E (directive 03 §4; D3-§3-01) — the action-oriented top of Mon Espace: « J'ai besoin d'aide » first, then « Ce que je dois faire » (the person's open
 * steps not waiting on anyone), « Mes démarches en cours » (submitted / waiting for the organisation), « À décider » (orientations and accompaniment
 * proposals waiting for the person's answer) and the opt-in « ma situation a changé » prompt. Everything comes from the ONE summary call of the page
 * (GET /api/citizen/espace, real data of this account; a part whose capability is closed is absent and its card is not drawn — nothing is invented).
 * The next appointment and the next deadline keep their own cards in the page.
 * @param {{ summary: any }} props
 */
export default function ActionDashboard({ summary: s }) {
  const { t } = useT('journey');
  const beta = frontendEnv.flags.publicBeta;
  const can = (path) => openLinks([path], beta, (x) => x).length > 0;
  const toDo = s.parcours?.toDo;
  const decide = (s.orientations?.pending || 0) + (s.accompaniments?.pending || 0);
  return (
    <section aria-labelledby="action-dashboard-title" className="space-y-3" data-testid="action-dashboard">
      <h2 id="action-dashboard-title" className="sr-only">{t('journey:dash.title', 'Ce qui m’attend')}</h2>
      <div className="flex flex-wrap items-center gap-3">
        <Link to="/par-ou-commencer#assisted" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-ada-action px-4 py-2 font-semibold text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ada-focus" data-testid="dash-need-help">
          <HandHelping className="h-5 w-5" aria-hidden="true" />{t('journey:dash.need_help', 'J’ai besoin d’aide')}
        </Link>
        <span className="text-sm text-ada-ink-2">{t('journey:dash.need_help_body', 'Trouver une personne pour vous aider, sur place ou à côté de vous.')}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {toDo ? (
          <div className={CARD} data-testid="dash-todo">
            <h3 className="flex items-center gap-2 font-semibold text-ada-ink"><ListChecks className="h-5 w-5" aria-hidden="true" />{t('journey:dash.todo', 'Ce que je dois faire')}</h3>
            {toDo.count ? (
              <>
                <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-ada-ink">{toDo.first.map((i) => <li key={i.id} lang="fr" dir="ltr">{i.title}</li>)}</ul>
                {toDo.count > toDo.first.length ? <p className="mt-1 text-sm text-ada-ink-2">{t('journey:dash.more', 'et {{n}} autre(s)', { n: toDo.count - toDo.first.length })}</p> : null}
              </>
            ) : <p className="mt-2 text-sm text-ada-ink-2">{t('journey:dash.todo_none', 'Rien à faire de votre côté pour le moment.')}</p>}
            {can('/compte/parcours') ? <Link to="/compte/parcours" className={LINK}>{t('journey:dash.plan', 'Mon plan d’action')}</Link> : null}
          </div>
        ) : null}
        {s.parcours ? (
          <div className={CARD} data-testid="dash-awaiting">
            <h3 className="flex items-center gap-2 font-semibold text-ada-ink"><Hourglass className="h-5 w-5" aria-hidden="true" />{t('journey:dash.awaiting', 'Mes démarches en cours')}</h3>
            <p className="mt-2 text-sm text-ada-ink-2">{s.parcours.awaiting ? t('journey:dash.awaiting_n', '{{n}} démarche(s) déposée(s) ou en attente de l’organisme.', { n: s.parcours.awaiting }) : t('journey:dash.awaiting_none', 'Aucune démarche en attente d’un organisme.')}</p>
          </div>
        ) : null}
        {'orientations' in s || 'accompaniments' in s ? (
          <div className={CARD} data-testid="dash-decide">
            <h3 className="flex items-center gap-2 font-semibold text-ada-ink"><Scale className="h-5 w-5" aria-hidden="true" />{t('journey:dash.decide', 'Mes décisions et autorisations')}</h3>
            <p className="mt-2 text-sm text-ada-ink-2">{decide ? t('journey:dash.decide_n', '{{n}} proposition(s) attendent votre réponse. Rien n’est transmis sans votre accord.', { n: decide }) : t('journey:dash.decide_none', 'Aucune proposition n’attend votre réponse.')}</p>
            {s.orientations?.pending && can('/compte/orientations') ? <Link to="/compte/orientations" className={LINK}>{t('journey:dash.orientations', 'Mes orientations')}</Link> : null}
            {s.accompaniments?.pending && can('/compte/accompagnements') ? <Link to="/compte/accompagnements" className={`${LINK} ms-3`}>{t('journey:dash.accompaniments', 'Mes accompagnements')}</Link> : null}
          </div>
        ) : null}
        {s.situationRecheck ? (
          <div className={CARD} data-testid="dash-recheck">
            <h3 className="flex items-center gap-2 font-semibold text-ada-ink"><RefreshCw className="h-5 w-5" aria-hidden="true" />{t('journey:dash.recheck', 'Votre situation a changé ?')}</h3>
            <p className="mt-2 text-sm text-ada-ink-2">{t('journey:dash.recheck_body', 'Revérifiez votre plan : un déménagement, une naissance ou une perte d’emploi peuvent changer les démarches. Rien ne change sans vous.')}</p>
            <Link to="/compte/parcours#situation" className={LINK}>{t('journey:dash.recheck_link', 'Revérifier mon plan')}</Link>
          </div>
        ) : null}
      </div>
    </section>
  );
}
