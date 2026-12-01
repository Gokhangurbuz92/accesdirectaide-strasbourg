// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { proRdvRequest } from '@/api/pro-rdv-client';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure } from '@/lib/degradedState';
import { formatDate, useT } from '@/i18n';
import { useLegalProtectionLabels } from '@/lib/legalProtectionLabels';

/**
 * R11-X M01 (professional side) — on the case summary: the person's protected-communications choice and the VERIFIED representations she chose to make
 * known to this structure (GET /api/pro/relations). Never a household member, guardian or trusted person. Closed capability = nothing shown.
 * Also the entry « Préparer une réunion de synthèse » (§7.5) for this case.
 */
export default function CaseRelationsPanel({ caseId }) {
  const { t } = useT('relations');
  const L = useLegalProtectionLabels();
  const [d, setD] = useState(null);
  const [failure, setFailure] = useState(null);
  const load = useCallback(async () => {
    setFailure(null);
    try { setD(await proRdvRequest('/api/pro/relations', { query: { caseId } })); } catch (e) { const f = classifyFailure(e); setFailure(f.kind === 'NOT_OPEN' || f.kind === 'NOT_FOUND' ? null : f); setD(null); }
  }, [caseId]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-2 border-t border-ada-line pt-3" data-testid="case-relations">
      <p><Link className="inline-flex min-h-11 items-center text-ada-link underline" to={`/pro/reunions?caseId=${encodeURIComponent(caseId)}`}>{t('relations:pro.meeting', 'Préparer une réunion de synthèse ou demander une supervision')}</Link></p>
      {failure && <DegradedNotice failure={failure} onRetry={load} what={t('relations:pro.what', 'les représentants')} />}
      {d && (<>
        <h3 className="font-semibold text-ada-ink">{t('relations:pro.title', 'Représentation et communication')}</h3>
        {d.protectedComms && <p className="rounded-md border border-ada-line-strong bg-ada-sunken p-2 text-sm" data-testid="case-relations-protected">{t('relations:pro.protected', 'Communications protégées : contactez la personne uniquement par son propre compte, jamais par ses proches.')}</p>}
        {d.hold && <p className="text-sm" data-testid="case-relations-hold">{t('relations:pro.hold', 'Une représentation est en cours de vérification : n’agissez qu’avec la personne elle-même.')}</p>}
        {d.representations.length === 0 ? <p className="text-sm text-ada-ink-2">{t('relations:pro.none', 'Aucune représentation communiquée par la personne. Un lien familial n’est pas une représentation légale.')}</p> : (
          <ul className="space-y-1 text-sm">
            {d.representations.map((r) => (
              <li key={r.id}>{L.measure[r.measure] || r.measure} — {L.kind[r.representativeKind] || r.representativeKind}{r.mjpmService ? ` (${r.mjpmService})` : ''}
                {r.validUntil ? ` · ${t('relations:pro.until', 'jusqu’au {{date}}', { date: formatDate(r.validUntil, { dateStyle: 'medium' }) })}` : ''}</li>
            ))}
          </ul>
        )}
      </>)}
    </div>
  );
}
