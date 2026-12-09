// Gate for /rdv/:slug/booking: citizens must hold a verified session (GET /api/auth/me); signed capability links stay available.
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import PublicBooking from './PublicBooking.jsx';
import {
  hasBookingManagementCapability,
  classifyCitizenBookingAccess,
  citizenBookingLoginUrl,
} from '@/lib/rdvBookingAccess';
import { useT } from '@/i18n';
import SEO from '@/components/SEO';

export default function PublicBookingAccessGate() {
  const location = useLocation();
  const { structureSlug = '' } = useParams();
  const { t } = useT('booking');
  const key = `${location.pathname}${location.search}`;
  const managementKey = useRef('');
  const [result, setResult] = useState({ key: '', status: 'checking' });

  useEffect(() => {
    // Existing one-time, signed capability flow stays available without a login.
    // The booking backend validates the token before returning personal details.
    if (hasBookingManagementCapability(location.search, location.hash)) {
      managementKey.current = key;
    }
    if (managementKey.current === key) {
      setResult({ key, status: 'allowed' });
      return;
    }

    const controller = new AbortController();
    setResult({ key, status: 'checking' });

    (async () => {
      try {
        const response = await fetch('/api/auth/me', {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        const body = await response.json().catch(() => null);
        if (controller.signal.aborted) return;

        const status = classifyCitizenBookingAccess(response.status, body);
        if (status === 'login') {
          // R12.2: an unknown place is said before any sign-in (the public structure read answers 404 for an unknown slug)
          const place = await fetch(`/api/structures/${encodeURIComponent(structureSlug)}`, { cache: 'no-store', signal: controller.signal }).catch(() => null);
          if (controller.signal.aborted) return;
          if (place && place.status === 404) { setResult({ key, status: 'not-found' }); return; }
          // R42 (DEC-R42-01): asking for an appointment always needs a citizen account — the booking context (structure, service, professional) is kept in a
          // safe `next` path and validated again by the server after login
          window.location.replace(citizenBookingLoginUrl(location.pathname, location.search));
          return;
        }
        setResult({ key, status });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key, status: 'unavailable' });
      }
    })();

    return () => controller.abort();
  }, [key, structureSlug, location.pathname, location.search, location.hash]);

  const status = result.key === key ? result.status : 'checking';
  if (status === 'allowed') return <PublicBooking />;

  // R13 sweep (RGAA 8.6): each state of the gate names the page (the document kept the generic site title)
  const pageTitle = status === 'checking' ? t('booking:gate.checking', 'Vérification de votre session...')
    : status === 'not-found' ? t('booking:gate.not_found_title', 'Lieu introuvable')
      : status === 'verify-email' ? t('booking:gate.verify_email_title', 'Adresse e-mail à vérifier')
        : t('booking:gate.unavailable_title', 'Réservation temporairement indisponible');
  return (
    <section className="mx-auto max-w-xl px-6 py-16 text-center" aria-live="polite">
      <SEO title={pageTitle} noindex />
      {status === 'checking' ? (
        <p role="status">{t('booking:gate.checking', 'Vérification de votre session...')}</p>
      ) : status === 'not-found' ? (
        <>
          <h1 className="text-xl font-semibold text-slate-900">{t('booking:gate.not_found_title', 'Lieu introuvable')}</h1>
          <p className="mt-3 text-slate-700">{t('booking:gate.not_found_text', "Ce lien ne correspond à aucun lieu référencé sur AccesDirectAide. Il a peut-être changé ou été retiré.")}</p>
          <Link to="/structures" className="mt-5 inline-block rounded bg-slate-900 px-4 py-2 text-white" data-testid="booking-gate-not-found-directory">
            {t('booking:gate.not_found_link', "Chercher dans l'annuaire")}
          </Link>
        </>
      ) : status === 'verify-email' ? (
        <>
          <h1 className="text-xl font-semibold text-slate-900">{t('booking:gate.verify_email_title', 'Adresse e-mail à vérifier')}</h1>
          <p className="mt-3 text-slate-700">{t('booking:gate.verify_email_text', 'Vérifiez votre adresse e-mail avant de réserver un rendez-vous.')}</p>
        </>
      ) : (
        <>
          <h1 className="text-xl font-semibold text-slate-900">{t('booking:gate.unavailable_title', 'Réservation temporairement indisponible')}</h1>
          <p className="mt-3 text-slate-700">{t('booking:gate.unavailable_text', 'Votre session ne peut pas être vérifiée. Réessayez sans désactiver les protections.')}</p>
          <button type="button" className="mt-5 rounded bg-slate-900 px-4 py-2 text-white" onClick={() => window.location.reload()}>
            {t('booking:gate.retry', 'Réessayer')}
          </button>
        </>
      )}
    </section>
  );
}
