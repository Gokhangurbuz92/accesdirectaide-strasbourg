import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { AlertCircle, Clock, Home, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AssessmentView from '@/components/diagnostic/AssessmentView';
import { decodeLocalShare } from '@/lib/localShare';
import { READ } from '@/design/layout';
import { formatDate, useT } from '@/i18n';

/** tab-scoped copy of the fragment, so that a reload of the same tab still shows the summary after the address bar was cleaned */
const SESSION_KEY = 'ada.partage.v1';

/**
 * Reads the fragment once, then removes it from the address bar: the page sends nothing, but other parts of the site may report the current address (the
 * feedback button, error reports), and the summary must not travel with it. @returns {string}
 */
function takeFragment() {
    if (typeof window === 'undefined') return '';
    const hash = window.location.hash.replace(/^#/, '');
    if (hash) {
        try { window.sessionStorage.setItem(SESSION_KEY, hash); } catch { /* private mode: the summary is still shown */ }
        window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
        return hash;
    }
    try { return window.sessionStorage.getItem(SESSION_KEY) || ''; } catch { return ''; }
}

/**
 * R13 C12 — /partage: the « Partager sans compte » summary, decoded IN THE BROWSER from the link fragment (src/lib/localShare.js). No request is made:
 * no CSRF bootstrap, no /api call, no PDF built from the person's answers (they are not in the link). The fragment is untrusted: it is size-capped and
 * re-validated by decodeLocalShare; every text is rendered as React text by AssessmentView (the same rendering as /share/:id), never as HTML.
 */
export default function SharedDiagnosticLocal() {
    const { t } = useT('diagnostic');
    const [state, setState] = useState(/** @type {ReturnType<typeof decodeLocalShare> | null} */ (null));

    useEffect(() => {
        setState(decodeLocalShare(takeFragment()));
        const onHash = () => { if (window.location.hash) setState(decodeLocalShare(takeFragment())); };
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);

    if (!state) {
        return <div className="min-h-screen bg-slate-50" aria-busy="true" />;
    }

    if (!state.ok) {
        /** @type {Record<string, string>} */
        const errorText = {
            empty: t('diagnostic:local_share.error.empty', 'Ce lien ne contient pas de résumé. Demandez à la personne de vous renvoyer le lien complet.'),
            version: t('diagnostic:local_share.error.version', 'Ce lien vient d’une version d’ADA que cette page ne sait pas lire. Demandez à la personne de refaire le partage.'),
            too_large: t('diagnostic:local_share.error.too_large', 'Ce lien est trop long pour être lu en toute sécurité. Rien n’est affiché.'),
            corrupted: t('diagnostic:local_share.error.corrupted', 'Ce lien est incomplet ou abîmé (il a peut-être été coupé pendant l’envoi). Demandez à la personne de vous le renvoyer, ou de vous donner son PDF.'),
            invalid: t('diagnostic:local_share.error.invalid', 'Ce lien ne contient pas un résumé ADA valide. Rien n’est affiché.'),
        };
        return (
            <>
                <Helmet>
                    <title>{t('diagnostic:local_share.error.meta_title', 'Résumé illisible | Accès Direct Aide')}</title>
                    <meta name="robots" content="noindex, nofollow" />
                </Helmet>
                <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-4 sm:p-6">
                    <div data-testid="local-share-error" className="w-full max-w-md rounded-3xl border border-red-100 bg-white p-6 text-center shadow-xl sm:p-8">
                        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-red-700">
                            <AlertCircle className="h-8 w-8" aria-hidden="true" />
                        </div>
                        <h1 className="mb-2 text-xl font-black text-slate-800">{t('diagnostic:local_share.error.title', 'Résumé illisible')}</h1>
                        <p role="alert" className="mb-6 text-sm text-slate-700">{errorText[state.reason] || errorText.invalid}</p>
                        <Button asChild className="gap-2">
                            <Link to="/">
                                <Home className="h-4 w-4" aria-hidden="true" /> {t('diagnostic:shared.error.home', "Retour à l'accueil")}
                            </Link>
                        </Button>
                    </div>
                </div>
            </>
        );
    }

    const { createdAt, referenceDate, engineVersion, results } = state.value;
    const created = formatDate(createdAt, { day: 'numeric', month: 'long', year: 'numeric' });
    return (
        <>
            <Helmet>
                <title>{t('diagnostic:local_share.meta_title', 'Résumé partagé | Accès Direct Aide')}</title>
                <meta name="robots" content="noindex, nofollow" />
            </Helmet>
            <div className="min-h-screen bg-slate-50 py-6 md:py-12">
                <div className={`${READ} space-y-6`}>
                    <header className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
                        <div className="flex items-start gap-4">
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white">
                                <ShieldCheck className="h-7 w-7" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                                <h1 className="text-2xl font-black tracking-tight text-slate-900">{t('diagnostic:local_share.title', 'Résumé de pré-orientation partagé')}</h1>
                                <p data-testid="local-share-origin" className="mt-2 text-sm text-slate-800">
                                    {t('diagnostic:local_share.created', 'Ce résumé a été créé le {{date}} sur l’appareil de la personne. ADA ne l’a pas enregistré. Seul l’organisme concerné décide des droits.', { date: created })}
                                </p>
                                <p className="mt-2 text-sm text-slate-700">
                                    {t('diagnostic:local_share.no_answers', 'Les réponses de la personne ne sont pas dans ce lien : elles sont restées sur son appareil.')}
                                </p>
                                {(referenceDate || engineVersion) && (
                                    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-700">
                                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                        {referenceDate ? <span>{t('diagnostic:local_share.reference_date', 'Date de référence : {{date}}', { date: referenceDate })}</span> : null}
                                        {engineVersion ? <span>{t('diagnostic:local_share.engine', 'Version du moteur : {{version}}', { version: engineVersion })}</span> : null}
                                    </p>
                                )}
                            </div>
                        </div>
                        <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-4 py-1.5 text-xs font-bold text-slate-800">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {t('diagnostic:shared.badge', 'Simulation locale non officielle')}
                        </p>
                    </header>

                    <AssessmentView results={results} headingLevel={2} />

                    <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                        <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-700" aria-hidden="true" />
                        <p className="text-xs leading-relaxed text-amber-900">
                            {t('diagnostic:shared.disclaimer', "Ce document est une pré-orientation issue d'une simulation locale non officielle. Il ne constitue ni une décision, ni une promesse, ni un refus. Une demande officielle doit être effectuée auprès de l'organisme compétent (CAF, MSA, CPAM, Département).")}
                        </p>
                    </div>
                </div>
            </div>
        </>
    );
}
