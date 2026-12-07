// @ts-nocheck
import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { citizenApi } from '@/lib/citizenApi';
import { useT } from '@/i18n';

/**
 * R11-E (CC:OPP-10/17, M07, directive 03 §5: violence, coercive control, shared mailbox or phone) — « Messages discrets »: with it on, every e-mail, SMS,
 * push or Telegram notice about an appointment uses the neutral wording (no structure, service, date or place, no calendar file), even for a service
 * verified ordinary (api/lib/notification-privacy.js). Off by default; stored on the server (api/_services/citizen-privacy-prefs.js), never in the
 * browser. Honest scope: it changes what is SENT, not what is shown in Mon Espace once signed in.
 */
export default function DiscreetNoticesToggle() {
  const { t } = useT('journey');
  const [state, setState] = useState({ loaded: false, on: false, night: false, busy: false, error: '', saved: false });
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => citizenApi.privacyPrefs()).then((p) => { if (live) setState((s) => ({ ...s, loaded: true, on: Boolean(p?.privacy?.neutralNotices), night: Boolean(p?.privacy?.nightNudges) })); })
      .catch(() => { if (live) setState((s) => ({ ...s, loaded: false })); });
    return () => { live = false; };
  }, []);
  if (!state.loaded) return null;
  const change = async (on, key = 'neutral_notices') => {
    if (state.busy) return;   // one request at a time
    setState((s) => ({ ...s, busy: true, error: '', saved: false }));
    try {
      const out = await citizenApi.setPrivacyPref(key, on);
      setState((s) => ({ ...s, busy: false, on: Boolean(out?.privacy?.neutralNotices), night: Boolean(out?.privacy?.nightNudges), saved: true }));
    } catch (err) { setState((s) => ({ ...s, busy: false, error: err?.message || '' })); }
  };
  return (
    <Card data-testid="discreet-notices">
      <CardHeader><CardTitle as="h2" className="text-lg">{t('journey:discreet.title', 'Messages discrets')}</CardTitle></CardHeader>
      <CardContent className="space-y-2 text-sm text-ada-ink-2">
        <label className="flex min-h-11 items-start gap-2 font-medium text-ada-ink">
          <input type="checkbox" className="mt-1 h-6 w-6 shrink-0" data-testid="discreet-notices-toggle" checked={state.on} disabled={state.busy} onChange={(e) => change(e.target.checked)} />
          {t('journey:discreet.label', 'Rendre tous mes messages discrets (e-mail, SMS, notifications)')}
        </label>
        <p>{t('journey:discreet.body', 'Les messages diront seulement qu’une nouvelle information vous attend dans votre espace : ni le nom de la structure, ni le service, ni la date, ni le lieu. Utile si quelqu’un d’autre peut voir votre téléphone ou votre messagerie.')}</p>
        {/* R12.1 (D1-§6-09, M07): quiet hours 21:00–08:00 for push and Telegram nudges, on unless the person allows night nudges (server: night_nudges) */}
        <label className="flex min-h-11 items-start gap-2 font-medium text-ada-ink">
          <input type="checkbox" className="mt-1 h-6 w-6 shrink-0" data-testid="night-nudges-toggle" checked={state.night} disabled={state.busy} onChange={(e) => change(e.target.checked, 'night_nudges')} />
          {t('journey:discreet.night_label', 'Envoyer aussi les notifications push et Telegram la nuit (21 h – 8 h)')}
        </label>
        <p>{t('journey:discreet.night_body', 'Par défaut, rien n’est envoyé sur votre téléphone entre 21 h et 8 h : l’e-mail et votre espace gardent l’information, la notification arrive le matin.')}</p>
        <p>{t('journey:discreet.scope', 'Une fois connecté, Mon Espace affiche toujours le détail. Pensez à vous déconnecter sur un appareil partagé.')}</p>
        <p role="status" aria-live="polite">{state.saved ? t('journey:discreet.saved', 'Réglage enregistré.') : ''}</p>
        {state.error ? <p role="alert" className="text-ada-danger">{state.error}</p> : null}
      </CardContent>
    </Card>
  );
}
