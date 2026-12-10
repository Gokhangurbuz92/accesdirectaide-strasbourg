// @ts-check
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import { useT } from '@/i18n';
import { citizenApi } from '@/lib/citizenApi';
import { readAssessment } from '@/lib/assessmentLabels';
import { useServerFeature } from '@/lib/serverFeatures';

/**
 * R13 A12 (C12, account-held part, programme A1): « Enregistrer ces pistes dans mon espace ». The aides of the result become the person's favourites
 * (POST /api/citizen/saved-results): only the aide references leave the page — never the answers, a state, an amount or a date. Offered only when the
 * server says it serves it (GET /api/status features.savedResults: citizen.saved_diagnostic AND citizen.favorites open — both closed by default).
 * @param {{ results: any, enabled: boolean }} props
 */
export default function SaveLeadsToAccount({ results, enabled }) {
  const { t } = useT('diagnostic');
  const on = useServerFeature('savedResults', enabled);
  const [state, setState] = useState(/** @type {{ busy: boolean, done: null | { saved: number, full: boolean }, error: null | 'login' | 'failed' }} */ ({ busy: false, done: null, error: null }));
  if (!on) return null;
  const codes = [...new Set(readAssessment(results).items.map((/** @type {any} */ i) => String(i.code || '')).filter(Boolean))].slice(0, 20);
  if (!codes.length) return null;
  const save = async () => {
    setState({ busy: true, done: null, error: null });
    try {
      const r = await citizenApi.saveResults(codes);
      setState({ busy: false, done: { saved: Number(r?.saved) || 0, full: r?.full === true }, error: null });
    } catch (err) {
      setState({ busy: false, done: null, error: /** @type {any} */ (err)?.status === 401 ? 'login' : 'failed' });
    }
  };
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4" data-testid="save-leads">
      <button type="button" onClick={save} disabled={state.busy} aria-describedby="save-leads-hint" data-testid="save-leads-button"
        className="flex min-h-11 items-center gap-3 rounded-2xl border-2 border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:opacity-60">
        <Bookmark className="h-5 w-5" aria-hidden="true" /> {t('diagnostic:save_leads.button', 'Enregistrer ces pistes dans mon espace')}
      </button>
      <p id="save-leads-hint" className="mt-2 text-xs leading-relaxed text-slate-700">
        {t('diagnostic:save_leads.hint', 'Les aides proposées sont ajoutées à vos favoris. Vos réponses ne sont pas enregistrées.')}
      </p>
      <p role="status" data-testid="save-leads-status" className="mt-2 text-sm text-slate-800">
        {state.done && (state.done.full
          ? t('diagnostic:save_leads.full', 'Vous avez déjà 200 favoris : retirez-en avant d’en ajouter d’autres.')
          : t('diagnostic:save_leads.done', 'C’est fait. Retrouvez ces aides dans vos favoris.'))}
        {state.done && <> <Link to="/compte/favoris" className="font-semibold underline">{t('diagnostic:save_leads.open', 'Voir mes favoris')}</Link></>}
        {state.error === 'login' && <>{t('diagnostic:save_leads.login', 'Connectez-vous pour enregistrer ces pistes.')} <Link to="/login" className="font-semibold underline">{t('diagnostic:save_leads.login_link', 'Me connecter')}</Link></>}
        {state.error === 'failed' && t('diagnostic:save_leads.error', 'L’enregistrement n’a pas pu être fait. Réessayez plus tard.')}
      </p>
    </div>
  );
}
