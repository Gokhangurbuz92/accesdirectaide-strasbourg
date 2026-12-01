import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';

/**
 * R11-E (directive 03 §3.6) — the visible save state of a form stored on the server (src/hooks/useSaveQueue.js), in a polite live region; a refusal is
 * an alert. « Hors connexion » keeps the change in this page only and says so. @param {{ queue: ReturnType<typeof import('@/hooks/useSaveQueue').default>, testid?: string }} props
 */
export default function SaveStateNote({ queue, testid = 'save-state' }) {
  const { t } = useT('journey');
  const { state, error, savedAt, retry } = queue;
  return (
    <div className="text-sm" data-testid={testid} data-state={state}>
      <p role="status" aria-live="polite" className="text-ada-ink-2">
        {state === 'saving' ? t('journey:save.saving', 'Enregistrement…') : null}
        {state === 'saved' && savedAt ? t('journey:save.saved', 'Enregistré à {{time}}.', { time: formatDate(savedAt, { timeStyle: 'short' }) }) : null}
        {state === 'offline' ? t('journey:save.offline', 'Pas de connexion : votre dernier changement n’est pas encore enregistré. Il reste sur cette page et sera envoyé dès le retour de la connexion. Ne fermez pas cette page.') : null}
      </p>
      {state === 'error' ? <p role="alert" className="text-ada-danger">{error || t('journey:save.error', 'Le changement n’a pas été enregistré.')}</p> : null}
      {state === 'offline' ? <Button type="button" size="sm" variant="outline" className="mt-1" onClick={() => { void retry(); }} data-testid={`${testid}-retry`}>{t('journey:save.retry', 'Réessayer maintenant')}</Button> : null}
    </div>
  );
}
