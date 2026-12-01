// @ts-nocheck
/**
 * R11-P — readiness checks (directive 03 §14): what is missing before the team receives appointments automatically — members without a confirmed
 * function, services nobody is eligible for (computed by the allocation engine's own eligibility), services without a function mapping, members with an
 * unconfirmed empty service list… — and the service pools derived from confirmed functions, applied only on the administrator's click.
 * An incomplete configuration is safe: nothing is booked on someone who is not configured.
 */
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { checkLabel } from '@/lib/proWorkspaceLabels';
import { memberName, orgApi, problemText } from './orgShared';

const SERVICE_CHECKS = ['SERVICE_DRAFTS_INACTIVE', 'SERVICES_WITHOUT_FUNCTION_MAPPING', 'SERVICES_WITHOUT_TAXONOMY', 'SERVICES_WITHOUT_ELIGIBLE_MEMBERS'];

export default function ReadinessPanel({ overview, onChanged }) {
  const { t } = useT('proworkspace');
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState('');
  const load = useCallback(async () => {
    try { setData(await orgApi('GET', undefined, { view: 'readiness' })); } catch (e) { setProblem(problemText(t, e)); }
  }, [t]);
  useEffect(() => { load(); }, [load]);
  const serviceName = (sid) => data?.services?.find((s) => s.id === sid)?.name || sid;
  const severity = (s) => (s === 'BLOCKING' ? t('proworkspace:readiness.blocking', 'À corriger') : s === 'WARNING' ? t('proworkspace:readiness.warning', 'À vérifier') : t('proworkspace:readiness.info', 'Information'));
  const pool = async (p) => {
    setProblem('');
    try { await orgApi('POST', { op: 'pool', serviceId: p.serviceId, proUserIds: p.memberIds }); await load(); onChanged?.(); } catch (e) { setProblem(problemText(t, e)); }
  };
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-ada-ink">{t('proworkspace:readiness.title', 'Vérifications de la configuration')}</h2>
      {problem && <p role="alert" className="rounded-lg border border-ada-danger bg-ada-danger-soft p-3 text-ada-ink">{problem}</p>}
      {!data ? <p role="status">{t('proworkspace:common.loading', 'Chargement…')}</p> : (
        <>
          <p role="status" className={`rounded-lg border p-3 ${data.ready ? 'border-ada-line bg-ada-sunken' : 'border-ada-danger bg-ada-danger-soft'}`}>
            {data.ready ? t('proworkspace:readiness.ready', 'Aucun point bloquant. Les points ci-dessous améliorent la configuration.') : t('proworkspace:readiness.not_ready', 'Des points bloquent l’attribution automatique de certains services.')}
          </p>
          {data.checks.length === 0 ? <p>{t('proworkspace:readiness.all_good', 'Tout est configuré.')}</p> : (
            <ul className="space-y-2">
              {data.checks.map((c) => (
                <li key={c.code} className="rounded-lg border border-ada-line bg-ada-surface p-3">
                  <p className="font-medium text-ada-ink"><span className="me-2 rounded-full border border-ada-line px-2 text-xs">{severity(c.severity)}</span>{checkLabel(t, c.code)}</p>
                  {c.items.length > 0 && (
                    <p className="mt-1 text-sm text-ada-ink-2">{c.items.slice(0, 20).map((x) => (SERVICE_CHECKS.includes(c.code) ? serviceName(x) : memberName(overview, x))).join(' · ')}{c.items.length > 20 ? ' …' : ''}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {data.poolSuggestions.length > 0 && (
            <section className="space-y-2">
              <h3 className="font-semibold text-ada-ink">{t('proworkspace:readiness.pools', 'Équipes proposées pour les services')}</h3>
              <p className="text-sm text-ada-ink-2">{t('proworkspace:readiness.pools_hint', 'Ces membres détiennent une fonction confirmée demandée par le service. Les ajouter les rend éligibles à ce service ; cela ne change ni leurs horaires ni leurs droits.')}</p>
              <ul className="space-y-2">
                {data.poolSuggestions.map((p) => (
                  <li key={p.serviceId} className="flex flex-wrap items-center gap-2 rounded-lg border border-ada-line p-3">
                    <span className="font-medium">{serviceName(p.serviceId)}</span>
                    <span className="text-sm">{p.memberIds.map((m) => memberName(overview, m)).join(', ')}</span>
                    {overview.canEdit && <Button className="ms-auto min-h-11" onClick={() => pool(p)}>{t('proworkspace:readiness.apply_pool', 'Ajouter au service')}</Button>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
