// @ts-nocheck
import { Link } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import HumanHelpBlock from '@/components/HumanHelpBlock';
import FalcPageDraft from '@/components/FalcPageDraft';
import FalcToggle from '@/components/FalcToggle';
import { QuickExitButton, SafetyNumbers } from '@/components/safety/QuickExit';
import { useT } from '@/i18n';
import { frontendEnv } from '@/config/env';
import { openLinks } from '@/lib/publicBeta';
import { LIFE_EVENTS, START_PROFILES } from '@/lib/startProfiles';
import { SITUATION_BY_ID } from '@/lib/lifeSituations';
import { useJourneyLabels } from '@/lib/journeyLabels';

const FRAME = 'mx-auto w-full max-w-5xl px-[var(--ada-gutter)] py-8 sm:py-10';

/**
 * R11-E (directive 03 §3.1, §5; D3-§3.1-01, D3-§3-01; CC:OPP-10, OPP-14) — « Par où commencer ? »: the plain-language entry for five starting points
 * (src/lib/startProfiles.js), each leading to screens that exist and to people — France services, CCAS, mairie — for anyone without Internet, a
 * smartphone, an e-mail address, easy reading or French. The life events lead to their sourced checklist (« Ma situation »). Safety first: the crisis
 * numbers (verified, with their source) and « Quitter rapidement ». No question is asked, nothing is stored or sent, and nothing here is an eligibility
 * decision. Online booking still needs an account (owner rule); this page never offers a booking without one. Printable.
 */
export default function ParOuCommencer() {
  const { t } = useT('journey');
  const L = useJourneyLabels();
  const beta = frontendEnv.flags.publicBeta;
  return (
    <div className={FRAME} data-testid="par-ou-commencer">
      <SEO title={t('journey:start.title', 'Par où commencer ?')} description={t('journey:start.seo', 'Trouver par où commencer ses démarches sociales à Strasbourg : par le nom d’une aide, par une situation, ou avec l’aide d’une personne.')} path="/par-ou-commencer" />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-prose">
          <h1 className="text-3xl font-bold tracking-tight text-ada-ink">{t('journey:start.title', 'Par où commencer ?')}</h1>
          <p className="mt-2 text-base text-ada-ink-2">{t('journey:start.intro', 'Choisissez la phrase qui vous ressemble le plus. Ce site vous montre où trouver l’information officielle et qui peut vous aider ; il ne décide pas de vos droits : c’est l’organisme qui reçoit votre demande qui décide.')}</p>
        </div>
        <QuickExitButton />
      </div>
      <div className="mt-4"><FalcToggle hasFalcContent /></div>
      <FalcPageDraft id="startHere" />
      <ol className="mt-6 grid gap-4 md:grid-cols-2" data-testid="start-profiles">
        {START_PROFILES.map((p, n) => {
          const routes = openLinks(p.routes, beta, (r) => r.to.split('?')[0]);
          return (
            <li key={p.id} id={p.id} className="rounded-xl border border-ada-line bg-ada-surface p-4" data-testid={`start-${p.id}`}>
              <h2 className="text-lg font-semibold text-ada-ink"><span className="me-2 text-ada-ink-3" aria-hidden="true">{n + 1}.</span>{L.profiles[p.id].title}</h2>
              <p className="mt-1 text-sm text-ada-ink-2">{L.profiles[p.id].body}</p>
              <ul className="mt-3 space-y-1">
                {routes.map((r) => (
                  <li key={r.to}>
                    <Link to={r.to} className="inline-flex min-h-11 items-center gap-2 font-medium text-ada-link underline underline-offset-2">{L.routes[r.key]}<ArrowRight className="h-4 w-4 rtl-flip" aria-hidden="true" /></Link>
                  </li>
                ))}
              </ul>
              {p.id === 'assisted' ? (
                <div className="mt-3 space-y-2 text-sm text-ada-ink-2" data-testid="start-assisted-details">
                  <p>{t('journey:start.assisted.no_internet', 'Sans Internet, sans smartphone ou sans adresse e-mail : allez directement dans une France services, au CCAS ou à la mairie. Les informations publiques de ce site restent lisibles sans compte.')}</p>
                  <p>{t('journey:start.assisted.reading', 'Lire est difficile : utilisez la lecture à voix haute (en haut de la page), le mode « Facile à lire » quand une fiche le propose, ou imprimez cette page pour la montrer à une personne qui vous aide.')}</p>
                  <p>{t('journey:start.assisted.language', 'Le site existe en six langues (choix en haut de la page). Les textes officiels restent en français : demandez au lieu si un interprète est possible.')}</p>
                  <p>{t('journey:start.assisted.shared', 'Sur un ordinateur partagé : utilisez la navigation privée et déconnectez-vous à la fin ; la déconnexion efface aussi ce que ce site gardait sur l’appareil.')}</p>
                  <p>{t('journey:start.assisted.booking', 'Prendre un rendez-vous en ligne demande un compte personnel. Sans compte, vous pouvez appeler le lieu ou vous y rendre.')}</p>
                </div>
              ) : null}
              {p.human ? <p className="mt-2 text-sm text-ada-ink-2">{t('journey:start.human', 'Vous pouvez aussi parler à une personne : voir plus bas.')}</p> : null}
            </li>
          );
        })}
      </ol>
      <section className="mt-8" aria-labelledby="life-events-title" data-testid="start-life-events">
        <h2 id="life-events-title" className="text-xl font-bold text-ada-ink">{t('journey:start.life_title', 'Un changement dans votre vie')}</h2>
        <p className="mt-1 text-sm text-ada-ink-2">{t('journey:start.life_intro', 'Chaque liste vient des fiches officielles (avec leur date). Elle ne décide pas de vos droits : elle aide à ne rien oublier.')}</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {LIFE_EVENTS.filter((e) => SITUATION_BY_ID.has(e.situation)).map((e) => (
            <li key={e.id}><Link to={`/situation/${e.situation}`} className="ada-tile" data-testid={`life-${e.id}`}><span className="font-semibold text-ada-ink">{L.lifeEvents[e.id]}</span></Link></li>
          ))}
        </ul>
      </section>
      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        <SafetyNumbers />
        <HumanHelpBlock className="my-0" />
      </div>
      <div className="mt-6 print:hidden">
        <Button type="button" variant="outline" onClick={() => window.print()} data-testid="start-print"><Printer className="me-2 h-4 w-4" aria-hidden="true" />{t('journey:start.print', 'Imprimer cette page')}</Button>
      </div>
    </div>
  );
}
