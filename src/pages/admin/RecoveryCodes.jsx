import { useEffect, useState } from 'react';
import { apiClient } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useT, formatDateTime } from '@/i18n';

/**
 * R11 / B11 part B — the administrator's MFA recovery codes (sealed emergency kit, owner decision Y05). The codes are shown ONCE, here, right after they
 * are issued; the server keeps only their hashes. Nothing on this page resets or disables MFA.
 * @param {{ codes: string[] }} props
 */
export function RecoveryCodeList({ codes }) {
    const { t } = useT('admin');
    return (
        <div className="space-y-2 text-sm" data-testid="admin-recovery-codes">
            <p className="font-medium">{t('admin:recovery.shown_once', 'Vos codes de secours (affichés une seule fois) :')}</p>
            <ol className="grid grid-cols-2 gap-1 rounded border bg-ada-sunken p-3 font-mono text-base" aria-label={t('admin:recovery.list_label', 'Codes de secours')}>
                {codes.map((c) => <li key={c}>{c}</li>)}
            </ol>
            <p>{t('admin:recovery.keep_offline', 'Recopiez-les sur papier et placez-les dans l’enveloppe scellée du kit de secours. Chaque code ne sert qu’une fois ; ne les photographiez pas et ne les envoyez à personne.')}</p>
        </div>
    );
}

/** Paramètres › Sécurité: how many codes remain, and a new set confirmed by a fresh 6-digit code. */
export default function RecoveryCodesCard() {
    const { t } = useT('admin');
    const [status, setStatus] = useState(/** @type {{ issued: boolean, remaining: number, issuedAt: string | null } | null} */ (null));
    const [code, setCode] = useState('');
    const [codes, setCodes] = useState(/** @type {string[]} */ ([]));
    const [msg, setMsg] = useState(''); const [refused, setRefused] = useState(false);
    // AUD-306: a failed status read is said as such — never « Aucun code de secours », which would be a false security statement
    const [loadFailed, setLoadFailed] = useState(false);
    useEffect(() => { apiClient.auth.adminRecoveryCodesStatus().then((s) => { setStatus(s); setLoadFailed(false); }).catch(() => { setStatus(null); setLoadFailed(true); }); }, []);
    const regenerate = async (/** @type {{ preventDefault: () => void }} */ e) => {
        e.preventDefault(); setMsg(''); setRefused(false);
        try {
            const out = await apiClient.auth.adminRegenerateRecoveryCodes(code.trim());
            setCodes(out.codes || []); setCode('');
            setStatus({ issued: true, remaining: (out.codes || []).length, issuedAt: out.issuedAt }); setLoadFailed(false);
            setMsg(t('admin:recovery.regenerated', 'Nouveaux codes créés : les anciens ne fonctionnent plus.'));
        } catch { setRefused(true); setMsg(t('admin:recovery.refused', 'Code invalide ou expiré : aucun nouveau code n’a été créé.')); }
    };
    return (
        <div className="space-y-3 rounded-lg border border-ada-line bg-ada-surface p-4" data-testid="admin-recovery-card">
            <span className="text-sm font-medium">{t('admin:recovery.title', 'Codes de secours MFA')}</span>
            {loadFailed ? <p role="alert" className="text-xs font-medium text-ada-danger" data-testid="admin-recovery-load-failed">{t('admin:recovery.load_failed', 'L’état des codes de secours n’a pas pu être lu. Rechargez la page avant de conclure qu’il n’en reste aucun.')}</p> : <p className="text-xs text-ada-ink-2">{status?.issued
                ? t('admin:recovery.status', '{{n}} code(s) restant(s), créés le {{date}}.', { n: status.remaining, date: status.issuedAt ? formatDateTime(status.issuedAt) : '—' })
                : t('admin:recovery.none', 'Aucun code de secours : créez-en pour le kit de secours scellé.')}</p>}
            <form onSubmit={regenerate} className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                    <label htmlFor="recovery-fresh-code" className="text-xs">{t('admin:recovery.fresh_code', 'Code à 6 chiffres de votre application')}</label>
                    <Input id="recovery-fresh-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required className="w-32" />
                </div>
                <Button type="submit" variant="outline" size="sm">{t('admin:recovery.generate', 'Créer de nouveaux codes')}</Button>
            </form>
            {msg ? <p role={refused ? 'alert' : 'status'} className={refused ? 'text-sm font-medium text-ada-danger' : 'text-sm text-ada-ink'}>{msg}</p> : null}
            {codes.length ? <RecoveryCodeList codes={codes} /> : null}
        </div>
    );
}
