
import { lazy, Suspense } from 'react';
import SEO from '@/components/SEO';
import HeroSearch from '@/components/organisms/HeroSearch';
import QuickAccessSection from '@/components/home/QuickAccessSection';
import CategoriesSection from '@/components/home/CategoriesSection';
import { buildSiteSchema } from '@/lib/seo';
import { frontendEnv } from '@/config/env';
import { Link } from 'react-router-dom';
import VerifiedCatalogue from '@/components/layout/VerifiedCatalogue';
import { useT } from '@/i18n';
import FalcPageDraft from '@/components/FalcPageDraft';
import { PAGE } from '@/design/layout';
import InstallApp from '@/components/pwa/InstallApp';
import { ArrowRight, BookOpen, HelpCircle } from 'lucide-react';
import { ToneIcon } from '@/components/ui/Tone';
import { TONES } from '@/design/categoryTone';

/** R26: how a record gets onto the site — the three facts behind « vérifiée le … », in plain words, with the full method one click away */
function HowWeVerify() {
  const { t } = useT('home');
  const steps = [
    [t('home:verify.source.title', 'Une source officielle'), t('home:verify.source.text', 'Chaque fiche part d’une source publique : Service-Public, répertoire FINESS, Annuaire de l’administration, sites des collectivités.')],
    [t('home:verify.dated.title', 'Une vérification datée'), t('home:verify.dated.text', 'La fiche n’est publiée qu’après un contrôle automatique sur cette source ; la date du contrôle est affichée.')],
    [t('home:verify.withdrawn.title', 'Un retrait si la source change'), t('home:verify.withdrawn.text', 'Si la source disparaît ou ne confirme plus l’information, la fiche est retirée jusqu’à la prochaine vérification.')],
  ];
  return (
    <section className="py-12" aria-labelledby="how-we-verify">
      <div className={PAGE}>
        <h2 id="how-we-verify" className="text-xl font-bold text-slate-900">{t('home:verify.title', 'Des informations sourcées et datées')}</h2>
        <ol className="mt-5 grid gap-4 md:grid-cols-3">
          {steps.map(([title, text], i) => (
            <li key={title} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-blue-50 text-sm font-bold text-blue-800" aria-hidden="true">{i + 1}</span>
              <p className="mt-3 font-semibold text-slate-900">{title}</p>
              <p className="mt-1 text-sm text-slate-600">{text}</p>
            </li>
          ))}
        </ol>
        <Link to="/sourcesmethode" className="mt-5 inline-block font-semibold text-blue-700 hover:underline">{t('home:verify.method', 'Notre méthode en détail')}</Link>
      </div>
    </section>
  );
}

/** 24/11/2026: a small band towards the help pages (« Questions fréquentes », « Guide d’utilisation »), before the news */
function HelpBand() {
  const { t } = useT('home');
  return (
    <section className="py-6" aria-labelledby="home-help" data-testid="home-help">
      <div className={PAGE}>
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:flex-row sm:items-center">
          <ToneIcon tone={TONES.sky} icon={HelpCircle} />
          <div className="min-w-0 flex-1">
            <h2 id="home-help" className="text-lg font-bold text-slate-900">{t('home:help.title', 'Une question ?')}</h2>
            <p className="text-sm text-slate-700">{t('home:help.text', 'Les réponses aux questions courantes et un guide pas à pas pour utiliser le site.')}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link to="/questions-frequentes" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2" data-testid="home-faq-link">
              {t('home:help.faq', 'Voir les questions fréquentes')}<ArrowRight className="rtl-flip h-4 w-4" aria-hidden="true" />
            </Link>
            <Link to="/guide" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">
              <BookOpen className="h-4 w-4" aria-hidden="true" />{t('home:help.guide', 'Guide d’utilisation')}
            </Link>
          </div>
        </div>
        {/* 24/11/2026: on a phone the install offer sits here (the floating card is for tablets and computers) */}
        <div className="mt-4 sm:hidden"><InstallApp /></div>
      </div>
    </section>
  );
}

// Below-fold sections — lazy-loaded to improve LCP and Time to Interactive
const AssistantFeatureSection = lazy(() => import('@/components/home/AssistantFeatureSection'));
const NewsSection = lazy(() => import('@/components/home/NewsSection'));

export default function Home() {
  const { t } = useT('home');
  const schema = buildSiteSchema();

  return (
    <div className="min-h-screen bg-white">
      <SEO
        title={t('home:seo.title', 'Accueil')}
        description={t('home:seo.description', 'Vos droits et démarches sociales, simplement.')}
        path="/"
        schema={schema}
      />

      {/* Above-fold — critical for LCP */}
      <HeroSearch />
      {/* FA-D4: the simplified draft of this page, when « Facile à lire » is on */}
      <div className={PAGE}><FalcPageDraft id="home" /></div>
      {/* R11-E (directive 03 §3.1): the plain-language entry for anyone who does not know where to start */}
      <div className={PAGE}>
        <Link to="/par-ou-commencer" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg border border-ada-line bg-ada-surface px-4 py-2 font-semibold text-ada-link underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ada-focus" data-testid="home-start-here">
          {t('home:start_here', 'Vous ne savez pas par où commencer ? Suivez le guide')}
        </Link>
      </div>
      {frontendEnv.flags.publicBeta ? (
        <section className="border-y border-slate-200 bg-slate-50 py-12">
          <div className={PAGE}><VerifiedCatalogue /></div>
        </section>
      ) : <QuickAccessSection />}
      <CategoriesSection />
      {frontendEnv.flags.publicBeta && <HowWeVerify />}
      <HelpBand />

      {/* Below-fold — lazy-loaded for performance */}
      {/* public beta: the guided assistant is closed, so it is not advertised */}
      {!frontendEnv.flags.publicBeta && (
        <Suspense fallback={null}>
          <AssistantFeatureSection />
        </Suspense>
      )}
      <Suspense fallback={null}>
        <NewsSection />
      </Suspense>
    </div>
  );
}
