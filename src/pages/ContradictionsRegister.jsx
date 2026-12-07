// @ts-nocheck
import { useQuery } from '@tanstack/react-query';
import SEO from '@/components/SEO';
import { useT, formatDate } from '@/i18n';
import { READ } from '@/design/layout';
import { classifyFailure } from '@/lib/degradedState';

/**
 * R11-E2 (CC:OPP-24) — /registre-des-contradictions: official texts that disagree, as reviewed and published by a named administrator (neutral text,
 * official sources, status). Never a person, never the internal evidence; ADA does not settle a contradiction — the competent body decides.
 */
export default function ContradictionsRegister() {
  const { t } = useT('journey');
  // the register is closed unless the owner opens it (the API answers 404 then): say so, never « could not be loaded » (R11 UX review AUD-302).
  // R12.2 audit A-01: during the restricted beta the route is not on the allowlist, so Production answers 503 PUBLIC_BETA_RESTRICTED before the handler —
  // that refusal (or CAPABILITY_NOT_OPEN) is the same « not open yet » state (classifyFailure NOT_OPEN), not a failure to retry.
  const q = useQuery({ queryKey: ['public-contradictions'], queryFn: async () => {
    const r = await fetch('/api/public/contradictions');
    if (!r.ok) {
      const body = await r.json().catch(() => ({}));
      const kind = r.status === 404 ? 'NOT_OPEN' : classifyFailure({ status: r.status, payload: body }).kind;
      throw Object.assign(new Error(String(r.status)), { status: r.status, closed: kind === 'NOT_OPEN' });
    }
    return r.json(); },
    retry: (n, e) => !e?.closed && n < 2 });
  const closed = Boolean(q.error?.closed);
  const entries = q.data?.entries || [];
  const STATUS = { UNDER_REVIEW: t('journey:contradictions.under_review', 'En cours d’examen'), RESOLVED: t('journey:contradictions.resolved', 'Examiné') };
  return (
    <div className={`${READ} py-8`} data-testid="contradictions-register">
      <SEO title={t('journey:contradictions.title', 'Registre des contradictions entre informations officielles')} description={t('journey:contradictions.seo', 'Les informations officielles qui se contredisent, relevées et relues par AccesDirectAide, avec leurs sources.')} path="/registre-des-contradictions" />
      <h1 className="text-3xl font-bold tracking-tight text-ada-ink">{t('journey:contradictions.title', 'Registre des contradictions entre informations officielles')}</h1>
      <p className="mt-2 text-ada-ink-2">{t('journey:contradictions.intro', 'Quand deux textes officiels ne disent pas la même chose, nous le signalons ici après relecture par une personne. Nous ne tranchons pas : l’organisme compétent décide. En cas de doute, demandez-lui.')}</p>
      {q.isLoading ? <p role="status" className="mt-4">{t('journey:contradictions.loading', 'Chargement…')}</p> : null}
      {closed ? <p role="status" className="mt-4 text-ada-ink-2" data-testid="contradictions-closed">{t('journey:contradictions.closed', 'Ce registre n’est pas encore ouvert.')}</p> : null}
      {q.error && !closed ? <p role="alert" className="mt-4 text-ada-danger">{t('journey:contradictions.failed', 'Le registre n’a pas pu être chargé.')}</p> : null}
      {!q.isLoading && !q.error && !entries.length ? <p className="mt-4">{t('journey:contradictions.empty', 'Aucune contradiction publiée pour le moment.')}</p> : null}
      <ul className="mt-6 space-y-4">{entries.map((e) => (
        <li key={e.id} className="rounded-md border border-ada-line bg-ada-surface p-4">
          <h2 className="font-semibold text-ada-ink" lang="fr">{e.subject}</h2>
          <p className="text-sm text-ada-ink-2">{STATUS[e.status] || e.status}{e.publishedAt ? ` · ${t('journey:contradictions.published', 'publié le {{date}}', { date: formatDate(e.publishedAt) })}` : ''}</p>
          <p className="mt-2 whitespace-pre-wrap text-ada-ink" lang="fr">{e.text}</p>
          {e.resolution ? <p className="mt-2 text-sm text-ada-ink" lang="fr">{e.resolution}</p> : null}
          {e.officialSources?.length ? <ul className="mt-2 list-disc ps-5 text-sm">{e.officialSources.map((u) => <li key={u}><a href={u} className="text-ada-action underline" target="_blank" rel="noopener noreferrer">{u}</a></li>)}</ul> : null}
        </li>))}</ul>
    </div>
  );
}
