// @ts-nocheck
import { csrfFetch } from '@/lib/csrf';
import i18n from '@/i18n';
import { toast } from '@/components/ui/use-toast';
import { clearOfflineParcours } from '@/lib/offlineParcours';
import { storage } from '@/lib/storage';

/**
 * R11-E (directive 03 §3.6 « shared-device behaviour », §5 shared devices): what this browser keeps of the person's situation is removed at sign-out, even
 * when the server cannot be reached — the copy of Mon Parcours (G14-LITE), the questionnaire and assistant answers (src/lib/storage.js) and this tab's
 * session storage. Interface choices (language, text size, theme) are not personal information and stay. Never throws.
 */
export async function clearDeviceOnSignOut() {
    try { await clearOfflineParcours(); } catch { /* nothing kept */ }
    try { storage.clearAll(); } catch { /* storage blocked: nothing kept */ }
    try { if (typeof sessionStorage !== 'undefined') sessionStorage.clear(); } catch { /* storage blocked: nothing kept */ }
}

/**
 * K0: logout is a protected POST like every mutation. It used to be sent WITHOUT the CSRF header: the API answered 403, the session cookie stayed, and the page
 * reloaded as if the person had left (dangerous on a shared device). Now the CSRF pair is sent and a refused logout is said, never hidden.
 * @returns {Promise<boolean>}
 */
export async function logoutOnServer() {
    // G14-LITE: the copy of Mon Parcours kept on this device (if the person chose it) is erased FIRST — even when the server cannot be reached;
    // R11-E: with the questionnaire answers and this tab's session storage (shared-device cleanup)
    await clearDeviceOnSignOut();
    try {
        const res = await csrfFetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
        if (res.ok) { await endFranceConnectSession(); return true; }
    } catch {
        // network failure: same message below
    }
    // A-13: said in the interface language through the page's live region (the toaster), not a blocking French window.alert
    toast({ variant: 'destructive', title: i18n.t('layout:logout_failed', 'La déconnexion a échoué. Réessayez ; sur un appareil partagé, fermez aussi le navigateur.') });
    return false;
}

/**
 * R46 / N08: after a FranceConnect sign-in (marker cookie « ada_fc=1 », no secret) the provider's session is ended too (RP-initiated logout): the server
 * clears its id_token cookie and returns the provider's end-session address, where the browser goes (the provider sends it back to the home page).
 */
async function endFranceConnectSession() {
    if (typeof document === 'undefined' || !/(?:^|;\s*)ada_fc=1(?:;|$)/.test(document.cookie)) return;
    try {
        const res = await csrfFetch('/api/auth/franceconnect/logout', { method: 'POST', credentials: 'include' });
        const data = await res.json().catch(() => ({}));
        if (data?.endSessionUrl) window.location.assign(data.endSessionUrl);
    } catch {
        // the ADA session is already revoked; the provider's own session ends with its own timeout
    }
}
