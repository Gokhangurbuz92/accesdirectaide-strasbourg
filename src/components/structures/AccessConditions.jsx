// @ts-nocheck
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent } from '@/components/ui/card';
import { client } from '@/api/client';
import { formatDate, useT } from '@/i18n';
import { accessConditions } from '@/lib/accessConditions';
import { useJourneyLabels } from '@/lib/journeyLabels';

const FR = { lang: 'fr', dir: 'ltr' };
/** the badge of a row's state: tokens only (Blueprint Trust), the words carry the meaning (never colour alone) */
const BADGE = { confirmed: 'border-ada-action text-ada-ink', outdated: 'border-ada-accent text-ada-ink', declared: 'border-ada-line-strong text-ada-ink-2', estimated: 'border-ada-line-strong text-ada-ink-2', unknown: 'border-ada-line text-ada-ink-3' };

/** the shown value(s) of a row: codes translated, published words kept in French @param {{ row: any, L: any }} props */
function RowValue({ row, L }) {
  const { t } = useT('journey');
  if (row.state === 'unknown') {
    if (row.key === 'waiting') return <span>{t('journey:access.waiting_unknown', 'Non connu : AccesDirectAide n’affiche un délai ou une place libre que s’il est connu de façon fiable. Demandez au lieu.')}</span>;
    if (row.key === 'documents') return <span>{t('journey:access.documents_unknown', 'Non publié : demandez la liste au lieu avant de vous déplacer.')}</span>;
    if (row.key === 'languages') return <span>{t('journey:access.languages_unknown', 'Non publié : demandez au lieu si un interprète ou une autre langue est possible.')}</span>;
    return <span>{t('journey:access.unknown_value', 'Non renseigné par la source : demandez au lieu.')}</span>;
  }
  if (row.key === 'booking') return <span>{row.values.map((v) => L.access.booking[v] || v).join(' · ')}</span>;
  if (row.key === 'accessibility') return <span>{L.access.stepFree}</span>;
  return <span {...FR} className="whitespace-pre-line">{row.values.slice(0, 6).join(' · ')}{row.values.length > 6 ? ' …' : ''}</span>;
}

/**
 * R11-E (directive 03 §3.3, M15; D3-§3.3-01) — « Conditions d'accès : ce qui est connu » of a place: each row with how far it can be trusted (vérifié ·
 * à revérifier · déclaré · estimation · non connu) and the date of the last verification. Nothing is filled in: an unknown cost, language, waiting time
 * or document list stays « Non connu » with what to do. A place's listing is not a guarantee of a place, an appointment or a partnership.
 * @param {{ structure: any, onlineBooking?: boolean, compact?: boolean, headingLevel?: 2 | 3 }} props
 */
export default function AccessConditions({ structure, onlineBooking = false, compact = false, headingLevel = 2 }) {
  const { t } = useT('journey');
  const L = useJourneyLabels();
  const c = accessConditions(structure, { onlineBooking });
  const H = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <Card data-testid="access-conditions">
      <CardContent className={compact ? 'p-4' : 'p-6'}>
        <H className="text-lg font-bold text-ada-ink">{t('journey:access.title', 'Conditions d’accès : ce qui est connu')}</H>
        <p className="mt-1 text-sm text-ada-ink-2" data-testid="access-verified">
          {c.verifiedAt ? t('journey:access.verified_on', 'Dernière vérification par AccesDirectAide : {{date}}.', { date: formatDate(c.verifiedAt, { day: '2-digit', month: '2-digit', year: 'numeric' }) })
            : t('journey:access.not_verified', 'Cette fiche n’a pas encore été vérifiée par AccesDirectAide.')}
          {' '}{t('journey:access.no_guarantee', 'Être dans l’annuaire ne garantit ni une place, ni un rendez-vous : contactez le lieu.')}
        </p>
        <dl className="mt-3 divide-y divide-ada-line text-sm">
          {c.rows.map((row) => (
            <div key={row.key} className="grid gap-1 py-2 sm:grid-cols-[12rem_1fr]" data-testid={`access-row-${row.key}`} data-state={row.state}>
              <dt className="font-medium text-ada-ink">{L.access.rows[row.key]}</dt>
              <dd className="text-ada-ink-2">
                <span className={`me-2 inline-block rounded-full border px-2 text-xs font-semibold ${BADGE[row.state]}`} data-testid="access-badge">{L.access.states[row.state]}</span>
                <RowValue row={row} L={L} />
                {row.producers && row.producers.length ? <span className="block text-xs">{t('journey:access.by', 'Selon : {{who}}', { who: row.producers.join(', ') })}</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

/**
 * R11-E (directive 03 §3.3) — other places of the same type in the same town (the public directory, published records only), with a link to compare their
 * known access conditions side by side. Nothing is ranked by availability (none is known). @param {{ structure: any }} props
 */
export function StructureAlternatives({ structure }) {
  const { t } = useT('journey');
  const enabled = Boolean(structure?.type_structure && structure?.ville);
  const { data } = useQuery({
    queryKey: ['structure-alternatives', structure?.id],
    queryFn: () => client.entities.Structure.filter({ type: structure.type_structure, city: structure.ville }, undefined, 5),
    enabled, retry: false, staleTime: 300_000,
  });
  const list = (Array.isArray(data) ? data : data?.items || data?.data || []).filter((s) => s && s.id !== structure.id && s.slug).slice(0, 3);
  if (!enabled || !list.length) return null;
  const ids = [structure.id, ...list.map((s) => s.id)].join(',');
  return (
    <Card data-testid="structure-alternatives">
      <CardContent className="p-6">
        <h2 className="text-lg font-bold text-ada-ink">{t('journey:alt.title', 'Autres lieux du même type à proximité')}</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {list.map((s) => <li key={s.id}><Link to={`/structures/${s.slug}`} className="font-medium text-ada-link underline" {...FR}>{s.nom}</Link>{s.ville ? <span className="text-ada-ink-2" {...FR}> — {s.ville}</span> : null}</li>)}
        </ul>
        <Link to={`/structures/comparer?ids=${encodeURIComponent(ids)}`} className="mt-3 inline-flex min-h-11 items-center font-semibold text-ada-link underline" data-testid="structure-compare-link">{t('journey:alt.compare', 'Comparer ce qui est connu de ces lieux')}</Link>
      </CardContent>
    </Card>
  );
}
