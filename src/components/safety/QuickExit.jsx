import { useEffect } from 'react';
import { LogOut, Phone } from 'lucide-react';
import { formatDate, useT } from '@/i18n';
import { EMERGENCY_FICHE, EMERGENCY_NUMBERS, QUICK_EXIT_URL, SAFETY_NUMBERS, quickExit, quickExitShortcut } from '@/lib/safety';

/**
 * R11-E (CC:OPP-10, directive 03 §5) — « Quitter rapidement », on safety-sensitive pages. A real link (works without JavaScript) whose click replaces this
 * page with a neutral site. The text says honestly what it does NOT do: it does not erase the browser history.
 * @param {{ className?: string }} props
 */
export function QuickExitButton({ className = '' }) {
  const { t } = useT('journey');
  // R12.2-D: the same way out from the keyboard (Shift three times in a row), only while this button is on the page
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const pressed = quickExitShortcut();
    const onKey = (/** @type {KeyboardEvent} */ e) => { if (pressed(e)) quickExit(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className={`print:hidden ${className}`.trim()} data-testid="quick-exit">
      <a href={QUICK_EXIT_URL} rel="noreferrer" data-testid="quick-exit-button"
        onClick={(e) => { e.preventDefault(); quickExit(); }}
        className="ada-target inline-flex min-h-11 items-center gap-2 rounded-lg bg-ada-danger px-4 py-2 font-semibold text-white shadow focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ada-focus">
        <LogOut className="h-4 w-4 rtl-flip" aria-hidden="true" />{t('journey:exit.button', 'Quitter rapidement ce site')}
      </a>
      <p className="mt-1 max-w-prose text-xs text-ada-ink-2" data-testid="quick-exit-note">
        {t('journey:exit.note', 'Ce bouton ouvre un site météo à la place de cette page. Il n’efface pas votre historique de navigation : pour ne pas laisser de trace, utilisez la navigation privée ou effacez l’historique ensuite.')}
      </p>
      <p className="mt-1 max-w-prose text-xs text-ada-ink-2" data-testid="quick-exit-shortcut">
        {t('journey:exit.shortcut', 'Au clavier : appuyez 3 fois de suite sur la touche Maj (⇧).')}
      </p>
    </div>
  );
}

/**
 * R11-E (CC:OPP-10/17) — the verified crisis numbers, with their official source (Service-Public fiche of the catalogue). Labels stay French: they name
 * French services. @param {{ headingLevel?: 2 | 3 }} props
 */
export function SafetyNumbers({ headingLevel = 2 }) {
  const { t } = useT('journey');
  const H = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <section aria-labelledby="safety-numbers-title" className="rounded-xl border border-ada-danger bg-ada-danger-soft p-4" data-testid="safety-numbers">
      <H id="safety-numbers-title" className="flex items-center gap-2 text-base font-semibold text-ada-ink"><Phone className="h-4 w-4" aria-hidden="true" />{t('journey:safety.title', 'En danger ou en détresse : appelez')}</H>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {SAFETY_NUMBERS.map((n) => (
          <li key={n} className="flex items-baseline gap-2">
            <a href={`tel:${n}`} dir="ltr" className="ada-target min-w-[3.5rem] font-bold text-ada-ink underline underline-offset-2">{n}</a>
            <span lang="fr" dir="ltr" className="text-sm text-ada-ink-2">{/** @type {Record<string, string>} */ (EMERGENCY_NUMBERS)[n]}</span>
          </li>
        ))}
      </ul>
      {EMERGENCY_FICHE ? (
        <p className="mt-2 text-xs text-ada-ink-2" data-testid="safety-numbers-source">
          {t('journey:safety.source', 'Numéros officiels — source : fiche {{id}} de Service-Public, mise à jour le {{changed}}.', { id: EMERGENCY_FICHE.id, changed: EMERGENCY_FICHE.modifiedAt ? formatDate(`${EMERGENCY_FICHE.modifiedAt}T12:00:00Z`) : '' })}{' '}
          <a href={EMERGENCY_FICHE.url} target="_blank" rel="noopener noreferrer" className="underline">{t('journey:safety.source_link', 'Voir la fiche')}<span className="sr-only">{t('journey:new_window', ' (nouvelle fenêtre)')}</span></a>
        </p>
      ) : null}
    </section>
  );
}
