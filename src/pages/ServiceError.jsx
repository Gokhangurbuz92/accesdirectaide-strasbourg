import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import SEO from '@/components/SEO';
import HumanHelpBlock from '@/components/HumanHelpBlock';
import brand from '@/lib/brand-config';
import { useT } from '@/i18n';
import FalcPageDraft from '@/components/FalcPageDraft';
import {
    ArrowLeft,
    Home,
    LifeBuoy,
    Search,
    Wrench,
} from 'lucide-react';
import ContactLink from '@/components/ContactLink';

/**
 * ServiceError — Institutional error page (404 / 500)
 *
 * Design follows French gov standards.
 * Provides back/home actions, security badge, help link.
 */
/** @param {{ code?: number, standalone?: boolean }} props  standalone: rendered outside a layout (the /pro and /admin catch-alls), so it is its own <main> */
export default function ServiceError({ code = 404, standalone = false }) {
    const { t } = useT('layout');
    const is404 = code === 404;
    // R13 sweep (RGAA 12.6): outside a layout this page had no main landmark; inside the public layout it already sits in <main>
    const Region = standalone ? 'main' : 'section';
    const regionProps = standalone ? { id: 'main-content', tabIndex: -1 } : {};

    return (
        <div className="min-h-screen bg-white flex flex-col" data-testid={is404 ? 'page-not-found' : 'page-error'}>
            <SEO
                title={`${is404 ? t('layout:notFound.title', 'Page introuvable') : t('layout:error.temporary', 'Erreur technique temporaire')} (${code})`}
                description={is404 ? t('layout:notFound.title', 'Page introuvable') : t('layout:error.server', 'Erreur serveur')}
                noindex
            />

            {/* Gov banner */}
            {brand.features.showGouvBanner && (
                <div
                    className="py-1.5 px-4 flex justify-between items-center text-[10px] font-semibold tracking-wider uppercase"
                    style={{
                        backgroundColor: brand.banner.bgColor,
                        color: brand.banner.textColor,
                    }}
                >
                    <span>{brand.banner.text}</span>
                    {/* the motto of the Republic stays in French */}
                    <span className="opacity-70 hidden sm:inline" lang="fr">
                        Liberté, Égalité, Fraternité
                    </span>
                </div>
            )}

            <Region {...regionProps} className="flex-1 flex flex-col items-center justify-center p-6 text-center outline-none" aria-labelledby="service-error-title">
                {/* Icon */}
                <div
                    className={`w-24 h-24 rounded-2xl flex items-center justify-center mb-6 shadow-xl transition-transform hover:scale-105 ${is404
                        ? 'bg-indigo-600 text-white'
                        : 'bg-red-500 text-white'
                        }`}
                >
                    {is404 ? <Search size={36} /> : <Wrench size={36} />}
                </div>

                <h1 className="text-6xl font-bold text-slate-900 mb-2">{code}</h1>

                <h2 id="service-error-title" className="text-xl font-bold text-slate-800 uppercase mb-4">
                    {is404 ? t('layout:notFound.title', 'Page introuvable') : t('layout:error.temporary', 'Erreur technique temporaire')}
                </h2>

                <p className="max-w-sm text-sm text-slate-600 mb-8 leading-relaxed">
                    {is404
                        ? t('layout:error.notFoundText', "L’adresse saisie est peut-être incorrecte ou la page a été déplacée.")
                        : t('layout:error.temporaryText', "Une erreur technique empêche d’afficher cette page. Réessayez dans quelques instants.")}
                </p>
                {/* FA-D4: simplified provisional draft, when « Facile à lire » is on */}
                <div className="w-full max-w-xl"><FalcPageDraft id={is404 ? 'notFound' : 'serviceError'} /></div>

                {/* Actions */}
                <div className="flex gap-3">
                    <Button variant="outline" onClick={() => window.history.back()}>
                        <ArrowLeft className="me-1.5 h-4 w-4 rtl-flip" />
                        {t('layout:error.back', 'Retour')}
                    </Button>
                    <Button asChild>
                        <Link to="/">
                            <Home className="me-1.5 h-4 w-4" />
                            {t('layout:nav.home', 'Accueil')}
                        </Link>
                    </Button>
                </div>

                {/* Security + Help */}
                <div className="mt-14 flex flex-wrap justify-center items-center gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-100 text-xs">
                    <ContactLink
                        to="/contact"
                        className="flex items-center gap-1.5 text-indigo-600 font-bold uppercase hover:underline"
                    >
                        <LifeBuoy size={12} />
                        {t('layout:error.help', "Centre d'aide")}
                    </ContactLink>
                </div>
                {/* VIS: an unknown address also shows a person to ask */}
                {is404 && <HumanHelpBlock headingLevel={3} className="w-full" />}
            </Region>
        </div>
    );
}
