// @ts-nocheck
import { SkeletonList } from '@/components/ui/skeleton';
import { useState, useEffect, useCallback } from 'react';
import { useOutletContext, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import {
  Calendar,
  Users,
  Building2,
  MessageCircle,
  Video,
  Clock,
  ChevronRight,
  ShieldCheck,
  Plus,
  ExternalLink,
  CheckCircle2,
  LifeBuoy,
} from 'lucide-react';
import { useProLabels } from '@/lib/proLabelsI18n';
import { formatDate, useT } from '@/i18n';
import { isNotOpenRefusal, moduleOpen } from '@/lib/proModules';
import { NotYetOpenBadge } from '@/components/pro/NotYetOpen';
import { ToneBar, ToneIcon } from '@/components/ui/Tone';
import { sectionTone } from '@/design/categoryTone';
import { cn } from '@/lib/utils';
import { memberInitial, memberLabel } from '@/lib/memberLabel';
import InstallApp from '@/components/pwa/InstallApp';
import ProDesk from '@/components/casework/ProDesk';

/**
 * ProDashboard — Hub central de l'Espace Professionnel
 *
 * Affiche :
 * - Prochains RDV avec lancement visio
 * - Équipe en ligne (aperçu)
 * - Protection des échanges (chiffrement à l’enregistrement, pas de bout en bout)
 * - Bouton synchronisation Outlook
 */
export default function ProDashboard() {
    const { t } = useT('pro');
    const { proRole } = useProLabels();
    const { user, modules } = useOutletContext();
    // G3: the modules this deployment serves (from /api/pro/me) — a closed one is said « pas encore ouvert » and not requested (no 503 shown as an outage)
    const casesOpen = moduleOpen(modules, 'cases'); const referralsOpen = moduleOpen(modules, 'referrals'); const agendaOpen = moduleOpen(modules, 'agenda');
    const outlookOpen = moduleOpen(modules, 'outlook'); const videoOpen = moduleOpen(modules, 'video'); const messagesOpen = moduleOpen(modules, 'messages');
    // AUD-316: only administrators can read the team (/api/pro/team answers 403 to a PRO member): the request is not made for the others
    const isTeamAdmin = ['STRUCTURE_ADMIN', 'SUPERADMIN'].includes(user?.role);
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const [appointments, setAppointments] = useState([]);
    const [teamMembers, setTeamMembers] = useState([]);
    const [structure, setStructure] = useState(null);   // owner usefulness pass: the real state of the structure (it was a hard-coded « Actif »)
    const [teamAccess, setTeamAccess] = useState(isTeamAdmin ? 'loading' : 'admins');   // R18: 'ok' | 'admins' (the team is managed by admins: a PRO member gets 403) | 'error'
    const [loading, setLoading] = useState(true);
    // PKG-11 audit pass 2: the Outlook state comes from the server (it used to follow any ?outlook=connected in the address)
    const [outlook, setOutlook] = useState({ status: 'unknown', message: '' });
    const outlookConnected = outlook.status === 'connected';
    const outlookOff = ['not_configured', 'disabled', 'not_open'].includes(outlook.status);
    // PKG-4 / R03: the work queue (the same server rules as the Orientations screen; counts only, no dossier content).
    // AUD-312: one set of counters — the case counts (« Mes dossiers actifs », « Dossiers à attribuer ») come from « Mon bureau du jour » (ProDesk) when the
    // case work is open; the dashboard no longer reads /api/pro/cases for the same numbers and only adds the referral counters to the desk.
    const [queue, setQueue] = useState({ loading: true, error: '', notOpen: false, toHandle: null, overdue: null });
    useEffect(() => {
        let alive = true;
        if (!referralsOpen) { setQueue((q) => ({ ...q, loading: false, notOpen: !casesOpen })); return () => { alive = false; }; }
        proRdvRequest('/api/pro/referrals', { query: { box: 'inbox' } })
            .then((refs) => {
                if (!alive) return;
                const open = (refs?.referrals || []).filter((r) => ['SENT', 'ACKNOWLEDGED', 'NEEDS_INFO'].includes(r.status));
                setQueue({ loading: false, error: '', notOpen: false, toHandle: open.length, overdue: open.filter((r) => r.overdue).length });
            })
            .catch((e) => alive && setQueue((q) => (isNotOpenRefusal(e) ? { ...q, loading: false, notOpen: true } : { ...q, loading: false,
                // R18: an organization not (or no longer) activated by ADA has no work queue yet — said as such, not as an outage
                error: e?.status === 403 ? t('pro:dashboard.queue_inactive', 'La file de travail s’ouvrira quand ADA aura activé votre structure (voir « Ma structure »).') : t('pro:dashboard.queue_unavailable', 'File de travail indisponible.') })));
        return () => { alive = false; };
    }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- loaded once; the message follows the language at load time

    useEffect(() => {
        let alive = true;
        if (!outlookOpen) { setOutlook({ status: 'not_open', message: '' }); return undefined; }
        proRdvRequest('/api/pro/outlook', { query: { action: 'status' } })
            .then((d) => { if (alive) setOutlook({ status: d?.ok === false ? (d.status || 'not_configured') : (d?.status || 'not_connected'), message: d?.message || '' }); })
            .catch(() => { if (alive) setOutlook({ status: 'unknown', message: '' }); });
        return () => { alive = false; };
    }, [searchParams, outlookOpen]);

    const fetchDashboardData = useCallback(async () => {
        setLoading(true);
        const token = localStorage.getItem('pro_token');
        const headers = { Authorization: `Bearer ${token}` };

        try {
            // Fetch upcoming appointments
            // owner usefulness pass (2026-10-25): « à venir » = from now on, every active status (citizen bookings are 'confirmed', structure-created ones
            // 'booked'); the query asked for 'booked' only, oldest first and with no date, so citizen bookings never showed and past ones counted as « à venir »
            const [apptRes, teamRes, structRes] = await Promise.allSettled([
                agendaOpen ? fetch(`/api/pro/appointments?limit=20&from=${encodeURIComponent(new Date().toISOString())}`, { headers }) : Promise.reject(new Error('not open')),
                isTeamAdmin ? fetch('/api/pro/team?limit=50', { headers }) : Promise.reject(new Error('administrators only')),
                fetch('/api/pro/structure', { headers }),
            ]);

            if (apptRes.status === 'fulfilled' && apptRes.value.ok) {
                const data = await apptRes.value.json();
                setAppointments((data.items || data.appointments || []).filter((a) => ['booked', 'confirmed', 'requested', 'pending'].includes(String(a.status || '').toLowerCase())));
            }

            if (!isTeamAdmin) setTeamAccess('admins');
            else if (teamRes.status === 'fulfilled' && teamRes.value.ok) {
                const data = await teamRes.value.json();
                setTeamMembers((data.users || []).filter((u) => String(u.status || '').toLowerCase() === 'active'));
                setTeamAccess('ok');
            } else setTeamAccess(teamRes.status === 'fulfilled' && teamRes.value.status === 403 ? 'admins' : 'error');
            if (structRes.status === 'fulfilled' && structRes.value.ok) {
                const data = await structRes.value.json();
                setStructure(data.structure || null);
            }
        } catch (e) {
            if (import.meta.env.DEV) console.error('[ProDashboard] Erreur:', e);
        } finally {
            setLoading(false);
        }
    }, [agendaOpen, isTeamAdmin]);

    useEffect(() => {
        fetchDashboardData();
    }, [fetchDashboardData]);

    // PKG-11 audit pass 2: the address comes from /api/pro/outlook?action=authorize (signed state bound to this professional); the button used to build it here
    // with an unsigned state=user.id that the callback refuses, so every attempt ended in an error
    const handleOutlookSync = async () => {
        try {
            const d = await proRdvRequest('/api/pro/outlook', { query: { action: 'authorize' } });
            if (d?.authUrl) { window.location.href = d.authUrl; return; }
            alert(d?.message || t('pro:dashboard.outlook_off', 'Outlook n’est pas encore activé.'));
        } catch {
            alert(t('pro:dashboard.outlook_unavailable', 'Outlook est indisponible pour le moment.'));
        }
    };

    // the video controls live on the appointment page (VisioTrigger); /pro/visio is not a working room
    const handleLaunchVisio = (/** @type {number} */ appointmentId) => {
        navigate(`/pro/appointments/${appointmentId}`);
    };

    return (
        <div className="space-y-8">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-ada-ink tracking-tight">
                        {t('pro:dashboard.tableau_bord', 'Tableau de bord')}
                    </h1>
                    <p className="text-sm text-slate-700">
                        {t('pro:dashboard.welcome', 'Bienvenue, {{email}}', { email: user?.email })}
                    </p>
                    <Link to="/pro/guide" data-testid="pro-dashboard-guide" className={cn('mt-1 inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600', sectionTone('support').text)}>
                        <LifeBuoy className="h-4 w-4" aria-hidden="true" />{t('pro:dashboard.guide_link', 'Guide ADA Pro : comment ça marche')}
                    </Link>
                </div>
                {agendaOpen ? (
                <div className="flex gap-3">
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => navigate('/pro/rdv/new')}
                    >
                        <Plus className="me-2 h-4 w-4" /> {t('pro:dashboard.nouveau_rendez_vous', 'Nouveau rendez-vous')}
                    </Button>
                    <Button
                        size="sm"
                        onClick={handleOutlookSync}
                        disabled={outlookOff || outlookConnected}
                        title={outlookOff ? t('pro:dashboard.outlook_off_ada', 'Outlook n’est pas encore activé sur ADA.') : undefined}
                        className="bg-indigo-600 hover:bg-indigo-700"
                    >
                        <Calendar className="me-2 h-4 w-4" />
                        {outlookConnected ? t('pro:dashboard.outlook_connected', 'Outlook connecté') : outlookOff ? t('pro:dashboard.outlook_pending', 'Outlook (pas encore activé)') : t('pro:dashboard.outlook_connect', 'Connecter Outlook')}
                    </Button>
                </div>
                ) : null}
            </div>

            {/* AUD-312: the page title comes first, then ONE set of counters: « Mon bureau du jour » when the case work is open (with the referral counters as
                tiles of the same desk), otherwise the referral queue alone, or the « pas encore ouverts » notice */}
            {casesOpen ? <ProDesk inactiveText={t('pro:dashboard.queue_inactive', 'La file de travail s’ouvrira quand ADA aura activé votre structure (voir « Ma structure »).')}
                extra={referralsOpen ? [['toHandle', t('pro:dashboard.q_to_handle', 'Orientations à traiter')], ['overdue', t('pro:dashboard.q_overdue', 'Orientations en retard')]].map(([key, label]) => ({ key, label, to: '/pro/orientations', value: queue.error ? null : queue[key], loading: queue.loading })) : []} /> : (
            <section aria-labelledby="pro-queue-title" data-testid="pro-dashboard-queue">
                <h2 id="pro-queue-title" className="sr-only">{t('pro:dashboard.file_travail', 'File de travail')}</h2>
                {queue.notOpen ? (
                    <p className="rounded-xl border border-ada-line bg-ada-sunken px-4 py-3 text-sm text-ada-ink-2" data-testid="pro-queue-not-open">{t('pro:dashboard.queue_not_open', 'Dossiers suivis et orientations : pas encore ouverts. Ils le seront lorsque leur cadre de protection des données (et un hébergement certifié des données de santé) sera en place.')}</p>
                ) : queue.error ? <p role="alert" className="text-sm text-ada-danger">{queue.error}</p> : (
                    <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
                        {[['toHandle', t('pro:dashboard.q_to_handle', 'Orientations à traiter')], ['overdue', t('pro:dashboard.q_overdue', 'Orientations en retard')]].map(([k, label]) => (
                            <li key={k}><Link to="/pro/orientations" data-testid={`pro-queue-${k}`} className="block min-h-11 rounded-lg border border-ada-line bg-ada-surface p-3 hover:bg-ada-sunken focus:outline-none focus-visible:ring-2 focus-visible:ring-ada-action">
                                <span className="block text-xs text-ada-ink-2">{label}</span>
                                <span className="text-2xl font-bold text-ada-ink" data-testid={`pro-queue-${k}-value`}>{queue.loading ? '…' : queue[k]}</span>
                            </Link></li>
                        ))}
                    </ul>
                )}
            </section>)}

            {/* UI modernisation (24/11/2026): a new structure sees its first steps (links to the screens that exist), while it has no appointment yet.
                Nothing is ticked: the page does not know whether a step is complete, so it does not claim it. */}
            {agendaOpen && appointments.length === 0 && ['STRUCTURE_ADMIN', 'SUPERADMIN'].includes(user?.role) ? (
                <section aria-labelledby="pro-start-title" className="rounded-2xl border border-ada-line bg-ada-surface p-5 shadow-sm sm:p-6" data-testid="pro-start-checklist">
                    <h2 id="pro-start-title" className="text-lg font-bold text-ada-ink">{t('pro:dashboard.start.title', 'Pour bien démarrer')}</h2>
                    <p className="mt-1 text-sm text-ada-ink-3">{t('pro:dashboard.start.intro', 'Quatre étapes pour recevoir vos premiers rendez-vous en ligne.')}{' '}
                        <Link to="/pro/guide#demarrer" className="font-semibold text-ada-action underline underline-offset-2">{t('pro:dashboard.start.guide', 'Tout le détail dans le guide')}</Link>
                    </p>
                    <ol className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        {[
                            ['/pro/structure', t('pro:dashboard.start.structure', 'Compléter la fiche de la structure'), t('pro:dashboard.start.structure_hint', 'Adresse, horaires, contact'), 'structure'],
                            ['/pro/rdv/services', t('pro:dashboard.start.services', 'Créer un service'), t('pro:dashboard.start.services_hint', 'Le motif et la durée d’un rendez-vous'), 'services'],
                            ['/pro/rdv/disponibilites', t('pro:dashboard.start.hours', 'Définir les disponibilités'), t('pro:dashboard.start.hours_hint', 'Les créneaux proposés aux personnes'), 'disponibilites'],
                            ['/pro/team', t('pro:dashboard.start.team', 'Inviter l’équipe'), t('pro:dashboard.start.team_hint', 'Les collègues qui reçoivent les personnes'), 'team'],
                        ].map(([to, label, hint, section], i) => (
                            <li key={to} className="flex">
                                {/* colour system: each step in the colour of the screen it opens (the same as in the menu) */}
                                <Link to={to} className={cn('ada-tile h-full !p-4', sectionTone(section).hover)}>
                                    <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold', sectionTone(section).active)} aria-hidden="true">{i + 1}</span>
                                    <span className="min-w-0">
                                        <span className="block text-sm font-semibold text-ada-ink">{label}</span>
                                        <span className="mt-0.5 block text-sm text-ada-ink-3">{hint}</span>
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ol>
                </section>
            ) : null}

            {/* Outlook success banner */}
            {outlookConnected && searchParams.get('outlook') === 'connected' && (
                <div className="flex items-center gap-3 p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800" role="status">
                    <CheckCircle2 size={20} aria-hidden="true" />
                    <p className="text-sm font-medium">
                        {t('pro:dashboard.votre_agenda_outlook_est', 'Votre agenda Outlook est connecté.')}
                    </p>
                </div>
            )}

            {/* Stats cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <Card className="relative overflow-hidden">
                    <ToneBar tone={sectionTone('rdv')} />
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle as="h2" className="text-sm font-medium">{t('pro:dashboard.rendez_vous', 'Rendez-vous')}</CardTitle>
                        <ToneIcon tone={sectionTone('rdv')} icon={Calendar} size="sm" />
                    </CardHeader>
                    <CardContent>
                        {agendaOpen ? (
                            <>
                                <div className="text-2xl font-bold">{appointments.length}</div>
                                <p className="text-xs text-muted-foreground">{t('pro:dashboard.venir', 'À venir')}</p>
                            </>
                        ) : <NotYetOpenBadge />}
                    </CardContent>
                </Card>
                <Card className="relative overflow-hidden">
                    <ToneBar tone={sectionTone('team')} />
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle as="h2" className="text-sm font-medium">{t('pro:dashboard.equipe', 'Équipe')}</CardTitle>
                        <ToneIcon tone={sectionTone('team')} icon={Users} size="sm" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">{teamAccess === 'ok' ? teamMembers.length : '—'}</div>
                        <p className="text-xs text-muted-foreground">{t('pro:dashboard.membres_actifs', 'Membres actifs')}</p>
                    </CardContent>
                </Card>
                <Card className="relative overflow-hidden">
                    <ToneBar tone={sectionTone('structure')} />
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle as="h2" className="text-sm font-medium">{t('pro:dashboard.structure', 'Structure')}</CardTitle>
                        <ToneIcon tone={sectionTone('structure')} icon={Building2} size="sm" />
                    </CardHeader>
                    <CardContent>
                        {/* owner usefulness pass: the real state of the record and of ADA's verification, with the next step */}
                        <div className="text-lg font-bold" data-testid="pro-dashboard-structure-state">{!structure ? '—' : structure.statut === 'actif' ? t('pro:dashboard.record_active', 'Fiche active') : structure.statut === 'suspendu' ? t('pro:dashboard.record_suspended', 'Fiche suspendue') : t('pro:dashboard.record_pending', 'Fiche en attente d’activation')}</div>
                        <p className="text-xs text-muted-foreground">{!structure ? '' : structure.verification_status === 'VERIFIED' ? (structure.date_verification ? t('pro:dashboard.verified_on', 'Vérifiée par ADA le {{date}}', { date: formatDate(structure.date_verification, { dateStyle: 'short' }) }) : t('pro:dashboard.verified', 'Vérifiée par ADA')) : t('pro:dashboard.not_verified', 'Pas encore vérifiée par ADA : elle n’apparaît pas dans l’annuaire public')}</p>
                        <Link to="/pro/structure" className="mt-1 inline-block text-xs font-medium text-indigo-700 underline">{t('pro:dashboard.voir_structure', 'Voir ma structure')}</Link>
                    </CardContent>
                </Card>
                <Card className="relative overflow-hidden">
                    <ToneBar tone={sectionTone('visio', 'cyan')} />
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle as="h2" className="text-sm font-medium">
                            {t('pro:dashboard.visioconference', 'Visioconférence')}
                        </CardTitle>
                        <ToneIcon tone={sectionTone('visio', 'cyan')} icon={Video} size="sm" />
                    </CardHeader>
                    <CardContent>
                        {videoOpen ? (
                        <Button
                            size="sm"
                            variant="outline"
                            className="mt-1 border-indigo-200 text-indigo-700 hover:bg-indigo-100"
                            onClick={() => navigate('/pro/visio')}
                        >
                            <Video className="me-2 h-3 w-3" /> {t('pro:dashboard.comment_fonctionne_visio', 'Comment fonctionne la visio')}
                        </Button>
                        ) : <NotYetOpenBadge />}
                    </CardContent>
                </Card>
            </div>

            {/* Main content grid */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
                {/* Upcoming Appointments */}
                <div className="xl:col-span-2 space-y-4">
                    <div className="flex items-center justify-between">
                        <h2 className="font-bold text-slate-800 flex items-center gap-2 text-sm">
                            <Clock className="text-indigo-500" size={16} />
                            {t('pro:dashboard.prochaines_consultations', 'Prochaines consultations')}
                        </h2>
                        <Link
                            to="/pro/rdv/agenda"
                            className="text-xs text-indigo-600 hover:underline flex items-center gap-1"
                        >
                            {t('pro:dashboard.voir_tout', 'Voir tout')} <ExternalLink size={12} />
                        </Link>
                    </div>

                    {!agendaOpen ? (
                        <Card className="border-dashed" data-testid="pro-dashboard-agenda-not-open">
                            <CardContent className="py-8 text-center text-sm text-slate-800">
                                {t('pro:dashboard.agenda_not_open', 'Les rendez-vous ne sont pas encore ouverts sur l’espace professionnel.')}
                            </CardContent>
                        </Card>
                    ) : loading ? <div className="p-6"><SkeletonList count={3} variant="card" /></div> : appointments.length === 0 ? (
                        <Card className="border-dashed">
                            <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                                <Calendar className="text-slate-300 mb-4" size={40} />
                                <p className="text-sm font-medium text-slate-700">
                                    {t('pro:dashboard.aucun_rendez_vous_venir', 'Aucun rendez-vous à venir')}
                                </p>
                                <p className="text-xs text-slate-600 mt-1">
                                    {t('pro:dashboard.pour_recevoir_des_rendez', 'Pour recevoir des rendez-vous : un service, puis vos disponibilités')}
                                </p>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="mt-4"
                                    onClick={() => navigate('/pro/rdv/disponibilites')}
                                >
                                    <Plus className="me-2 h-3 w-3" /> {t('pro:dashboard.definir_mes_disponibilites', 'Définir mes disponibilités')}
                                </Button>
                            </CardContent>
                        </Card>
                    ) : (
                        <div className="space-y-3">
                            {appointments.slice(0, 5).map((rdv) => (
                                <Card
                                    key={rdv.id}
                                    className="hover:border-indigo-200 transition-colors"
                                >
                                    <CardContent className="flex items-center justify-between p-4">
                                        <div className="flex items-center gap-4">
                                            <div className="w-10 h-10 bg-slate-100 text-indigo-600 rounded-xl flex items-center justify-center font-bold text-sm border border-slate-200">
                                                {(rdv.beneficiaryName || '?')[0].toUpperCase()}
                                            </div>
                                            <div>
                                                <p className="font-semibold text-slate-900 text-sm">
                                                    {rdv.beneficiaryName || t('pro:dashboard.beneficiary', 'Bénéficiaire')}
                                                </p>
                                                <p className="text-xs text-slate-600">
                                                    {rdv.startAt
                                                        ? formatDate(rdv.startAt, {
                                                            weekday: 'short',
                                                            day: 'numeric',
                                                            month: 'short',
                                                            hour: '2-digit',
                                                            minute: '2-digit',
                                                        })
                                                        : '--'}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            {String(rdv.mode || '').toUpperCase() === 'VIDEO' ? (
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                className="text-indigo-600 hover:bg-indigo-50"
                                                onClick={() => handleLaunchVisio(rdv.id)}
                                                title={t('pro:dashboard.ouvrir_rendez_vous_visio', 'Ouvrir le rendez-vous en visio')}
                                                aria-label={t('pro:dashboard.ouvrir_rendez_vous_visio', 'Ouvrir le rendez-vous en visio')}
                                            >
                                                <Video size={16} />
                                            </Button>
                                            ) : null}
                                            <Button
                                                size="sm"
                                                variant="ghost"
                                                onClick={() =>
                                                    navigate(`/pro/appointments/${rdv.id}`)
                                                }
                                            >
                                                {t('pro:dashboard.dossier', 'Dossier')} <ChevronRight className="ms-1 rtl:-scale-x-100" size={14} />
                                            </Button>
                                        </div>
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    )}
                </div>

                {/* Sidebar widgets */}
                <div className="space-y-6">
                    {/* Team preview */}
                    <Card>
                        <CardHeader className="pb-3">
                            <div className="flex items-center justify-between">
                                <CardTitle className="text-sm font-medium flex items-center gap-2">
                                    <Users className={sectionTone('team').text} size={14} aria-hidden="true" />
                                    {t('pro:dashboard.equipe', 'Équipe')}
                                </CardTitle>
                                <Link
                                    to="/pro/team"
                                    className="text-xs text-indigo-600 hover:underline"
                                >
                                    {t('pro:dashboard.gerer', 'Gérer')}
                                </Link>
                            </div>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            {teamAccess === 'admins' ? (
                                <p className="text-xs text-slate-600" data-testid="dashboard-team-admins-only">{t('pro:dashboard.equipe_est_geree_par', 'L’équipe est gérée par les administrateurs de la structure.')}</p>
                            ) : teamAccess === 'error' ? (
                                <p className="text-xs text-red-800" role="alert">{t('pro:dashboard.equipe_pas_etre_chargee', 'L’équipe n’a pas pu être chargée.')}</p>
                            ) : teamMembers.length === 0 ? (
                                <p className="text-xs text-slate-600">
                                    {t('pro:dashboard.aucun_membre_trouve', 'Aucun membre trouvé')}
                                </p>
                            ) : (
                                teamMembers.slice(0, 4).map((m) => (
                                    <div
                                        key={m.id}
                                        className="flex items-center justify-between"
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className="relative w-8 h-8 bg-slate-100 rounded-lg flex items-center justify-center text-xs font-bold text-slate-700">
                                                {memberInitial(m, t)}
                                                {m.status === 'active' && (
                                                    <div className="absolute -bottom-0.5 -end-0.5 w-2.5 h-2.5 bg-emerald-500 border-2 border-white rounded-full" />
                                                )}
                                            </div>
                                            <div>
                                                <p className="text-xs font-medium text-slate-800 truncate max-w-[140px]" dir="auto">
                                                    {memberLabel(m, t)}
                                                </p>
                                                <p className="text-[10px] text-slate-600">{proRole(m.role)}</p>
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}
                        </CardContent>
                    </Card>

                    {/* Messages shortcut (G3: not offered while messaging is not open) */}
                    <Card className={messagesOpen ? 'cursor-pointer hover:border-indigo-200 transition-colors' : ''} onClick={messagesOpen ? () => navigate('/pro/messages') : undefined} data-testid="pro-dashboard-messages">
                        <CardContent className="flex items-center gap-3 p-4">
                            <ToneIcon tone={sectionTone('messages')} icon={MessageCircle} size="sm" />
                            <div>
                                <p className="text-sm font-medium text-slate-800">
                                    {t('pro:dashboard.messagerie_securisee', 'Messagerie sécurisée')}
                                </p>
                                <p className="text-xs text-slate-600">
                                    {t('pro:dashboard.messages_chiffres_enregistrement', 'Messages chiffrés à l’enregistrement')}
                                </p>
                            </div>
                            {messagesOpen ? <ChevronRight className="ms-auto text-slate-300 rtl:-scale-x-100" size={16} /> : <NotYetOpenBadge />}
                        </CardContent>
                    </Card>

                    {/* PKG-11 audit pass 2: what is really protected (it claimed end-to-end encryption and « no storage in clear »; the server holds the keys) */}
                    <div className="bg-emerald-50 p-5 rounded-xl border border-emerald-100">
                        <div className="flex items-center gap-2 mb-2">
                            <ShieldCheck className="text-emerald-700" size={18} aria-hidden="true" />
                            <h4 className="text-xs font-bold text-emerald-800 uppercase tracking-wider">
                                {t('pro:dashboard.protection_des_echanges', 'Protection des échanges')}
                            </h4>
                        </div>
                        <p className="text-xs text-emerald-800 leading-relaxed">
                            {t('pro:dashboard.messages_notes_documents_sont', 'Messages, notes et documents sont chiffrés à l\'enregistrement et chaque accès est journalisé. Ce n\'est pas un chiffrement de bout en bout : nos serveurs détiennent les clés.')}
                        </p>
                    </div>

                    {/* 24/11/2026: install ADA Pro as an app on this computer / phone (same offer as the citizen space) */}
                    <InstallApp audience="pro" />
                </div>
            </div>
        </div>
    );
}
