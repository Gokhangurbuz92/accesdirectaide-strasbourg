// @ts-nocheck
import { SkeletonList } from '@/components/ui/skeleton';
import { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import {
    Calendar as CalendarIcon,
    Clock,
    User,
    Video,
    MapPin,
    ChevronRight,
    CheckCircle2,
    ShieldCheck,
    ArrowLeft,
    CalendarCheck,
    Loader2,
    AlertCircle,
} from 'lucide-react';
import { track } from '@vercel/analytics';
import SEO from '@/components/SEO';

import { csrfFetch, ensureCsrfHeaders, getCsrfHeaders } from '@/lib/csrf';
import { normalizeNextPath } from '@/lib/rdvRouting';
import { BOOKING_WINDOW_DAYS, MAX_WINDOW_OFFSET, parisBookingWindow } from '@/lib/parisCalendar';
import i18n, { formatDate, useT } from '@/i18n';
import { useFrAttrs } from '@/lib/recordLang';
// R42: account-required journey pieces (suitability, professional choice, optional message, age statement, true e-mail outcome)
import BookingMessageField from '@/components/rdv/BookingMessageField.jsx';
import ProfessionalChoice from '@/components/rdv/ProfessionalChoice.jsx';
import { SuitabilityQuestions, WrongStructure } from '@/components/rdv/SuitabilityCheck.jsx';
import AgeDeclarationPrompt from '@/components/rdv/AgeDeclarationPrompt.jsx';
import MailOutcomeNote from '@/components/rdv/MailOutcomeNote.jsx';
// R45 (ENG-LR-2): the separate art. 9 consent (gate open only) and the neutral « contact the structure » notice
import SensitiveConsentField, { ContactStructureNotice } from '@/components/rdv/SensitiveConsentField.jsx';
// R44: the modality is chosen before the slots, with the recorded address and the true video state; unavailable modalities are said as such
import ModalityChoice, { LocationNote, UnavailableModalities, VideoNote } from '@/components/rdv/ModalityChoice.jsx';
import { acceptedMode, bookingContextQuery, bookingLocation, bookingRefusal, modalityLabels, modalityOptions, serviceModes } from '@/lib/bookingModalities';
import { refusalReasonText } from '@/lib/refusalReasons';
// R11 phase D: truthful alternatives when nothing can be booked (next free day, opt-in waiting list, contact, recommended verified services)
import BookingAlternatives from '@/components/rdv/BookingAlternatives.jsx';
import { attemptKey, attemptSignature, isDefinitiveAnswer, settleAttempt } from '@/lib/bookingAttempt';
/**
 * PublicBooking
 *
 * Interface de prise de RDV côté usager (compte obligatoire) — R44 : Service → (Professionnel) → Modalité → Créneau → Récapitulatif → Confirmation.
 * La modalité est choisie AVANT les créneaux (les créneaux dépendent de la modalité) ; le lieu enregistré et l'état réel de la visio sont dits avant
 * l'engagement ; une modalité non réservable ici (visio non activée, téléphone) est affichée comme telle.
 *
 * Se connecte aux API existantes :
 *   - GET  /api/rdv/structures/:slug/services
 *   - GET  /api/rdv/structures/:slug/slots
 *   - POST /api/rdv/appointments
 */
export default function PublicBooking() {
    const { t } = useT('booking');
    const fr = useFrAttrs();   // R47: the structure's service names stay French (lang="fr" outside French)
    const { structureSlug } = useParams();
    const [searchParams] = useSearchParams();
    const nextPath = normalizeNextPath(searchParams.get('next') || '', '');
    const journeyAideSlug = String(searchParams.get('aide') || '').trim();
    const appointmentId = String(searchParams.get('appointment') || '').trim();
    // R43: a link that already names the service (e.g. an old /rdv/<slug>/creneaux?serviceId=… link) opens that service's next step; the server
    // re-validates the id (unknown / another structure's → it is simply not preselected)
    const presetServiceId = String(searchParams.get('serviceId') || '').trim();
    const presetMode = String(searchParams.get('mode') || '').trim().toUpperCase();
    const presetDoneRef = useRef(false);

    const [step, setStep] = useState(1);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [slotsError, setSlotsError] = useState('');

    // Booking state
    const [services, setServices] = useState([]);
    const [selectedService, setSelectedService] = useState(null);
    const [slots, setSlots] = useState([]);
    const [alternatives, setAlternatives] = useState(/** @type {any} */ (null));
    const [selectedSlot, setSelectedSlot] = useState(null);
    // owner usefulness pass (2026-10-25): in person by default, only the modes the chosen service really offers, and the explicit agreement the server
    // requires for a video appointment. Before, VIDEO was pre-selected and no agreement was sent: a booking with the defaults was always refused
    // (409 MODE_UNAVAILABLE when video is off — the default — or 400 VIDEO_CONSENT_REQUIRED) and the raw code was shown.
    // R44: no modality is assumed when the service offers two — the person chooses it before the slots (a single-modality service is that modality)
    const [bookingMode, setBookingMode] = useState('');
    const [videoConsent, setVideoConsent] = useState(false);
    const [videoConsentError, setVideoConsentError] = useState(false);
    const videoConsentRef = useRef(null);
    const [modalityError, setModalityError] = useState('');
    const modalityRef = useRef(null);
    const [servicesPayload, setServicesPayload] = useState(null);
    // R44: why the person is back on the slot list (slot taken meanwhile, modality changed) — announced, never a raw server code
    const [slotNotice, setSlotNotice] = useState('');
    const pendingModeRef = useRef('');
    // R46: which fortnight of the 60 bookable days the slot list shows (0 = the next 14 days); kept in a ref so every existing reload keeps the period
    const windowOffsetRef = useRef(0);
    // R47: the period buttons keep the keyboard focus while a window loads (aria-disabled, not disabled); reaching the first or the last window hands the
    // focus to the other button instead of dropping it on the page
    const periodPrevRef = useRef(null);
    const periodNextRef = useRef(null);
    const [windowOffset, setWindowOffset] = useState(0);
    const offeredModes = serviceModes(selectedService);
    const location = bookingLocation(servicesPayload);
    const modalities = modalityOptions(servicesPayload, selectedService);
    const MODALITY = modalityLabels(t);
    const [confirmation, setConfirmation] = useState(null);
    // R42: team choice (only when the structure enabled it), suitability answers (never sent: they only guide the next steps), the optional message,
    // Mode A / Mode B of the chosen service, and the age statement step for an account that has none yet
    const [teamChoice, setTeamChoice] = useState(false);
    const [team, setTeam] = useState(null);
    const [professional, setProfessional] = useState('ANY');
    const [suitability, setSuitability] = useState({ firstContact: '', samePerson: false });
    const [wrongStructure, setWrongStructure] = useState(false);
    const [message, setMessage] = useState('');
    // R43 (E6): the explicit consent to transmit the message (never pre-ticked; asked only while a message is written)
    const [messageConsent, setMessageConsent] = useState(false);
    const [messageConsentError, setMessageConsentError] = useState(false);
    const messageConsentRef = useRef(null);
    // R45 (ENG-LR-2): a service not bookable online (the person contacts the structure), and the explicit art. 9 consent of a sensitive service (gate open only)
    const [contactOnly, setContactOnly] = useState(null);
    const [sensitiveConsent, setSensitiveConsent] = useState(false);
    const [sensitiveConsentError, setSensitiveConsentError] = useState(false);
    const sensitiveConsentRef = useRef(null);
    const [confirmationMode, setConfirmationMode] = useState('DIRECT');
    const [ageStep, setAgeStep] = useState('');
    const [manageCapability, setManageCapability] = useState(null);
    const [cancelState, setCancelState] = useState('idle');   // R12 (B04): idle | confirm | sending | failed
    // A-28: a manage link that cannot be opened (expired after 24 hours, incomplete, or not this appointment's) — '' | 'invalid' | 'unavailable'
    const [manageLinkProblem, setManageLinkProblem] = useState('');
    const fragmentResolvedRef = useRef(false);
    const [manageAttempt, setManageAttempt] = useState(0);   // A-28: « Réessayer » reloads the same manage link (a passing failure only)

    useLayoutEffect(() => {
        if (fragmentResolvedRef.current || typeof window === 'undefined') return;
        fragmentResolvedRef.current = true;
        const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const value = params.get('token') || '';
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
        setManageCapability(value);
    }, []);

    // Fetch services for the structure
    const fetchServices = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const token = getToken();
            const res = await fetch(
                `/api/rdv/structures/${encodeURIComponent(structureSlug)}/services`,
                { headers: token ? { Authorization: `Bearer ${token}` } : {} }
            );
            // owner usefulness pass: 404 « RDV indisponible » means this structure takes no booking online — the honest empty state, not a loading error
            if (res.status === 404) { setServices([]); return; }
            if (!res.ok) throw new Error(t('booking:public.impossible_de_charger_les_services', "Impossible de charger les services."));
            const data = await res.json();
            setServices(data.items || []);
            setTeamChoice(data.teamChoice === true);
            setServicesPayload({ structure: data.structure || null, video: data.video || null });
            // Tracker le début du flow si on a réussi à charger la page structure
            track('start_booking_flow', { structure: structureSlug });
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [structureSlug, t]);

    // Fetch available slots for selected service
    const fetchSlots = useCallback(async (/** @type {string | number | boolean} */ serviceId, /** @type {string} */ who = 'ANY', /** @type {string} */ mode = 'IN_PERSON') => {
        setLoading(true);
        setSlotsError('');
        setAlternatives(null);
        try {
            const token = getToken();
            // R43: 14 PARIS days from today in Paris (the UTC date was the day before after midnight in Paris; R7: the server counts the last day to its end)
            const { from, to } = parisBookingWindow(new Date(), windowOffsetRef.current);
            const res = await fetch(
                `/api/rdv/structures/${encodeURIComponent(structureSlug)}/slots?serviceId=${encodeURIComponent(serviceId)}&from=${from}&to=${to}&mode=${encodeURIComponent(mode || 'IN_PERSON')}${teamChoice ? `&professional=${encodeURIComponent(who)}` : ''}`,
                { headers: token ? { Authorization: `Bearer ${token}` } : {} }
            );
            if (res.status === 409) {
                // R11: nobody can take this service — the server says what is truly possible instead (never a slot)
                const refused = await res.json().catch(() => null);
                if (refused?.alternatives) { setSlots([]); setAlternatives(refused.alternatives); return; }
            }
            if (!res.ok) throw new Error(t('booking:public.impossible_de_charger_les_creneaux', "Impossible de charger les créneaux."));
            const data = await res.json();
            setAlternatives(data.alternatives || null);
            setConfirmationMode(data.confirmation === 'APPROVAL' ? 'APPROVAL' : 'DIRECT');

            // Flatten days → slots
            const flatSlots = (data.days || []).flatMap((day) =>
                (day.slots || []).map((/** @type {{ startAt: string | number | Date; }} */ s) => ({
                    ...s,
                    date: day.date,
                    // R40: in the interface language (Intl, Europe/Paris)
                    displayTime: formatDate(s.startAt, { hour: '2-digit', minute: '2-digit' }),
                    displayDate: formatDate(s.startAt, { weekday: 'short', day: 'numeric', month: 'short' }),
                }))
            );
            setSlots(flatSlots);
        } catch (err) {
            setSlotsError(err.message);   // R7: its own state — a refused booking (409) no longer reads as « the slots could not be loaded »
        } finally {
            setLoading(false);
        }
    }, [structureSlug, t, teamChoice]);

    // Book the appointment
    const confirmBooking = useCallback(async () => {
        if (!selectedService || !selectedSlot) return;
        // R44 (A5): every missing agreement is said on its field; one error → its field takes the focus (R43 contract), two → the first one does
        const videoMissing = bookingMode === 'VIDEO' && !videoConsent;
        const messageMissing = Boolean(message.trim()) && !messageConsent;
        const sensitiveMissing = selectedService.explicitConsent === true && !sensitiveConsent;
        setVideoConsentError(videoMissing);
        setMessageConsentError(messageMissing);
        setSensitiveConsentError(sensitiveMissing);
        if (videoMissing || messageMissing || sensitiveMissing) {
            (sensitiveMissing ? sensitiveConsentRef : videoMissing ? videoConsentRef : messageConsentRef).current?.focus();
            return;
        }
        setLoading(true);
        setError('');
        try {
            const token = getToken();
            // A-25: ONE key per attempt (this service, slot, modality and professional choice), kept until a definitive answer — a second click after a
            // lost answer replays the booking on the server and shows it confirmed, instead of « this slot was just taken »
            const attempt = attemptSignature({ structureSlug, serviceId: selectedService.id, startAt: selectedSlot.startAt, mode: bookingMode, professional: teamChoice ? professional : '' });
            const idempotencyKey = attemptKey(attempt, createIdempotencyKey);
            const uncertain = () => new Error(t('booking:public.reponse_incertaine_a25', 'Nous n’avons pas reçu de réponse sûre : votre demande est peut-être déjà enregistrée. Réessayez : elle ne sera pas enregistrée deux fois. Vous pouvez aussi vérifier dans « Mes rendez-vous ».'));
            // R7: a first visit has no __csrf cookie yet: ask the server for one before the protected POST (it was refused with 403)
            const csrf = (await ensureCsrfHeaders()) || getCsrfHeaders();
            const res = await fetch('/api/rdv/appointments', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    ...csrf,
                },
                body: JSON.stringify({
                    structureSlug,
                    serviceId: selectedService.id,
                    startAt: selectedSlot.startAt,
                    mode: bookingMode,
                    ...(bookingMode === 'VIDEO' ? { videoConsent } : {}),
                    ...(teamChoice ? { professional } : {}),
                    ...(message.trim() ? { message, messageConsent: true } : {}),
                    ...(selectedService.explicitConsent === true ? { sensitiveConsent: sensitiveConsent === true } : {}),
                    idempotencyKey,
                }),
            }).catch(() => { throw uncertain(); });   // no answer at all (network, timeout): the key is kept

            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                if (!isDefinitiveAnswer(res.status)) throw uncertain();   // server error / rate limit: the booking may exist — same key on the next click
                settleAttempt(attempt);   // a refusal decided by the server: nothing was booked with this key
                const refusal = bookingRefusal(res.status, errData);
                // R44: the session ended meanwhile — sign in again and come back to the same service and modality (validated same-origin path)
                if (refusal === 'AUTH') {
                    window.location.assign(`/auth/login?next=${encodeURIComponent(`/rdv/${encodeURIComponent(structureSlug)}/booking${bookingContextQuery(window.location.search, selectedService.protectedPrivacy === true ? { mode: bookingMode } : { serviceId: selectedService.id, mode: bookingMode })}`)}`);
                    return;
                }
                if (refusal === 'EMAIL_NOT_VERIFIED') throw new Error(t('booking:rdv.veuillez_verifier_votre_email_avant', "Veuillez verifier votre email avant de confirmer un rendez-vous."));
                // R42-A07: an account without an age statement declares it here, then the request is sent again
                if (refusal === 'AGE_DECLARATION') { setAgeStep('declare'); return; }
                if (refusal === 'MINOR') { setAgeStep('minor'); throw new Error(errData.message); }
                if (refusal === 'PROFESSIONAL') { setStep(1.5); throw new Error(errData.message); }
                if (refusal === 'MESSAGE_CONSENT') { setMessageConsentError(true); setMessageConsent(false); messageConsentRef.current?.focus(); return; }
                if (refusal === 'VIDEO_CONSENT') { setVideoConsentError(true); videoConsentRef.current?.focus(); return; }
                if (refusal === 'SENSITIVE_CONSENT') { setSensitiveConsentError(true); setSensitiveConsent(false); sensitiveConsentRef.current?.focus(); return; }
                if (refusal === 'CONTACT_STRUCTURE') { setContactOnly(selectedService.id); setSelectedSlot(null); setSelectedService(null); setStep(1); return; }
                if (refusal === 'MODE') {
                    // the modality is no longer offered for this service (e.g. the video was switched off): choose again, nothing was booked
                    setSelectedSlot(null); setBookingMode(''); setStep(1.75);
                    setModalityError(t('booking:modality.no_longer', 'Cette modalité n’est plus proposée pour ce service. Choisissez-en une autre : rien n’a été réservé.'));
                    return;
                }
                if (refusal === 'SLOT_TAKEN') {
                    // R44: a stale slot (taken meanwhile, or no longer offered) — the list is reloaded for the SAME modality and the reason is announced
                    setSelectedSlot(null);
                    await fetchSlots(selectedService.id, professional, bookingMode);
                    setStep(2);
                    setSlotNotice(t('booking:public.ce_creneau_vient_d_etre', "Ce créneau vient d’être réservé. Choisissez un autre horaire."));
                    return;
                }
                throw new Error(errData.message || t('booking:public.impossible_de_confirmer_le_rendez', "Impossible de confirmer le rendez-vous."));
            }

            const data = await res.json().catch(() => { throw uncertain(); });
            settleAttempt(attempt);
            // R45: no structure in analytics for a service treated as sensitive (unknown included)
            track('booking_confirm_success', selectedService.protectedPrivacy === true ? { mode: bookingMode } : { structure: structureSlug, mode: bookingMode });
            setConfirmation(data);
            setStep(4);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [selectedService, selectedSlot, bookingMode, videoConsent, structureSlug, fetchSlots, t, teamChoice, professional, message, messageConsent, sensitiveConsent]);

    // R44: after the service (and the professional): the modality — chosen by the person when the service offers two, else the only one — then the slots
    const goToModality = (/** @type {any} */ service, /** @type {string} */ who) => {
        const modes = serviceModes(service);
        const wanted = acceptedMode(pendingModeRef.current, service);
        pendingModeRef.current = '';
        setModalityError('');
        setSlotNotice('');
        setSelectedSlot(null);
        windowOffsetRef.current = 0; setWindowOffset(0);   // R46: a new service starts at the next 14 days
        if (modes.length === 1 || wanted) {
            const mode = wanted || modes[0];
            setBookingMode(mode);
            fetchSlots(service.id, who, mode);
            setStep(2);
            return;
        }
        setBookingMode((m) => (modes.includes(m) ? m : ''));
        setStep(1.75);
    };
    const continueFromModality = () => {
        if (!bookingMode) {
            setModalityError(t('booking:modality.required', 'Modalité du rendez-vous : choisissez comment vous souhaitez être reçu(e).'));
            modalityRef.current?.focus();
            return;
        }
        setModalityError('');
        setSlotNotice('');
        fetchSlots(selectedService.id, professional, bookingMode);
        setStep(2);
    };
    // R46: earlier / later fortnight of the bookable period (up to 60 days ahead); the slots of that period are reloaded, focus stays on the control
    const moveWindow = (/** @type {number} */ delta) => {
        const next = Math.min(MAX_WINDOW_OFFSET, Math.max(0, windowOffsetRef.current + delta * BOOKING_WINDOW_DAYS));
        if (loading || next === windowOffsetRef.current || !selectedService) return;
        const atBound = next === 0 || next >= MAX_WINDOW_OFFSET;
        const focused = typeof document !== 'undefined' && (document.activeElement === periodPrevRef.current || document.activeElement === periodNextRef.current);
        windowOffsetRef.current = next; setWindowOffset(next);
        if (atBound && focused) (next === 0 ? periodNextRef : periodPrevRef).current?.focus();
        setSelectedSlot(null);
        fetchSlots(selectedService.id, professional, bookingMode);
    };
    const shownWindow = parisBookingWindow(new Date(), windowOffset);
    // R44: changing the modality on the recap reloads the slots of that modality (a slot of one modality is not bookable in the other)
    const switchMode = (/** @type {string} */ mode) => {
        if (mode === bookingMode) return;
        setBookingMode(mode);
        setVideoConsent(false); setVideoConsentError(false);
        setSelectedSlot(null);
        fetchSlots(selectedService.id, professional, mode);
        setStep(2);
        setSlotNotice(t('booking:modality.changed', 'Les créneaux dépendent de la modalité : choisissez un horaire pour « {{mode}} ».', { mode: MODALITY[mode] || mode }));
    };

    // Handle service selection
    const handleSelectService = async (service) => {
        // R45 (ENG-LR-2): not bookable online → the neutral notice, nothing tracked, nothing sent
        if (service.onlineBooking === 'CONTACT_STRUCTURE') { setContactOnly(service.id); return; }
        setContactOnly(null);
        setSensitiveConsent(false); setSensitiveConsentError(false);
        track('booking_select_service', service.protectedPrivacy === true ? {} : { structure: structureSlug });
        setSelectedService(service);
        if (teamChoice) {
            // R42: the professional choice of this service (signed-in only); « same person » preselects the previous professional when this account has one
            try {
                const res = await fetch(`/api/rdv/structures/${encodeURIComponent(structureSlug)}/team?serviceId=${encodeURIComponent(service.id)}`, { credentials: 'same-origin' });
                const data = res.ok ? await res.json() : null;
                if (data?.choice) {
                    setTeam(data);
                    setProfessional(suitability.samePerson && data.previous?.available ? 'PREVIOUS' : 'ANY');
                    setStep(1.5);
                    return;
                }
            } catch { /* no choice offered: the structure routes the request */ }
        }
        setTeam(null);
        setProfessional('ANY');
        goToModality(service, 'ANY');
    };

    // Handle slot selection
    const handleSelectSlot = (/** @type {import("react").SetStateAction<null>} */ slot) => {
        setSelectedSlot(slot);
        setSlotNotice('');
        setStep(3);
    };

    useEffect(() => {
        if (presetDoneRef.current || !presetServiceId || !services.length || step !== 1) return;
        presetDoneRef.current = true;
        const preset = services.find((s) => String(s.id) === presetServiceId);
        if (!preset) return;
        pendingModeRef.current = acceptedMode(presetMode, preset);
        handleSelectService(preset);
    }, [services]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the services of the structure are known

    // Load services only for a fresh booking, never for a capability manage link.
    useEffect(() => {
        if (!appointmentId) fetchServices();
    }, [appointmentId, fetchServices]);

    // Resolve appointment manage links without ever moving the raw capability
    // into URL query/path. The fragment was scrubbed synchronously above.
    useEffect(() => {
        if (!appointmentId || manageCapability === null) return;
        if (!manageCapability) { setManageLinkProblem('invalid'); return; }

        let cancelled = false;
        const loadManagedAppointment = async () => {
            setLoading(true);
            setError('');
            try {
                // R12B: the link of the e-mail is usually opened in a browser that has no CSRF cookie yet — csrfFetch obtains it first (a plain fetch was
                // refused 403 on that first visit, and the page showed nothing)
                const res = await csrfFetch(
                    `/api/rdv/appointments/${encodeURIComponent(appointmentId)}/confirmation`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ token: manageCapability }),
                    },
                );
                const data = await res.json().catch(() => ({}));
                // A-28: the server answers one neutral 404 for an expired, altered or foreign link (no oracle): the person is told, in their language,
                // that the link no longer opens the appointment and how to reach it (« Mes rendez-vous », after signing in) — never the raw server text
                if (res.status === 404) { if (!cancelled) setManageLinkProblem('invalid'); return; }
                if (!res.ok) throw new Error('unavailable');
                if (!cancelled) {
                    setConfirmation(data);
                    setStep(4);
                }
            } catch {
                if (!cancelled) setManageLinkProblem('unavailable');
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        loadManagedAppointment();
        return () => {
            cancelled = true;
        };
    }, [appointmentId, manageCapability, manageAttempt]);

    const downloadCalendar = useCallback(() => {
        const calendar = confirmation?.calendar;
        if (!calendar?.content || typeof window === 'undefined') return;

        const blob = new Blob([calendar.content], {
            type: calendar.contentType || 'text/calendar; charset=utf-8',
        });
        const objectUrl = window.URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = calendar.filename || 'acces-direct-aide-rendez-vous.ics';
        anchor.rel = 'noopener';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.URL.revokeObjectURL(objectUrl);
    }, [confirmation]);

    return (
        <div className="min-h-screen bg-slate-50 py-12 px-4">
            <SEO
                title={t('booking:public.prendre_rendez_vous', "Prendre rendez-vous")}
                description={t('booking:public.reservez_un_creneau_avec_un', "Réservez un créneau avec un conseiller ADA")}
                noindex
            />

            <div className="max-w-2xl mx-auto">
                {/* Header */}
                <div className="text-center mb-10">
                    <div className="inline-flex p-3 bg-indigo-100 rounded-2xl mb-4">
                        <CalendarCheck className="text-indigo-600" size={32} />
                    </div>
                    <h1 className="text-3xl font-bold text-slate-900 tracking-tight">
                        {t('booking:public.prendre_rendez_vous', "Prendre rendez-vous")}
                    </h1>
                    <p className="text-slate-500 mt-2">
                        {t('booking:public.service_acces_direct_aide', "Service Accès Direct Aide")}
                    </p>
                </div>

                {/* Progress bar */}
                {/* R44: an ordered list of the steps; the current one carries aria-current="step" */}
                <ol className="flex justify-between items-start gap-1 mb-12 px-2 sm:px-6" aria-label={t('booking:modality.progress', 'Étapes de la demande de rendez-vous')} data-testid="booking-progress">
                    <StepIndicator current={step} target={1} until={1.75} n={1} label={t('booking:public.service', "Service")} />
                    <StepIndicator current={step} target={1.75} until={2} n={2} label={t('booking:modality.step', "Modalité")} />
                    <StepIndicator current={step} target={2} until={3} n={3} label={t('booking:public.creneau', "Créneau")} />
                    <StepIndicator current={step} target={3} until={4} n={4} label={t('booking:public.recapitulatif', "Récapitulatif")} />
                    <StepIndicator current={step} target={4} until={5} n={5} label={t('booking:public.confirme', "Confirmé")} />
                </ol>

                {/* Error feedback */}
                {error && (
                    <div
                        className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm flex items-center gap-2"
                        role="alert"
                    >
                        <AlertCircle size={16} /> {error}
                    </div>
                )}

                {appointmentId && step !== 4 && !manageLinkProblem ? (
                    <p role="status" className="text-center text-sm text-slate-700" data-testid="booking-manage-link-loading">{t('booking:manage_link.loading_a28', 'Ouverture du rendez-vous…')}</p>
                ) : null}

                {/* A-28: a manage link that does not open the appointment — what happened and how to reach it, in the reader's language */}
                {appointmentId && step !== 4 && manageLinkProblem ? (
                    <section className="bg-white p-8 rounded-2xl border border-slate-200 text-start space-y-4" aria-labelledby="booking-manage-link-title" data-testid="booking-manage-link-problem" data-reason={manageLinkProblem}>
                        <h2 id="booking-manage-link-title" className="text-lg font-semibold text-slate-900">
                            {manageLinkProblem === 'invalid'
                                ? t('booking:manage_link.expired_title_a28', 'Ce lien ne permet plus d’ouvrir le rendez-vous')
                                : t('booking:manage_link.unavailable_title_a28', 'Le rendez-vous n’a pas pu être affiché')}
                        </h2>
                        <p className="text-sm text-slate-700">
                            {manageLinkProblem === 'invalid'
                                ? t('booking:manage_link.expired_text_a28', 'Le lien reçu par e-mail est valable 24 heures, ou il est incomplet. Votre rendez-vous n’est pas modifié pour autant. Connectez-vous à votre compte : dans « Mes rendez-vous », vous pouvez le voir, le déplacer ou l’annuler.')
                                : t('booking:manage_link.unavailable_text_a28', 'Un problème passager empêche de l’afficher. Votre rendez-vous n’est pas modifié. Réessayez, ou retrouvez-le dans « Mes rendez-vous » après vous être connecté(e).')}
                        </p>
                        <div className="flex flex-wrap gap-3">
                            <Link to={`/auth/login?next=${encodeURIComponent('/compte/rendez-vous')}`} data-testid="booking-manage-link-signin"
                                className="inline-flex min-h-11 items-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700">
                                {t('booking:manage_link.signin_a28', 'Me connecter et voir mes rendez-vous')}
                            </Link>
                            {manageLinkProblem === 'unavailable' ? (
                                <button type="button" data-testid="booking-manage-link-retry" onClick={() => { setManageLinkProblem(''); setManageAttempt((n) => n + 1); }}
                                    className="inline-flex min-h-11 items-center rounded-xl border border-indigo-300 px-5 py-2.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50">
                                    {t('booking:public.reessayer', "Réessayer")}
                                </button>
                            ) : null}
                        </div>
                    </section>
                ) : null}

                {/* Step 1: Choose Service (never for a manage link: it opens one appointment, not the booking of a new one) */}
                {step === 1 && !appointmentId && (
                    <div className="space-y-4">
                        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-4">
                            {t('booking:public.choisissez_un_service', "Choisissez un service")}
                        </h2>

                        {loading ? <div className="p-6"><SkeletonList count={3} variant="card" /></div> : error ? (
                            <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center" data-testid="booking-services-error">
                                <p className="text-sm text-slate-700">
                                    {t('booking:public.les_services_n_ont_pas', "Les services n'ont pas pu être chargés. Ce n'est pas une absence de service : réessayez, ou contactez la structure directement.")}
                                </p>
                                <button
                                    type="button"
                                    data-testid="booking-services-retry"
                                    onClick={fetchServices}
                                    className="mt-3 inline-block rounded-lg border border-indigo-300 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
                                >
                                    {t('booking:public.reessayer', "Réessayer")}
                                </button>
                                <Link
                                    to={`/structures/${encodeURIComponent(structureSlug)}`}
                                    className="block text-indigo-600 text-sm font-medium mt-3 hover:underline"
                                >
                                    {t('booking:public.revenir_a_la_fiche_de', "Revenir à la fiche de la structure")}
                                </Link>
                            </div>
                        ) : services.length === 0 ? (
                            <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center" data-testid="booking-services-empty">
                                <CalendarIcon className="mx-auto text-slate-600 mb-3" size={40} />
                                <p className="text-sm text-slate-600">
                                    {t('booking:public.aucun_service_n_est_propose', "Aucun service n'est proposé en ligne pour cette structure. Cela ne dit rien de ce qu'elle propose par ailleurs : consultez sa fiche pour ses coordonnées.")}
                                </p>
                                <Link
                                    to={`/structures/${encodeURIComponent(structureSlug)}`}
                                    className="block text-indigo-600 text-sm font-medium mt-3 hover:underline"
                                >
                                    {t('booking:public.revenir_a_la_fiche_de', "Revenir à la fiche de la structure")}
                                </Link>
                                <Link
                                    to="/structures"
                                    className="text-indigo-600 text-sm font-medium mt-3 inline-block hover:underline"
                                >
                                    {t('booking:public.retour_a_l_annuaire', "Retour à l'annuaire")}
                                </Link>
                            </div>
                        ) : wrongStructure ? (
                            <WrongStructure structureSlug={structureSlug} onBack={() => setWrongStructure(false)} />
                        ) : (
                            <>
                            <p className="text-sm text-slate-700" data-testid="booking-account-note">{t('booking:journey.account_note', 'Vous êtes connecté(e) : votre demande sera suivie dans « Mes rendez-vous ». Choisissez le service qui correspond à votre besoin.')}</p>
                            <SuitabilityQuestions value={suitability} onChange={setSuitability} teamChoice={teamChoice} />
                            {services.map((/** @type {{ durationMinutes: string | number, id: string | number, name: string | number }} */ service) => (
                                <button
                                    type="button"
                                    key={service.id}
                                    data-testid={`booking-service-${service.id}`}
                                    onClick={() => handleSelectService(service)}
                                    className="w-full bg-white p-5 rounded-2xl border border-slate-200 shadow-sm hover:border-indigo-400 hover:shadow-md transition-all flex items-center justify-between group text-start"
                                >
                                    <div className="flex items-center gap-4">
                                        <div className="w-12 h-12 bg-indigo-50 rounded-xl flex items-center justify-center">
                                            <CalendarIcon className="text-indigo-600" size={20} />
                                        </div>
                                        <div>
                                            <p className="font-semibold text-slate-900" {...fr}>
                                                {service.name}
                                            </p>
                                            <p className="text-xs text-slate-600">
                                                {t('booking:public.minutes', '{{minutes}} min', { minutes: service.durationMinutes || 30 })}
                                                {' · '}
                                                <span data-testid={`booking-service-modes-${service.id}`}>{serviceModes(service).map((m) => MODALITY[m]).join(' / ')}</span>
                                            </p>
                                            {service.onlineBooking === 'CONTACT_STRUCTURE' ? <p className="text-xs text-slate-700" data-testid={`booking-service-contact-${service.id}`}>{t('booking:sensitive.contact_badge_r45', 'Rendez-vous à prendre directement auprès de la structure')}</p> : null}
                                        </div>
                                    </div>
                                    <ChevronRight className="rtl-flip text-slate-600 group-hover:text-indigo-600 transition-colors" aria-hidden="true" />
                                </button>
                            ))}
                            {contactOnly ? <ContactStructureNotice /> : null}
                            <button type="button" data-testid="booking-not-listed" onClick={() => setWrongStructure(true)}
                                className="min-h-11 text-sm font-medium text-indigo-800 underline">
                                {t('booking:suitability.not_listed', 'Mon besoin ne figure pas dans cette liste')}
                            </button>
                            </>
                        )}
                    </div>
                )}

                {/* R42 Step 1.5: who to meet (only when the structure offers the choice) */}
                {step === 1.5 && team && (
                    <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-lg space-y-6">
                        <button type="button" onClick={() => setStep(1)} className="flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-indigo-600">
                            <ArrowLeft size={14} className="rtl-flip" aria-hidden="true" /> {t('booking:public.retour_aux_services', "Retour aux services")}
                        </button>
                        <ProfessionalChoice team={team} value={professional} onChange={setProfessional} />
                        <button type="button" data-testid="booking-professional-continue" onClick={() => goToModality(selectedService, professional)}
                            className="w-full min-h-11 bg-slate-900 text-white py-3 rounded-xl font-bold text-sm hover:bg-indigo-700">
                            {t('booking:pro_choice.continue', 'Voir les créneaux disponibles')}
                        </button>
                    </div>
                )}

                {/* R44 Step 1.75: the modality, before the slots */}
                {step === 1.75 && selectedService && (
                    <div className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-lg space-y-6">
                        <button type="button" onClick={() => setStep(team ? 1.5 : 1)} className="flex min-h-11 items-center gap-2 text-xs font-bold text-slate-600 hover:text-indigo-600">
                            <ArrowLeft size={14} className="rtl:rotate-180" aria-hidden="true" /> {t('booking:public.retour_aux_services', "Retour aux services")}
                        </button>
                        <p className="font-bold text-slate-900" {...fr}>{selectedService.name}</p>
                        <ModalityChoice ref={modalityRef} options={modalities} value={bookingMode} location={location} error={modalityError}
                            onChange={(m) => { setBookingMode(m); setModalityError(''); setVideoConsent(false); setVideoConsentError(false); }} />
                        <button type="button" data-testid="booking-modality-continue" onClick={continueFromModality}
                            className="w-full min-h-11 bg-slate-900 text-white py-3 rounded-xl font-bold text-sm hover:bg-indigo-700">
                            {t('booking:pro_choice.continue', 'Voir les créneaux disponibles')}
                        </button>
                    </div>
                )}

                {/* Step 2: Choose Slot */}
                {step === 2 && (
                    <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-lg">
                        <button
                            type="button"
                            onClick={() => setStep(offeredModes.length > 1 ? 1.75 : team ? 1.5 : 1)}
                            className="flex min-h-11 items-center gap-2 text-xs font-bold text-slate-600 hover:text-indigo-600 mb-6"
                        >
                            <ArrowLeft size={14} className="rtl:rotate-180" aria-hidden="true" /> {offeredModes.length > 1 ? t('booking:modality.back', "Changer de modalité") : t('booking:public.retour_aux_services', "Retour aux services")}
                        </button>

                        <div className="flex items-center gap-4 mb-6">
                            <div className="w-10 h-10 bg-indigo-600 rounded-lg flex items-center justify-center">
                                <CalendarIcon className="text-white" size={18} />
                            </div>
                            <div>
                                <p className="font-bold text-slate-900" {...fr}>
                                    {selectedService?.name}
                                </p>
                                <p className="text-[10px] text-emerald-700 font-bold uppercase flex items-center gap-1">
                                    <ShieldCheck size={10} /> {t('booking:public.creneaux_en_temps_reel', "Créneaux en temps réel")}
                                </p>
                            </div>
                        </div>
                        {/* R44: the modality of these slots and what it means, before any commitment */}
                        <div className="mb-6 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3" data-testid="booking-slot-modality">
                            <p className="text-sm text-slate-900"><span className="font-medium">{t('booking:modality.chosen', 'Modalité :')}</span> <span data-testid="booking-slot-mode">{MODALITY[bookingMode] || ''}</span></p>
                            {bookingMode === 'VIDEO' ? <VideoNote sandbox={Boolean(servicesPayload?.video?.sandbox)} testid="booking-slot-video" /> : <LocationNote location={location} testid="booking-slot-location" />}
                            <UnavailableModalities options={modalities} />
                        </div>
                        {slotNotice ? <p role="status" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-testid="booking-slot-notice">{slotNotice}</p> : null}

                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-4">
                            {t('booking:public.creneaux_disponibles', "Créneaux disponibles")}
                        </h3>
                        <nav aria-label={t('booking:public.period_nav_r46', 'Période des créneaux')} className="mb-4 flex flex-wrap items-center justify-between gap-2" data-testid="booking-period">
                            <button type="button" ref={periodPrevRef} data-testid="booking-period-prev" disabled={windowOffset === 0} aria-disabled={loading || windowOffset === 0} onClick={() => moveWindow(-1)}
                                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:opacity-50">
                                {t('booking:public.period_prev_r46', '‹ 14 jours précédents')}
                            </button>
                            <p className="text-sm text-slate-700" aria-live="polite" data-testid="booking-period-label">
                                {t('booking:public.period_label_r46', 'Du {{from}} au {{to}}', {
                                    from: formatDate(`${shownWindow.from}T12:00:00Z`, { weekday: 'short', day: 'numeric', month: 'short' }),
                                    to: formatDate(`${shownWindow.to}T12:00:00Z`, { weekday: 'short', day: 'numeric', month: 'short' }),
                                })}
                            </p>
                            <button type="button" ref={periodNextRef} data-testid="booking-period-next" disabled={windowOffset >= MAX_WINDOW_OFFSET} aria-disabled={loading || windowOffset >= MAX_WINDOW_OFFSET} onClick={() => moveWindow(1)}
                                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:opacity-50">
                                {t('booking:public.period_next_r46', '14 jours suivants ›')}
                            </button>
                        </nav>

                        {loading ? <div className="p-6"><SkeletonList count={3} variant="card" /></div> : slotsError ? (
                            <div className="py-8 text-center" data-testid="booking-slots-error">
                                <p className="text-sm text-slate-700">
                                    {t('booking:public.les_creneaux_n_ont_pas', "Les créneaux n'ont pas pu être chargés. Ce n'est pas une absence de créneau.")}
                                </p>
                                <button
                                    type="button"
                                    data-testid="booking-slots-retry"
                                    onClick={() => fetchSlots(selectedService?.id, professional)}
                                    className="mt-3 rounded-lg border border-indigo-300 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
                                >
                                    {t('booking:public.reessayer', "Réessayer")}
                                </button>
                            </div>
                        ) : slots.length === 0 && alternatives ? (
                            <BookingAlternatives alternatives={alternatives} structureSlug={structureSlug} serviceId={String(selectedService?.id || '')} />
                        ) : slots.length === 0 ? (
                            <p className="text-sm text-slate-600 py-8 text-center" data-testid="booking-slots-empty">
                                {windowOffset === 0
                                    ? t('booking:public.aucun_creneau_disponible_sur_les', "Aucun créneau disponible sur les 14 prochains jours. Choisissez un autre service ou contactez la structure.")
                                    : t('booking:public.no_slot_period_r46', 'Aucun créneau disponible sur cette période. Essayez une autre période, choisissez un autre service ou contactez la structure.')}
                            </p>
                        ) : (
                            <div className="space-y-4 max-h-[400px] overflow-y-auto">
                                {/* Group by date */}
                                {Object.entries(
                                    slots.reduce((acc, slot) => {
                                        const key = slot.displayDate;
                                        if (!acc[key]) acc[key] = [];
                                        acc[key].push(slot);
                                        return acc;
                                    }, {})
                                ).map(([date, dateSlots]) => (
                                    <div key={date}>
                                        <p className="text-xs font-bold text-slate-500 mb-2 uppercase">
                                            {date}
                                        </p>
                                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                                            {dateSlots.map((slot) => (
                                                <button
                                                    type="button"
                                                    key={slot.startAt}
                                                    data-testid="booking-slot"
                                                    onClick={() => handleSelectSlot(slot)}
                                                    className="py-2.5 px-3 bg-slate-50 border border-slate-100 rounded-xl text-sm font-semibold text-slate-700 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 transition-all"
                                                >
                                                    {slot.displayTime}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {/* Step 3: Choose Mode + Confirm */}
                {step === 3 && (
                    <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-lg">
                        <button
                            type="button"
                            onClick={() => setStep(2)}
                            className="flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-indigo-600 mb-6"
                        >
                            <ArrowLeft size={14} className="rtl-flip" aria-hidden="true" /> {t('booking:public.retour', "Retour")}
                        </button>

                        <h2 className="text-xl font-bold text-slate-900 mb-2">
                            {t('booking:public.recapitulatif', "Récapitulatif")}
                        </h2>
                        <p className="text-slate-500 text-sm mb-8">
                            {t('booking:public.verifiez_les_informations_puis_confirmez', "Vérifiez les informations puis confirmez.")}
                        </p>

                        {/* Summary */}
                        <div className="space-y-4 mb-8">
                            <SummaryRow
                                icon={<CalendarIcon className="text-indigo-600" size={18} />}
                                label={t('booking:public.service', "Service")}
                                value={selectedService?.name}
                                valueAttrs={fr}
                            />
                            <SummaryRow
                                icon={<Clock className="text-indigo-600" size={18} />}
                                label={t('booking:public.date_et_heure', "Date et heure")}
                                value={t('booking:modality.date_at', '{{date}} à {{time}}', { date: selectedSlot?.displayDate, time: selectedSlot?.displayTime })}
                            />
                            {/* R44: where (or how) the appointment takes place, before the commitment */}
                            <div className="p-4 bg-slate-50 rounded-xl" data-testid="booking-recap-where">
                                {bookingMode === 'VIDEO' ? <VideoNote sandbox={Boolean(servicesPayload?.video?.sandbox)} testid="booking-recap-video" /> : <LocationNote location={location} testid="booking-recap-location" />}
                            </div>
                        </div>

                        {/* Mode selector */}
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-3">
                            {t('booking:public.type_de_rendez_vous', "Type de rendez-vous")}
                        </h3>
                        <div className="grid grid-cols-2 gap-3 mb-8">
                            {offeredModes.includes('VIDEO') ? (
                            <button
                                type="button"
                                onClick={() => switchMode('VIDEO')}
                                aria-pressed={bookingMode === 'VIDEO'}
                                data-testid="booking-mode-VIDEO"
                                className={`p-4 rounded-xl border-2 text-start transition-all ${bookingMode === 'VIDEO'
                                    ? 'border-indigo-500 bg-indigo-50'
                                    : 'border-slate-200 hover:border-slate-300'
                                    }`}
                            >
                                <Video
                                    className={bookingMode === 'VIDEO' ? 'text-indigo-600' : 'text-slate-600'}
                                    size={20}
                                />
                                <p className="font-semibold text-sm mt-2">{t('booking:public.visioconference', "Visioconférence")}</p>
                                <p className="text-[10px] text-slate-600">
                                    {t('booking:modality.video_short', "Depuis « Mes rendez-vous », après validation par la structure")}
                                </p>
                            </button>
                            ) : null}
                            {offeredModes.includes('IN_PERSON') ? (
                            <button
                                type="button"
                                onClick={() => switchMode('IN_PERSON')}
                                aria-pressed={bookingMode === 'IN_PERSON'}
                                data-testid="booking-mode-IN_PERSON"
                                className={`p-4 rounded-xl border-2 text-start transition-all ${bookingMode === 'IN_PERSON'
                                    ? 'border-indigo-500 bg-indigo-50'
                                    : 'border-slate-200 hover:border-slate-300'
                                    }`}
                            >
                                <MapPin
                                    className={bookingMode === 'IN_PERSON' ? 'text-indigo-600' : 'text-slate-600'}
                                    size={20}
                                />
                                <p className="font-semibold text-sm mt-2">{t('booking:public.sur_place', "Sur place")}</p>
                                <p className="text-[10px] text-slate-600">
                                    {t('booking:public.en_presentiel_a_la_structure', "En présentiel à la structure")}
                                </p>
                            </button>
                            ) : null}
                        </div>
                        <div className="mb-6"><BookingMessageField ref={messageConsentRef} value={message} onChange={(v) => { setMessage(v); if (!v.trim()) { setMessageConsent(false); setMessageConsentError(false); } }} consent={messageConsent} onConsentChange={(v) => { setMessageConsent(v); if (v) setMessageConsentError(false); }} consentError={messageConsentError} disabled={loading} /></div>
                        {confirmationMode === 'APPROVAL' ? (
                            <p className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-testid="booking-approval-notice">
                                {t('booking:journey.approval_notice', 'Cette structure valide chaque demande : votre rendez-vous ne sera confirmé qu’après son accord. Vous serez informé(e) de sa réponse.')}
                            </p>
                        ) : null}
                        {ageStep === 'declare' ? <div className="mb-6"><AgeDeclarationPrompt onDeclared={() => { setAgeStep(''); confirmBooking(); }} /></div> : null}
                        {selectedService?.explicitConsent === true ? (
                            <div className="mb-6"><SensitiveConsentField ref={sensitiveConsentRef} checked={sensitiveConsent} disabled={loading}
                                onChange={(v) => { setSensitiveConsent(v); if (v) setSensitiveConsentError(false); }} error={sensitiveConsentError} /></div>
                        ) : null}
                        {bookingMode === 'VIDEO' ? (
                            <div className="mb-6 space-y-1">
                                <label className="flex items-start gap-2 text-sm text-slate-800" data-testid="booking-video-consent">
                                    <input ref={videoConsentRef} id="booking-video-consent-checkbox" type="checkbox" className="mt-1 h-4 w-4" checked={videoConsent} data-testid="booking-video-consent-checkbox"
                                        aria-invalid={videoConsentError ? true : undefined} aria-describedby={videoConsentError ? 'booking-video-consent-error' : undefined}
                                        onChange={(e) => { setVideoConsent(e.target.checked); if (e.target.checked) setVideoConsentError(false); }} />
                                    <span>{t('booking:public.j_accepte_un_rendez_vous', "J’accepte un rendez-vous en visio : caméra et micro, sans enregistrement.")}</span>
                                </label>
                                {videoConsentError ? (
                                    <p id="booking-video-consent-error" role="alert" className="text-sm font-medium text-red-800" data-testid="booking-video-consent-error">
                                        {t('booking:modality.video_consent_required', 'Accord pour la visio : cochez la case pour demander un rendez-vous à distance, ou choisissez « Sur place ».')}
                                    </p>
                                ) : null}
                            </div>
                        ) : null}

                        <button
                            type="button"
                            onClick={confirmBooking}
                            data-testid="booking-confirm"
                            disabled={loading || ageStep !== ''}
                            className="w-full bg-slate-900 text-white py-4 rounded-xl font-bold text-sm hover:bg-indigo-600 transition-all shadow-lg disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                            {loading ? (
                                <Loader2 className="animate-spin" size={18} />
                            ) : (
                                <CheckCircle2 size={18} />
                            )}
                            {loading ? t('booking:public.confirmation_en_cours', "Confirmation en cours...") : confirmationMode === 'APPROVAL' ? t('booking:journey.send_request', 'Envoyer la demande de rendez-vous') : t('booking:public.confirmer_le_rendez_vous', "Confirmer le rendez-vous")}
                        </button>
                    </div>
                )}

                {/* Step 4: Success */}
                {step === 4 && (
                    <div className="bg-white p-10 rounded-2xl border border-emerald-200 shadow-lg text-center" data-testid="booking-success">
                        <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-6">
                            <CheckCircle2 size={36} />
                        </div>
                        {/* owner usefulness pass (2026-10-25): the « gérer mon rendez-vous » link of the e-mail opens this view — it said « confirmé » even for a
                            cancelled appointment and spoke of a video room for an in-person one; it now reads the appointment's own status and mode */}
                        <h2 className="text-2xl font-bold text-slate-900 mb-2" data-testid="booking-state" data-state={confirmation?.state || ''}>
                            {String(confirmation?.status || '').startsWith('CANCEL') ? t('booking:public.ce_rendez_vous_est_annule_2', "Ce rendez-vous est annulé")
                                : confirmation?.state === 'REQUESTED' ? t('booking:journey.requested_title', 'Demande envoyée : en attente de la structure')
                                : confirmation?.state === 'REFUSED' ? t('booking:state.refused', 'Demande refusée par la structure')
                                : confirmation?.state === 'EXPIRED' ? t('booking:state.expired', 'Demande expirée sans réponse')
                                : t('booking:public.c_est_confirme', "C’est confirmé !")}
                        </h2>
                        {confirmation?.state === 'REQUESTED' ? (
                            <p className="text-slate-700 mb-4 max-w-md mx-auto" data-testid="booking-requested-note">{t('booking:journey.requested_text', 'Ce rendez-vous n’est pas encore confirmé : la structure doit accepter votre demande. Suivez sa réponse dans « Mes rendez-vous ».')}</p>
                        ) : null}
                        {confirmation?.notification ? <div className="mb-4 max-w-md mx-auto"><MailOutcomeNote outcome={confirmation.notification.email} /></div> : null}
                        <p className="text-slate-700 mb-6 max-w-md mx-auto" hidden={confirmation?.state === 'REQUESTED'}>
                            {String(confirmation?.status || '').startsWith('CANCEL') ? t('booking:public.il_n_aura_pas_lieu', "Il n’aura pas lieu. Vous pouvez prendre un autre rendez-vous.") : t('booking:public.votre_rendez_vous_est_enregistre', "Votre rendez-vous est enregistré.")}
                        </p>
                        {/* R44: the place (recorded address) or the honest video access, once more after the booking */}
                        {!String(confirmation?.status || '').startsWith('CANCEL') && confirmation?.state !== 'REFUSED' && confirmation?.state !== 'EXPIRED' ? (
                            <div className="mb-6 max-w-md mx-auto text-start" data-testid="booking-confirmation-where">
                                <p className="mb-2 text-sm text-slate-900"><span className="font-medium">{t('booking:modality.chosen', 'Modalité :')}</span> <span data-testid="booking-confirmation-mode">{MODALITY[confirmation?.mode || bookingMode] || ''}</span></p>
                                {(confirmation?.mode || bookingMode) === 'VIDEO'
                                    ? <VideoNote sandbox={Boolean(confirmation?.video?.service?.sandbox ?? servicesPayload?.video?.sandbox)} testid="booking-confirmation-video" />
                                    : <LocationNote location={confirmation?.location !== undefined ? confirmation.location : location} testid="booking-confirmation-location" />}
                            </div>
                        ) : null}
                        {confirmation?.state === 'REFUSED' && confirmation?.refusal?.reasonCode ? (
                            <p className="mb-6 max-w-md mx-auto text-slate-800" data-testid="booking-refusal-reason">{refusalReasonText(t, confirmation.refusal.reasonCode)}</p>
                        ) : null}
                        {!String(confirmation?.status || '').startsWith('CANCEL') ? (
                            <p className="mb-6 text-sm text-slate-700"><Link className="text-indigo-700 underline" to="/compte/rendez-vous" data-testid="booking-manage-link">{t('booking:public.annuler_ou_deplacer_ce_rendez', "Annuler ou déplacer ce rendez-vous depuis votre espace")}</Link></p>
                        ) : null}

                        {confirmation?.id && (
                            <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 mb-6 inline-block">
                                <p className="text-[10px] font-bold uppercase text-slate-600 mb-1">
                                    {t('booking:public.reference', "Référence")}
                                </p>
                                <p className="text-lg font-mono font-bold text-slate-900">
                                    {confirmation.id.slice(0, 8).toUpperCase()}
                                </p>
                            </div>
                        )}

                        {/* R12 (B04): from the e-mail's link, the appointment can be cancelled without an account session (the link's capability, POST body only) */}
                        {manageCapability && confirmation?.id && String(confirmation.status || '').toLowerCase() === 'cancelled' && (
                            <p role="status" data-testid="booking-cancelled" className="mb-4 text-center font-medium text-slate-900">{t('booking:public.ce_rendez_vous_est_annule', "Ce rendez-vous est annulé.")}</p>
                        )}
                        {manageCapability && confirmation?.id && String(confirmation.status || '').toLowerCase() !== 'cancelled' && (
                            <div className="mb-4 flex flex-col items-center gap-2">
                                {cancelState === 'confirm' || cancelState === 'sending' ? (
                                    <div className="flex flex-wrap justify-center gap-2">
                                        <button type="button" data-testid="booking-cancel-confirm" disabled={cancelState === 'sending'}
                                            className="px-5 py-2.5 bg-red-700 text-white rounded-xl text-sm font-medium hover:bg-red-800"
                                            onClick={async () => {
                                                setCancelState('sending');
                                                try {
                                                    const res = await csrfFetch(`/api/rdv/appointments/${encodeURIComponent(confirmation.id)}/cancel`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: manageCapability }) });
                                                    const data = await res.json().catch(() => null);
                                                    if (!res.ok || !data) { setCancelState('failed'); return; }
                                                    setConfirmation((c) => ({ ...c, ...data })); setCancelState('idle');
                                                } catch { setCancelState('failed'); }
                                            }}>{t('booking:public.confirmer_l_annulation', "Confirmer l’annulation")}</button>
                                        <button type="button" onClick={() => setCancelState('idle')} className="px-5 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-sm font-medium">{t('booking:public.garder_le_rendez_vous', "Garder le rendez-vous")}</button>
                                    </div>
                                ) : (
                                    <button type="button" data-testid="booking-cancel" onClick={() => setCancelState('confirm')} className="px-5 py-2.5 border border-red-700 text-red-800 rounded-xl text-sm font-medium hover:bg-red-50">{t('booking:public.annuler_ce_rendez_vous', "Annuler ce rendez-vous")}</button>
                                )}
                                {cancelState === 'failed' && <p role="alert" className="text-sm text-red-800">{t('booking:public.l_annulation_n_a_pas', "L’annulation n’a pas pu être faite. Réessayez, ou contactez la structure.")}</p>}
                            </div>
                        )}
                        <div className="flex flex-wrap justify-center gap-3">
                            {confirmation?.calendar?.content && String(confirmation.status || '').toLowerCase() !== 'cancelled' && (
                                <button
                                    type="button"
                                    onClick={downloadCalendar}
                                    data-testid="booking-download-ics"
                                    className="px-5 py-2.5 bg-emerald-700 text-white rounded-xl text-sm font-medium hover:bg-emerald-800 transition-colors"
                                >
                                    {t('booking:public.ajouter_au_calendrier_ics', "Ajouter au calendrier (.ics)")}
                                </button>
                            )}
                            <Link
                                to="/compte/messages"
                                className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-medium hover:bg-indigo-700 transition-colors"
                            >
                                {t('booking:public.mes_messages', "Mes messages")}
                            </Link>
                            {nextPath && (
                                <Link
                                    to={nextPath}
                                    data-testid="booking-return-to-journey"
                                    className="px-5 py-2.5 bg-blue-50 text-blue-700 rounded-xl text-sm font-medium hover:bg-blue-100 transition-colors"
                                >
                                    {journeyAideSlug ? t('booking:public.retour_a_l_aide', "Retour à l’aide") : t('booking:public.reprendre_mon_parcours', "Reprendre mon parcours")}
                                </Link>
                            )}
                            <Link
                                to="/"
                                className="px-5 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-sm font-medium hover:bg-slate-200 transition-colors"
                            >
                                {t('booking:public.retour_a_l_accueil', "Retour à l'accueil")}
                            </Link>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

function StepIndicator(/** @type {{ current: number, label: string, target: number, until: number, n: number }} */ { current, target, until, label, n }) {
    const active = current >= target;
    const isNow = current >= target && current < until;

    return (
        <li className="flex flex-1 flex-col items-center gap-1.5 text-center" aria-current={isNow ? 'step' : undefined}>
            <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all ${active
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-200 text-slate-600'
                    } ${isNow ? 'ring-4 ring-indigo-100' : ''}`}
            >
                {active && !isNow ? <CheckCircle2 size={14} aria-hidden="true" /> : n}
            </div>
            <span
                className={`text-[10px] font-bold uppercase tracking-wider ${active ? 'text-slate-800' : 'text-slate-600'
                    }`}
            >
                {label}
            </span>
        </li>
    );
}

// @ts-ignore
function SummaryRow({ icon, label, value, valueAttrs = {} }) {
    return (
        <div className="flex items-center gap-4 p-4 bg-slate-50 rounded-xl">
            <div className="p-2.5 bg-white rounded-lg shadow-sm">{icon}</div>
            <div>
                <p className="text-[10px] font-bold uppercase text-slate-600">
                    {label}
                </p>
                <p className="font-semibold text-slate-900" {...valueAttrs}>{value}</p>
            </div>
        </div>
    );
}

function createIdempotencyKey() {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();

    if (cryptoApi?.getRandomValues) {
        const bytes = new Uint8Array(16);
        cryptoApi.getRandomValues(bytes);
        return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    }

    throw new Error(i18n.t('booking:public.secure_generator', 'Générateur sécurisé indisponible. Veuillez recharger la page.'));
}

function getToken() {
    if (typeof window === 'undefined') return null;
    return sessionStorage.getItem('access_token') || localStorage.getItem('pro_token') || null;
}
