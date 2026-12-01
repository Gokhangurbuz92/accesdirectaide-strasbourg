// @ts-nocheck
import { Link } from 'react-router-dom';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';

/**
 * R11-X M13 — the one degraded state of the R11 screens (src/lib/degradedState.js classifies the failure). It says what really happened, whether
 * anything was recorded (a failed write: « rien n'a été enregistré »), offers a retry only when it can help, and gives the alternatives that work without
 * the platform (the structure's phone or reception for a person; the structure's own paper procedure for a professional — never a copy kept in the
 * browser). A closed function is « pas encore ouvert », never an outage.
 * @param {{ failure: { kind: string, code?: string, retryable: boolean, writeLost: boolean } | null, onRetry?: () => void, audience?: 'pro' | 'citizen',
 *   what?: string, alternatives?: string[], testId?: string }} props
 */
export default function DegradedNotice({ failure, onRetry, audience = 'pro', what, alternatives = [], testId = 'degraded-notice' }) {
  const { t } = useT('degraded');
  if (!failure) return null;
  const subject = what || t('degraded:what.default', 'cette information');
  const headline = {
    OFFLINE: t('degraded:kind.offline', 'Pas de connexion : la demande n’a pas atteint le service.'),
    NOT_OPEN: t('degraded:kind.not_open', 'Cette fonction n’est pas encore ouverte ici. Ce n’est pas une panne : aucune donnée n’a été lue.'),
    PROTECTED_STORE: t('degraded:kind.protected_store', 'Le stockage protégé du suivi n’est pas disponible pour le moment : aucun texte n’a été lu ni enregistré.'),
    AT_HDS: t('degraded:kind.at_hds', 'Ce texte relève de l’hébergeur certifié des données de santé, qui n’est pas joignable depuis cet écran : il n’a pas été enregistré ici.'),
    SERVICE_UNAVAILABLE: t('degraded:kind.unavailable', 'Le service ne répond pas pour le moment (base de données ou fournisseur indisponible).'),
    CONFLICT: t('degraded:kind.conflict', 'Cet élément a été modifié entre-temps : rechargez la page. Rien n’a été écrasé.'),
    FORBIDDEN: t('degraded:kind.forbidden', 'Vous n’avez pas accès à cet élément.'),
    NOT_FOUND: t('degraded:kind.not_found', 'Cet élément n’existe pas ou ne vous est pas accessible.'),
    INVALID: t('degraded:kind.invalid', 'La demande n’a pas été acceptée : vérifiez les champs.'),
    RATE_LIMITED: t('degraded:kind.rate_limited', 'Trop de demandes en peu de temps : patientez une minute puis réessayez.'),
    UNKNOWN: t('degraded:kind.unknown', 'Une erreur inattendue est survenue.'),
  }[failure.kind] || t('degraded:kind.unknown', 'Une erreur inattendue est survenue.');
  const notSaved = failure.writeLost && failure.kind !== 'NOT_OPEN';
  const outage = ['OFFLINE', 'PROTECTED_STORE', 'SERVICE_UNAVAILABLE', 'AT_HDS'].includes(failure.kind);
  const defaults = audience === 'citizen'
    ? [t('degraded:alt.citizen_phone', 'Vous pouvez joindre la structure par téléphone ou vous présenter à son accueil : la démarche ne dépend pas de cette page.')]
    : [t('degraded:alt.pro_paper', 'Suivez la procédure dégradée de votre structure (papier ou téléphone) et ressaisissez ensuite : rien n’est gardé dans ce navigateur.')];
  const alts = outage ? [...alternatives, ...defaults] : alternatives;
  return (
    <section role="alert" className="rounded-xl border border-ada-line-strong bg-ada-sunken p-4 text-sm text-ada-ink" data-testid={testId} data-kind={failure.kind}>
      <p className="font-semibold">{headline}</p>
      {notSaved && <p className="mt-1">{t('degraded:not_saved', 'Rien n’a été enregistré : {{what}} n’a pas été modifié(e).', { what: subject })}</p>}
      {alts.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 ps-5">
          {alts.map((a) => <li key={a}>{a}</li>)}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {failure.retryable && onRetry && (
          <Button type="button" variant="outline" className="min-h-11" onClick={onRetry} data-testid={`${testId}-retry`}>
            <RotateCcw className="me-2 h-4 w-4" aria-hidden="true" />{t('degraded:retry', 'Réessayer')}
          </Button>
        )}
        {outage && <Link to="/status" className="min-h-11 py-2 text-ada-link underline">{t('degraded:status_link', 'Voir l’état du service')}</Link>}
        {failure.code && <span className="text-xs text-ada-ink-3">{t('degraded:code', 'Code : {{code}}', { code: failure.code })}</span>}
      </div>
    </section>
  );
}
