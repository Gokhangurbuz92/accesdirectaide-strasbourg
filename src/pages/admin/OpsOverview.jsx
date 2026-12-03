// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '@/api/client';
import { Button } from '@/components/ui/button';
import { explain } from './k5/helpers.js';
import { useT, formatDateTime } from '@/i18n';

/** state → badge colours (the six states of D4 § 8; UNKNOWN is grey, never green) */
const TONE = {
  HEALTHY: 'border-ada-success/40 bg-ada-success-soft text-ada-success',
  DEGRADED: 'border-ada-warning/40 bg-ada-warning-soft text-ada-warning',
  UNAVAILABLE: 'border-ada-danger/40 bg-ada-danger-soft text-ada-danger',
  UNKNOWN: 'border-ada-line-strong bg-ada-sunken text-ada-ink',
  DISABLED: 'border-ada-line bg-white text-ada-ink-2',
  AWAITING_CONFIGURATION: 'border-ada-info/40 bg-ada-info-soft text-ada-info',
};

/** @param {{ state?: string, labels: Record<string, string>, testId?: string }} p */
function Badge({ state, labels, testId }) {
  return <span data-testid={testId} data-state={state || 'UNKNOWN'} className={`inline-block rounded border px-2 py-0.5 text-xs font-semibold ${TONE[state] || TONE.UNKNOWN}`}>{labels[state] || labels.UNKNOWN}</span>;
}
/** @param {{ label: string, state?: string, labels: Record<string, string>, testId?: string, children?: any }} p */
function Row({ label, state, labels, children, testId }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b py-1 text-sm last:border-b-0">
      <span>{label}</span>
      <span className="flex flex-wrap items-center gap-2">{children}<Badge state={state} labels={labels} testId={testId} /></span>
    </div>
  );
}

/**
 * R11-F (D4 § 8, § 45) — « Vue d'ensemble des opérations » at the top of /admin/observabilite: GET /api/admin/ops-overview (MFA session), read-only.
 * Six states; « inconnu » when nothing recent was measured — never green by default. Each block names where the truth lives when the platform cannot see it.
 */
export default function OpsOverview() {
  const { t } = useT('admin');
  const STATE = {
    HEALTHY: t('admin:ops.state.healthy', 'En bon état'), DEGRADED: t('admin:ops.state.degraded', 'Dégradé'), UNAVAILABLE: t('admin:ops.state.unavailable', 'Indisponible'),
    UNKNOWN: t('admin:ops.state.unknown', 'Inconnu'), DISABLED: t('admin:ops.state.disabled', 'Désactivé'), AWAITING_CONFIGURATION: t('admin:ops.state.awaiting', 'En attente de configuration'),
  };
  const [s, setS] = useState({ loading: true, error: '', data: null });
  const load = useCallback(async () => {
    setS((x) => ({ ...x, loading: true, error: '' }));
    try { setS({ loading: false, error: '', data: await apiClient.admin.k5('ops-overview') }); }
    catch (e) { setS({ loading: false, error: explain(e), data: null }); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const o = s.data;

  return (
    <section className="space-y-3 rounded-xl border p-4" aria-labelledby="ops-overview-title" data-testid="ops-overview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ops-overview-title" className="text-xl font-bold">{t('admin:ops.title', 'Vue d’ensemble des opérations')}</h2>
        <Button size="sm" variant="outline" onClick={load} disabled={s.loading}>{t('admin:observability.refresh', 'Actualiser')}</Button>
      </div>
      <p className="text-sm">{t('admin:ops.intro', 'Lecture seule, à partir des signaux que la plateforme enregistre. « Inconnu » veut dire qu’aucune mesure récente n’existe : ce n’est jamais affiché comme « en bon état ».')}</p>
      {s.error ? <p role="alert" className="text-sm text-destructive" data-testid="ops-overview-error">{s.error}</p> : null}
      {s.loading && !o ? <p role="status" className="text-sm">{t('admin:k5.duplicates.loading', 'Chargement…')}</p> : null}
      {o ? (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <Row labels={STATE} label={t('admin:ops.overall', 'État d’ensemble')} state={o.overall} testId="ops-overall" />
              <Row labels={STATE} label={t('admin:observability.database', 'Base de données')} state={o.platform.database.state} testId="ops-db" />
              <Row labels={STATE} label={t('admin:observability.kv', 'Cache partagé (KV)')} state={o.platform.kv.state} testId="ops-kv" />
              <Row labels={STATE} label={t('admin:ops.heartbeat', 'Vérification de santé horaire')} state={o.heartbeat.state} testId="ops-heartbeat">
                <span className="text-xs">{o.heartbeat.lastRunAt ? t('admin:ops.last_measure', 'Dernière mesure : {{time}}', { time: formatDateTime(o.heartbeat.lastRunAt) }) : t('admin:ops.never_measured', 'Aucune mesure enregistrée')}</span>
              </Row>
              <Row labels={STATE} label={t('admin:ops.security', 'Signaux de sécurité')} state={o.security.state} testId="ops-security" />
              <Row labels={STATE} label={t('admin:ops.alerts', 'Alertes des dernières 24 h')} state={o.alerts.state} testId="ops-alerts">
                <span className="font-mono text-xs">{o.alerts.last24h ?? '—'}</span>
              </Row>
            </div>
            <div>
              <Row labels={STATE} label={t('admin:ops.backups', 'Sauvegardes')} state={o.backups.state} testId="ops-backups" />
              <p className="pb-1 text-xs">{t('admin:ops.backups_note', 'Les sauvegardes et le test de restauration mensuel tournent hors de la plateforme et sont surveillés par Healthchecks.io : la plateforme ne peut pas les voir. Vérifiez-les là-bas.')}</p>
              <Row labels={STATE} label={t('admin:ops.mail_quota', 'E-mails (forfait gratuit)')} state={o.quotas.mail.state} testId="ops-mail">
                {Number.isFinite(o.quotas.mail.today) ? <span className="font-mono text-xs">{t('admin:ops.mail_counts', 'aujourd’hui {{today}} / {{limit}} — ce mois {{month}} / {{monthly}}', { today: o.quotas.mail.today, limit: o.quotas.mail.dailyLimit, month: o.quotas.mail.month, monthly: o.quotas.mail.monthlyLimit })}</span> : null}
              </Row>
              <p className="pb-1 text-xs">{t('admin:ops.console_quotas', 'Autres quotas (base, cache, hébergement, erreurs, stockage des sauvegardes) : non visibles depuis la plateforme, à lire dans la console de chaque fournisseur.')}</p>
              <Row labels={STATE} label={t('admin:ops.support', 'Demandes d’aide ouvertes')} state={o.support.state} testId="ops-support">
                <span className="font-mono text-xs">{o.support.open ?? '—'}{Number.isFinite(o.support.oldestOpenHours) ? ` (${t('admin:ops.oldest', 'la plus ancienne : {{h}} h', { h: o.support.oldestOpenHours })})` : ''}</span>
              </Row>
              {o.deadlines ? (
                <Row labels={STATE} label={t('admin:ops.deadlines', 'Délais des demandes (RGPD art. 12)')} state={o.deadlines.state} testId="ops-deadlines">
                  {o.deadlines.counts ? <span className="font-mono text-xs">{t('admin:ops.deadlines_counts', '{{soon}} à échéance proche — {{overdue}} en retard', { soon: o.deadlines.counts.dueSoon, overdue: o.deadlines.counts.overdue })}</span> : null}
                  {o.deadlines.absence?.active ? <span className="text-xs" data-testid="ops-absence">{t('admin:ops.absence_active', 'Absence enregistrée jusqu’au {{date}}', { date: o.deadlines.absence.until })}</span> : null}
                </Row>
              ) : null}
              <Row labels={STATE} label={t('admin:ops.review_queue', 'File de revue prioritaire (P1)')} state={o.reviewQueue.state} testId="ops-review">
                <span className="font-mono text-xs">{o.reviewQueue.openP1 ?? '—'}</span>
              </Row>
              <Row labels={STATE} label={t('admin:ops.incidents', 'Incidents ouverts')} state={o.incidents.state} testId="ops-incidents" />
              <p className="pb-1 text-xs">{t('admin:ops.incidents_note', 'Le produit n’a pas de registre d’incidents : les incidents sont consignés selon la procédure d’exploitation.')}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm">
                <span>{t('admin:ops.release', 'Version déployée')}</span>
                <span className="font-mono text-xs" data-testid="ops-release">{o.release.sha || '—'}{o.release.environment ? ` (${o.release.environment})` : ''}</span>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="ops-jobs">
              <caption className="text-start font-semibold">{t('admin:ops.jobs_caption', 'Tâches planifiées : état, dernière exécution, durée')}</caption>
              <thead><tr className="border-b">
                <th scope="col" className="p-1 text-start">{t('admin:k5.alerts.col_job', 'Tâche')}</th>
                <th scope="col" className="p-1 text-start">{t('admin:k5.alerts.col_state', 'État')}</th>
                <th scope="col" className="p-1 text-start">{t('admin:k5.alerts.col_status', 'Statut')}</th>
                <th scope="col" className="p-1 text-start">{t('admin:k5.alerts.col_started', 'Début')}</th>
                <th scope="col" className="p-1 text-start">{t('admin:k5.alerts.col_duration', 'Durée')}</th>
              </tr></thead>
              <tbody>
                {o.jobs.map((j) => (
                  <tr key={j.job} className="border-b" data-testid="ops-job" data-state={j.state}>
                    <th scope="row" className="p-1 text-start font-normal">{j.job}</th>
                    <td className="p-1"><Badge state={j.state} labels={STATE} /></td>
                    <td className="p-1 font-mono text-xs">{j.lastStatus || '—'}</td>
                    <td className="p-1">{j.lastRunAt ? formatDateTime(j.lastRunAt) : '—'}</td>
                    <td className="p-1">{Number.isFinite(j.lastDurationMs) ? t('admin:k5.alerts.seconds', '{{s}} s', { s: Math.round(j.lastDurationMs / 100) / 10 }) : '—'}</td>
                  </tr>
                ))}
                {!o.jobs.length ? <tr><td colSpan={5} className="p-2">{o.jobsRead ? t('admin:k5.alerts.no_run', 'Aucune exécution enregistrée.') : t('admin:observability.not_read', 'Non lu')}</td></tr> : null}
              </tbody>
            </table>
          </div>

          <div>
            <h3 className="font-semibold">{t('admin:ops.next_actions', 'Prochaines actions')}</h3>
            <ul className="list-disc space-y-1 ps-5 text-sm" data-testid="ops-next-actions">
              {o.nextActions.map((a) => <li key={a.item}><span className="font-mono">{a.item}</span> — {STATE[a.state] || a.state} — <span className="font-mono text-xs">{a.runbook}</span></li>)}
            </ul>
          </div>
          <p className="text-xs text-ada-ink-2">{t('admin:ops.checked_at', 'Mesuré le {{time}}', { time: formatDateTime(o.checkedAt) })}</p>
        </>
      ) : null}
    </section>
  );
}
