// @ts-nocheck
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileSignature } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT } from '@/i18n';

/** « v12-2026-12-03 » → « v12 » */
const shortVersion = (v) => (String(v || '').match(/^v\d+/) || [String(v || '')])[0];

/**
 * R12 (03/12/2026) — the structure has not accepted the « conditions applicables aux structures » version in force (api/_services/structure-terms.js,
 * served by /api/pro/me `structureTerms`). A structure administrator reads the conditions and accepts them for the structure (a session with the second
 * factor, as the other sensitive actions); any other member is told to ask an administrator. Until then the role-3 writes (reception counting,
 * collective sessions, internal organisation, v2 allocation) are refused 403 STRUCTURE_TERMS_NOT_ACCEPTED; reading, exports and deletions keep working.
 * Nothing is shown when the structure is up to date or the status is unknown (the server gate stays closed either way).
 * @param {{ terms: null | { required: string | null, accepted: string | null, satisfied: boolean, path?: string, canAccept?: boolean, mfa?: boolean }, onAccepted?: (t: any) => void }} props
 */
export default function StructureTermsBanner({ terms, onAccepted }) {
    const { t } = useT('pro');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [done, setDone] = useState(false);
    if (done) {
        return <p role="status" className="mb-4 rounded-lg border border-green-300 bg-green-50 p-3 text-sm text-green-900" data-testid="structure-terms-accepted">{t('pro:structure_terms.accepted', 'Merci : les conditions pour les structures sont acceptées pour votre structure. L’acceptation est enregistrée et journalisée.')}</p>;
    }
    if (!terms || terms.satisfied || !terms.required) return null;
    const version = shortVersion(terms.required);
    const path = terms.path || '/conditions-structures';

    if (!terms.canAccept) {
        return (
            <p role="note" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" data-testid="structure-terms-member-notice">
                {t('pro:structure_terms.member_notice', 'Votre structure doit accepter la nouvelle version ({{version}}) des conditions pour les structures. En attendant, l’accueil, les actions collectives, l’organisation interne et l’allocation v2 ne peuvent pas être modifiés : demandez à un·e administrateur·rice de la structure de les accepter.', { version })}
            </p>
        );
    }

    const accept = async () => {
        setBusy(true); setError('');
        try {
            const out = await proRdvRequest('/api/pro/structure-terms', { method: 'POST', body: { action: 'accept', version: terms.required } });
            setDone(true);
            if (onAccepted) onAccepted({ ...terms, accepted: out?.accepted || terms.required, satisfied: true });
        } catch (err) {
            setError(err?.payload?.message || t('pro:structure_terms.error', 'L’acceptation n’a pas pu être enregistrée. Réessayez plus tard.'));
        }
        setBusy(false);
    };

    return (
        <section aria-labelledby="structure-terms-title" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950" data-testid="structure-terms-banner">
            <h2 id="structure-terms-title" className="flex items-center gap-2 text-base font-semibold">
                <FileSignature className="h-5 w-5 shrink-0" aria-hidden="true" />
                {t('pro:structure_terms.title', 'Nouvelle version des conditions pour les structures ({{version}})', { version })}
            </h2>
            <p className="mt-2">
                {t('pro:structure_terms.body', 'Cette version précise les engagements d’AccesDirectAide lorsqu’il agit pour le compte de votre structure (article 28 du RGPD) : accueil, actions collectives, allocation v2 des rendez-vous et organisation interne. Tant qu’un·e administrateur·rice ne l’a pas acceptée au nom de la structure, ces fonctions ne peuvent pas être modifiées ; la consultation, les exports et les suppressions restent possibles.')}
            </p>
            <p className="mt-2">
                <a href={path} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-900 underline">
                    {t('pro:structure_terms.read_link', 'Lire les conditions pour les structures ({{version}})', { version })}
                    <span className="sr-only"> {t('pro:structure_terms.new_tab', '(nouvel onglet)')}</span>
                </a>
            </p>
            {terms.mfa ? (
                <div className="mt-3">
                    <Button type="button" onClick={accept} disabled={busy} aria-busy={busy || undefined} data-testid="structure-terms-accept">
                        {t('pro:structure_terms.accept', 'J’accepte les conditions {{version}} au nom de la structure', { version })}
                    </Button>
                </div>
            ) : (
                <p className="mt-3" data-testid="structure-terms-mfa">
                    {t('pro:structure_terms.mfa_needed', 'Pour accepter au nom de la structure, connectez-vous avec la double authentification.')}{' '}
                    <Link to="/pro/mfa-settings" className="font-medium text-blue-900 underline">{t('pro:structure_terms.mfa_link', 'Double authentification')}</Link>
                </p>
            )}
            {error ? <p role="alert" className="mt-2 text-red-800">{error}</p> : null}
        </section>
    );
}
