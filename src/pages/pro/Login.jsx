// @ts-nocheck

import { useState } from 'react';
import { useNavigate, Link, useSearchParams, useLocation } from 'react-router-dom';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, Loader2, ShieldCheck, Building2, Lock, Mail, ArrowRight } from 'lucide-react';
import { appendNext, normalizeNextPath } from '@/lib/rdvRouting';

import { ensureCsrfHeaders, getCsrfHeaders } from '@/lib/csrf';
import { useT } from '@/i18n';
import ProConnectSignIn from '@/components/pro/ProConnectSignIn';
import ContactLink from '@/components/ContactLink';
import { PRO_SUPPORT_PATH } from '@/lib/contactEmail';
/**
 * ProLogin — Page de connexion Espace Professionnel
 * Design avancé avec support MFA.
 */
export default function ProLogin() {
    const { t } = useT('pro');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    // PKG-11 / PRO-11: an e-mail with accounts in several organizations: the person chooses which one to open
    const [organizations, setOrganizations] = useState([]);
    const [structureId, setStructureId] = useState('');
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const sessionEnded = Boolean(useLocation().state?.sessionEnded);   // R21: sent here by a refused session (ProLayout)
    const next = normalizeNextPath(searchParams.get('next'), '/pro/dashboard');
    const forgotPath = appendNext('/pro/forgot-password', next);
    const registerPath = appendNext('/pro/register', next);

    // MFA state
    const [mfaToken, setMfaToken] = useState('');
    const [mfaCode, setMfaCode] = useState('');
    const isMfaStep = Boolean(mfaToken);

    const handleLogin = async (/** @type {{ preventDefault: () => void; }} */ e) => {
        e.preventDefault();
        setLoading(true);
        setError('');
        try { localStorage.removeItem('pro_login_via'); } catch { /* R46: a password sign-in is not a ProConnect session */ }

        try {
            const res = await fetch('/api/pro/auth/login', {
                method: 'POST',
                // R7: a first visit has no __csrf cookie yet — ask the server for one first (it was refused « Forbidden »)
                headers: { 'Content-Type': 'application/json', ...((await ensureCsrfHeaders()) || getCsrfHeaders()) },
                body: JSON.stringify({ email, password, ...(structureId ? { structureId } : {}) }),
            });

            const data = await res.json().catch(() => ({}));   // an error page that is not JSON must still give the French message below

            if (res.status === 409 && data.code === 'ORGANIZATION_CHOICE_REQUIRED') {
                setOrganizations(Array.isArray(data.organizations) ? data.organizations : []);
                setError(data.message || t('pro:login.choose_org', 'Choisissez votre organisation.'));
                return;
            }
            if (!res.ok) {
                // the French message, never the API's English code
                // R31: only the server's « Account disabled » means a disabled account; any other 403 (security check of the request) used to read « compte désactivé »
                throw new Error(res.status === 401 ? t('pro:login.bad_credentials', 'Adresse ou mot de passe incorrect.') : res.status === 403 && data.error === 'Account disabled' ? t('pro:login.disabled', 'Ce compte est désactivé : contactez l’administrateur de votre structure.')
                    : res.status === 403 && data.error === 'PRO_REGISTRATION_PENDING' ? t('pro:login.registration_pending', 'Votre demande a bien été reçue : votre structure doit d’abord être vérifiée sur une source officielle. Vous recevrez un e-mail dès l’ouverture de votre espace.')
                    : res.status === 403 ? t('pro:login.security_refused', 'La connexion a été refusée par une vérification de sécurité. Rechargez la page, puis réessayez.')
                    : res.status === 503 && data.error === 'PUBLIC_BETA_RESTRICTED' ? data.message
                    : res.status === 429 ? t('pro:login.too_many', 'Trop de tentatives : patientez quelques minutes.') : t('pro:login.failed', 'La connexion a échoué. Réessayez.'));
            }

            // MFA required — switch to code input
            if (data.mfa_required) {
                setMfaToken(data.mfa_token);
                return;
            }

            localStorage.setItem('pro_token', data.token);
            navigate(next);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const handleMfaVerify = async (/** @type {{ preventDefault: () => void; }} */ e) => {
        e.preventDefault();
        setLoading(true);
        setError('');

        try {
            const res = await fetch('/api/pro/auth/mfa-verify', {
                method: 'POST',
                // R7: a first visit has no __csrf cookie yet — ask the server for one first (it was refused « Forbidden »)
                headers: { 'Content-Type': 'application/json', ...((await ensureCsrfHeaders()) || getCsrfHeaders()) },
                body: JSON.stringify({ mfa_token: mfaToken, code: mfaCode }),
            });

            const data = await res.json().catch(() => ({}));

            if (!res.ok) {
                // the French message, never the API's English code
                throw new Error(res.status === 401 || res.status === 400 ? t('pro:login.bad_code', 'Code incorrect ou expiré : saisissez le code affiché maintenant par votre application.')
                    : res.status === 429 ? t('pro:login.too_many', 'Trop de tentatives : patientez quelques minutes.') : t('pro:login.verify_failed', 'La vérification a échoué. Réessayez.'));
            }

            localStorage.setItem('pro_token', data.token);
            navigate(next);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };


    return (
        <>
        {/* R41-K A6: the sign-in page renders outside ProLayout's shell — its own skip link and #main-content (RouteFocus target) */}
        <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:start-4 focus:z-50 focus:bg-white focus:text-blue-700 focus:px-4 focus:py-2 focus:rounded focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-blue-700">
            {t('pro:layout.aller_contenu_principal', 'Aller au contenu principal')}
        </a>
        <main id="main-content" tabIndex={-1} className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-4 outline-none">
            <SEO title={t('pro:login.espace_pro', 'Espace Pro')} description={t('pro:login.connexion_votre_espace_professionnel', 'Connexion à votre espace professionnel')} path="/pro/login" noindex={true} />

            <div className="w-full max-w-md bg-white rounded-[2.5rem] shadow-2xl shadow-slate-200/50 border border-slate-100 overflow-hidden">
                <div className="p-8 md:p-12">
                    {/* Header */}
                    <div className="text-center mb-10">
                        <div className="relative inline-flex items-center justify-center w-20 h-20 bg-emerald-50 text-emerald-700 rounded-[2rem] mb-6 ring-8 ring-emerald-50/50">
                            <Building2 size={40} />
                            <div className="absolute -top-1 -right-1 bg-white p-1 rounded-full shadow-sm">
                                <ShieldCheck className="w-5 h-5 text-emerald-500" />
                            </div>
                        </div>
                        <h1 className="text-4xl font-black text-slate-900 tracking-tight">{t('pro:login.espace_pro', 'Espace Pro')}</h1>
                        <p className="text-slate-700 mt-3 font-medium text-lg">
                            {isMfaStep ? t('pro:login.mfa_title', 'Vérification en deux étapes') : t('pro:login.restricted', 'Accès réservé aux structures')}
                        </p>
                    </div>

                    {sessionEnded && !error ? (
                        <p role="status" className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900" data-testid="pro-session-ended">
                            {t('pro:login.votre_session_pris_fin', 'Votre session a pris fin (déconnexion, nouveau mot de passe, changement dans votre équipe ou durée écoulée). Reconnectez-vous pour continuer.')}
                        </p>
                    ) : null}
                    {/* Error */}
                    {error && (
                        <Alert variant="destructive" className="mb-6 rounded-2xl bg-red-50 border-red-100">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription className="font-semibold text-sm">{error}</AlertDescription>
                        </Alert>
                    )}

                    {/* MFA Step */}
                    {isMfaStep ? (
                        <form onSubmit={handleMfaVerify} className="space-y-6">
                            <div className="flex items-center justify-center gap-2 text-sm text-slate-600 mb-2">
                                <ShieldCheck className="h-4 w-4 text-teal-600" />
                                {t('pro:login.entrez_code_votre_application', 'Entrez le code de votre application d\'authentification')}
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="mfa-code" className="text-slate-700 font-bold text-xs uppercase tracking-widest">
                                    {t('pro:login.code_6_chiffres', 'Code à 6 chiffres')}
                                </Label>
                                <Input
                                    id="mfa-code"
                                    type="text"
                                    inputMode="numeric"
                                    autoComplete="one-time-code"
                                    placeholder="000000"
                                    maxLength={6}
                                    value={mfaCode}
                                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                    className="text-center text-xl tracking-[0.3em] font-mono h-14 rounded-2xl bg-slate-50 border-slate-200 focus:bg-white"
                                    required
                                />
                            </div>
                            <Button
                                type="submit"
                                className="w-full h-14 bg-slate-900 hover:bg-slate-800 text-white font-black text-lg rounded-[1.25rem] shadow-xl"
                                disabled={loading || mfaCode.length !== 6}
                            >
                                {loading ? <Loader2 className="me-2 h-5 w-5 animate-spin" /> : t('pro:login.verify', 'Vérifier')}
                            </Button>
                            <button
                                type="button"
                                onClick={() => {
                                    setMfaToken('');
                                    setMfaCode('');
                                    setError('');
                                }}
                                className="w-full text-sm text-slate-700 hover:text-slate-700 transition-colors"
                            >
                                {t('pro:login.retour_connexion', '← Retour à la connexion')}
                            </button>
                        </form>
                    ) : (
                        /* Standard Login */
                        <form onSubmit={handleLogin} className="space-y-6">
                            <div className="space-y-2">
                                <Label htmlFor="email" className="text-slate-700 font-bold text-xs uppercase tracking-widest ms-1">
                                    {t('pro:login.identifiant_professionnel', 'Identifiant professionnel')}
                                </Label>
                                <div className="relative group">
                                    <Mail className="absolute start-4 top-1/2 -translate-y-1/2 text-slate-600 w-5 h-5 group-focus-within:text-emerald-500 transition-colors" />
                                    <Input
                                        id="email"
                                        type="email"
                                        autoComplete="email"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        placeholder={t('pro:login.email_placeholder', 'nom@structure.fr')}
                                        className="h-14 ps-12 rounded-2xl bg-slate-50 border-slate-200 focus:bg-white transition-all text-base"
                                        required
                                    />
                                </div>
                            </div>

                            <div className="space-y-2">
                                <div className="flex justify-between items-center px-1">
                                    <Label htmlFor="password" className="text-slate-700 font-bold text-xs uppercase tracking-widest">
                                        {t('pro:login.mot_passe', 'Mot de passe')}
                                    </Label>
                                    <Link to={forgotPath} className="text-xs font-bold text-emerald-700 hover:underline uppercase tracking-tight">
                                        {t('pro:login.oublie', 'Oublié ?')}
                                    </Link>
                                </div>
                                <div className="relative group">
                                    <Lock className="absolute start-4 top-1/2 -translate-y-1/2 text-slate-600 w-5 h-5 group-focus-within:text-emerald-500 transition-colors" />
                                    <Input
                                        id="password"
                                        type="password"
                                        autoComplete="current-password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        placeholder="••••••••"
                                        className="h-14 ps-12 rounded-2xl bg-slate-50 border-slate-200 focus:bg-white transition-all text-base"
                                        required
                                    />
                                </div>
                            </div>

                            {organizations.length > 1 && (
                                <div className="space-y-2" data-testid="pro-login-organizations">
                                    <Label htmlFor="pro-login-org" className="text-slate-700 font-bold text-xs uppercase tracking-widest">{t('pro:login.organisation', 'Organisation')}</Label>
                                    <select id="pro-login-org" className="h-14 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-base" value={structureId} onChange={(e) => setStructureId(e.target.value)} required>
                                        <option value="">{t('pro:login.choisissez_organisation', 'Choisissez l\'organisation')}</option>
                                        {organizations.map((o) => <option key={o.structureId} value={o.structureId}>{o.name}</option>)}
                                    </select>
                                </div>
                            )}

                            <Button
                                type="submit"
                                disabled={loading}
                                className="w-full h-14 bg-slate-900 hover:bg-slate-800 text-white font-black text-lg rounded-[1.25rem] shadow-xl transition-all active:scale-95 disabled:opacity-70 group"
                            >
                                {loading ? (
                                    <Loader2 className="w-6 h-6 animate-spin" />
                                ) : (
                                    <span className="flex items-center gap-2">
                                        {t('pro:login.connecter', 'Se connecter')} <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
                                    </span>
                                )}
                            </Button>

                            <p className="text-center text-sm text-slate-600 mt-4">{/* R41-K: a sentence with an inline link (WCAG 2.5.8 inline exception) */}
                                {t('pro:login.pas_encore_compte', 'Pas encore de compte ?')}{' '}
                                <Link to={registerPath} className="text-emerald-700 font-bold underline underline-offset-2">
                                    {t('pro:login.creer_structure', 'Créer ma structure')}
                                </Link>
                            </p>
                        </form>
                    )}

                    {/* R46 / N09: ProConnect (identification only; the invited account and the ADA second factor stay required) */}
                    {!isMfaStep && <ProConnectSignIn next={next} onMfaToken={(tok) => { setError(''); setMfaToken(tok); }} />}

                    {/* Security badge — owner usefulness pass: the former badge claimed end-to-end encryption, which is false (crypto-messaging.js; the server encrypts at rest) */}
                    {!isMfaStep && (
                        <p className="text-center text-[9px] text-slate-600 uppercase tracking-[0.25em] font-black flex items-center justify-center gap-2 pt-8">
                            <ShieldCheck size={14} className="text-emerald-500" />
                            {t('pro:login.connexion_protegee_mfa_messages', 'Connexion protégée · MFA · Messages chiffrés sur nos serveurs')}
                        </p>
                    )}
                </div>
            </div>

            <p className="mt-8 text-slate-600 text-sm font-medium">
                {t('pro:login.besoin_aide', 'Besoin d\'aide ?')}{' '}
                <ContactLink to={PRO_SUPPORT_PATH} className="text-indigo-700 underline underline-offset-2 hover:text-indigo-900">
                    {t('pro:login.contacter_support', 'Contacter le support')}
                </ContactLink>
            </p>
        </main>
        </>
    );
}
