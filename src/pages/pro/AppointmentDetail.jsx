// @ts-nocheck
import { SkeletonList } from '@/components/ui/skeleton';
// @ts-nocheck
import { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Loader2, ArrowLeft, Calendar, User, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ChatWindow from '@/components/Messaging/ChatWindow';
import VisioTrigger from '@/components/pro/VisioTrigger';
import ProReschedulePanel from '@/components/rdv/ProReschedulePanel';
import CaseIntakePanel from '@/components/casework/CaseIntakePanel';

import { getCsrfHeaders } from '@/lib/csrf';
import { useProLabels } from '@/lib/proLabelsI18n';
import { useT, formatDateTime } from '@/i18n';
import { useFrAttrs } from '@/lib/recordLang';

/** R47: « 10 juillet 2026 à 16:00 » in French, the same date in the interface language otherwise — always on the Paris clock */
const LONG_DATE_TIME = Object.freeze({ day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export default function ProAppointmentDetail() {
    const { t } = useT('pro');
    const fr = useFrAttrs();   // R47: the service name and the person's name stay as written (lang="fr" outside French)
    const { noticeLine } = useProLabels();
    const { id } = useParams();
    const [appointment, setAppointment] = useState(null);
    const [messages, setMessages] = useState([]);
    const [loadingAppt, setLoadingAppt] = useState(true);
    const [loadingMsgs, setLoadingMsgs] = useState(false);
    const [activeTab, setActiveTab] = useState('details'); // 'details' | 'messages'
    // R14: a refused or failed load is said (it used to read « Rendez-vous introuvable » / an empty conversation)
    const [loadError, setLoadError] = useState(null);
    const [msgError, setMsgError] = useState(null);
    const [sendError, setSendError] = useState(null);

    const token = localStorage.getItem('pro_token');

    const [reloadKey, setReloadKey] = useState(0);
    // Fetch Appointment
    useEffect(() => {
        setLoadError(null);
        fetch(`/api/pro/appointments?id=${encodeURIComponent(id)}`, {
            headers: { Authorization: `Bearer ${token}` }
        })
            .then(async (res) => {
                if (res.status === 404) return {};
                if (!res.ok) throw Object.assign(new Error('load'), { status: res.status });
                return res.json();
            })
            .then(data => {
                if (Array.isArray(data?.items) && data.items.length > 0) {
                    setAppointment(data.items[0]);
                } else if (Array.isArray(data) && data.length > 0) {
                    setAppointment(data[0]);
                }
            })
            .catch(e => { setLoadError(e?.status === 401 ? t('pro:appointment_detail.session_expired', 'Votre session a expiré : reconnectez-vous.') : e?.status === 429 ? t('pro:appointment_detail.too_many', 'Trop de demandes : réessayez dans un instant.') : t('pro:appointment_detail.load_failed', 'Le rendez-vous n’a pas pu être chargé.')); if (import.meta.env.DEV) console.error(e); })
            .finally(() => setLoadingAppt(false));
    }, [id, token, reloadKey]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time

    const fetchMessages = useCallback(() => {
        setLoadingMsgs(true); setMsgError(null);
        fetch(`/api/pro/messages?appointmentId=${id}`, {
            headers: { Authorization: `Bearer ${token}` }
        })
            .then(async (res) => { if (!res.ok) throw new Error('messages'); return res.json(); })
            .then(data => setMessages(data.messages || []))
            .catch(e => { setMsgError(t('pro:appointment_detail.messages_failed', 'Les messages n’ont pas pu être chargés.')); if (import.meta.env.DEV) console.error(e); })
            .finally(() => setLoadingMsgs(false));
    }, [id, token]);   // eslint-disable-line react-hooks/exhaustive-deps -- the message follows the language at load time

    // Fetch Messages when tab active (PKG-3: declared after fetchMessages — the effect read it before its initialisation and the page crashed on every load)
    useEffect(() => {
        if (activeTab === 'messages' && appointment) {
            fetchMessages();
        }
    }, [activeTab, appointment, fetchMessages]);


    const handleSendMessage = async (content) => {
        try {
            const res = await fetch(`/api/pro/messages?appointmentId=${id}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token}`,
                    ...getCsrfHeaders(),
                },
                body: JSON.stringify({ content })
            });
            if (res.ok) {
                setSendError(null);
                fetchMessages();
            } else {
                const body = await res.json().catch(() => ({}));
                setSendError(body?.code === 'NO_CITIZEN_ACCOUNT' ? t('pro:appointment_detail.no_account', 'Cette personne n’a pas de compte : aucun message ne peut lui être envoyé ici.') : (body?.message || t('pro:appointment_detail.not_sent', 'Le message n’a pas été envoyé.')));
            }
        } catch {
            setSendError(t('pro:appointment_detail.not_sent_network', 'Le message n’a pas été envoyé (réseau).'));
        }
    };

    // Attachments: intentionally not offered here. The legacy /api/upload endpoint no longer exists and the old client code posted unauthenticated
    // uploads; pro document exchange goes through the dossier vault (/api/pro/dossier/upload-secure). Re-enable only with an authenticated, scanned storage flow.

    if (loadingAppt) return <SkeletonList count={3} variant="card" />;
    if (loadError) return (
        <div role="alert" data-testid="pro-appointment-load-error" className="mx-auto max-w-md rounded-xl border border-red-200 bg-red-50 p-6 text-center text-red-900">
            <h1 className="font-semibold">{loadError}</h1>
            <Button className="mt-4" variant="outline" onClick={() => { setLoadingAppt(true); setReloadKey((k) => k + 1); }}>{t('pro:appointment_detail.retry', 'Réessayer')}</Button>
        </div>
    );
    if (!appointment) return <div className="text-center p-10"><h1 className="text-xl font-bold text-slate-900">{t('pro:appointment_detail.not_found', 'Rendez-vous introuvable')}</h1></div>;

    return (
        <div className="space-y-6">
            <div className="flex items-center gap-4">
                <Button variant="ghost" asChild>
                    <Link to="/pro/rdv/agenda"><ArrowLeft className="me-2 h-4 w-4 rtl:-scale-x-100" /> {t('pro:appointment_detail.back', 'Retour')}</Link>
                </Button>
                <h1 className="text-xl font-bold">{t('pro:appointment_detail.title', 'Rendez-vous avec {{name}}', { name: appointment.beneficiary.firstName })}</h1>
            </div>

            {/* Tabs */}
            <div className="flex space-x-4 rtl:space-x-reverse border-b border-slate-200">
                <button
                    onClick={() => setActiveTab('details')}
                    className={`pb-2 px-4 font-medium ${activeTab === 'details' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-slate-700'}`}
                >
                    {t('pro:appointment_detail.tab_details', 'Détails')}
                </button>
                <button
                    onClick={() => setActiveTab('messages')}
                    className={`pb-2 px-4 font-medium ${activeTab === 'messages' ? 'border-b-2 border-blue-600 text-blue-600' : 'text-slate-700'}`}
                >
                    {t('pro:appointment_detail.tab_messages', 'Messages')}
                </button>
            </div>

            {activeTab === 'details' && (
                <div className="bg-white p-6 rounded-lg shadow border border-slate-200 space-y-4">
                    <div className="grid md:grid-cols-2 gap-6">
                        <div>
                            <h3 className="font-semibold text-slate-900 mb-2">{t('pro:appointment_detail.info', 'Informations')}</h3>
                            <div className="space-y-2 text-sm">
                                <div className="flex items-center gap-2"><Calendar className="h-4 w-4 text-slate-700" /> {formatDateTime(appointment.start_at, LONG_DATE_TIME)}</div>
                                <div className="flex items-center gap-2"><Video className="h-4 w-4 text-slate-700" /> <span data-testid="pro-appt-mode">{appointment.mode === 'VIDEO' ? t('pro:rdv_new.mode_video', 'À distance (visio)') : appointment.mode === 'IN_PERSON' ? t('pro:rdv_new.mode_in_person', 'En présentiel') : (appointment.modeLabel || appointment.mode)}</span></div>
                                {appointment.rescheduleCount ? <div className="text-sm text-amber-900" data-testid="pro-appt-rescheduled">{t('pro:appointment_detail.rescheduled', 'Déplacé {{n}} fois par la personne', { n: appointment.rescheduleCount })}{appointment.rescheduledAt ? ` (${t('pro:appointment_detail.rescheduled_last', 'dernière fois le {{date}}', { date: formatDateTime(appointment.rescheduledAt, LONG_DATE_TIME) })})` : ''}</div> : null}
                                {appointment.teamMoves?.count ? <div className="text-sm text-amber-900" data-testid="pro-appt-team-moved">{t('pro:appointment_detail.team_moved_r47', 'Déplacé {{n}} fois par l’équipe (dernière fois le {{date}})', { n: appointment.teamMoves.count, date: formatDateTime(appointment.teamMoves.lastAt, LONG_DATE_TIME) })}</div> : null}
                                {Array.isArray(appointment.notices) && appointment.notices.length ? (
                                    <ul className="text-xs text-slate-600" data-testid="pro-appt-notices">{appointment.notices.map((n, i) => <li key={i}>{noticeLine(n)}</li>)}</ul>
                                ) : null}
                                <div className="flex items-center gap-2"><User className="h-4 w-4 text-slate-700" /> <span {...fr}>{appointment.serviceName}</span></div>
                            </div>
                        </div>
                        <div>
                            <h3 className="font-semibold text-slate-900 mb-2">{t('pro:appointment_detail.beneficiary', 'Bénéficiaire')}</h3>
                            <div className="space-y-2 text-sm">
                                <p>{t('pro:appointment_detail.name_label', 'Nom :')} {appointment.beneficiary.firstName ? <span {...fr}>{appointment.beneficiary.firstName}</span> : t('pro:appointment_detail.masked', 'Masqué')}</p>
                                <p>{t('pro:appointment_detail.contact_label', 'Contact :')} {appointment.beneficiary.contactMasked}</p>
                                {/* R38/R39: booked without an account — the masked e-mail only, and whether the optional J-1 reminder e-mail was asked for (yes / no) */}
                                {appointment.guest ? (
                                    <>
                                        <p data-testid="pro-appt-guest">{t('booking:pro.withoutAccount', 'Sans compte')}{appointment.guest.emailMasked ? ` · ${appointment.guest.emailMasked}` : ''}</p>
                                        <p data-testid="pro-appt-guest-reminder">{appointment.guest.reminderConsent ? t('booking:pro.reminderYes', 'Rappel par e-mail la veille : demandé') : t('booking:pro.reminderNo', 'Rappel par e-mail la veille : non demandé')}</p>
                                    </>
                                ) : null}
                            </div>
                        </div>
                    </div>

                    {/* R47: the structure moves the appointment (same service, a free slot of the same professional) */}
                    {['booked', 'confirmed'].includes(String(appointment.status || '').toLowerCase()) && Date.parse(appointment.start_at) > Date.now() ? (
                        <div className="border-t border-slate-200 pt-4">
                            <ProReschedulePanel appointment={appointment} onMoved={() => setReloadKey((k) => k + 1)} />
                        </div>
                    ) : null}

                    {/* Visio */}
                    {appointment.status !== 'cancelled' && appointment.mode === 'VIDEO' && (
                        <div className="border-t border-slate-200 pt-4">
                            <h3 className="font-semibold text-slate-900 mb-3">{t('pro:appointment_detail.visio', 'Visioconférence')}</h3>
                            <VisioTrigger appointment={appointment} onChange={() => setReloadKey((k) => k + 1)} />
                        </div>
                    )}

                    {/* R11 phase B (PRO-01): the meeting record and its explicit next step — through ProCaseAppointmentLink, never a column of the appointment */}
                    {appointment.status !== 'cancelled' && (
                        <div className="border-t border-slate-200 pt-4" data-testid="pro-appt-intake">
                            <CaseIntakePanel appointmentId={id} />
                        </div>
                    )}
                </div>
            )}

            {activeTab === 'messages' && (msgError || sendError) && (
                <div role="alert" data-testid="pro-appointment-messages-error" className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                    <span>{msgError || sendError}</span>
                    {msgError && <Button size="sm" variant="outline" onClick={fetchMessages}>{t('pro:appointment_detail.retry', 'Réessayer')}</Button>}
                </div>
            )}
            {activeTab === 'messages' && !msgError && (
                <ChatWindow
                    messages={messages}
                    loading={loadingMsgs}
                    onSendMessage={handleSendMessage}
                    isPro={true}
                />
            )}
        </div>
    );
}
