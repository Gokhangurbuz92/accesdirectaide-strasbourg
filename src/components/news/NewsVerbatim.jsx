// @ts-nocheck
/**
 * B18 — the « verbatim » lane of the news (CNIL, Défenseur des droits): the publisher's excerpt exactly as published, labelled « Extrait », and the
 * attribution its terms require — the source line (« Source : CNIL – https://www.cnil.fr »), the licence with its link, the date the text was taken
 * from the feed and the link to the original article. The quoted words and the source line stay French (lang="fr") in every interface language; only
 * the labels around them are translated. No image, no summary, no simplified (FALC) text, no translation.
 */
import { formatDate, useT } from '@/i18n';

const LONG = { day: 'numeric', month: 'long', year: 'numeric' };
const safeHttps = (u) => (/^https:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : null);

/** the excerpt, unchanged, with its label @param {{ text: string, sourceUrl?: string | null, className?: string }} props */
export function VerbatimExcerpt({ text, sourceUrl = null, className = '' }) {
  const { t } = useT('news');
  if (!text) return null;
  return (
    <figure className={className} data-testid="news-verbatim-excerpt">
      <figcaption className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">{t('news:verbatim.excerpt', 'Extrait')}</figcaption>
      <blockquote lang="fr" dir="ltr" cite={safeHttps(sourceUrl) || undefined} className="whitespace-pre-line border-s-2 border-slate-300 ps-3 leading-relaxed text-slate-800">{text}</blockquote>
    </figure>
  );
}

/**
 * the attribution block @param {{ verbatim: { attribution: string, licence: string, licenceUrl: string, extractedAt?: string | null, sourceUrl?: string | null },
 *   detailed?: boolean }} props `detailed`: the article page (adds the « unchanged » note, the no-endorsement note and the link to the original)
 */
export function VerbatimAttribution({ verbatim, detailed = false }) {
  const { t } = useT('news');
  if (!verbatim?.attribution) return null;
  const licenceUrl = safeHttps(verbatim.licenceUrl);
  const sourceUrl = safeHttps(verbatim.sourceUrl);
  const extracted = verbatim.extractedAt ? formatDate(verbatim.extractedAt, LONG) : null;
  const link = 'relative z-20 underline underline-offset-2 hover:text-slate-900';
  return (
    <div className="text-xs text-slate-700" data-testid="news-verbatim-attribution">
      <p>
        <span lang="fr" dir="ltr" className="font-semibold">{verbatim.attribution}</span>
        {' · '}{t('news:verbatim.licence', 'Licence :')}{' '}
        {licenceUrl ? (
          <a className={link} href={licenceUrl} target="_blank" rel="noopener noreferrer" lang="fr">{verbatim.licence}<span className="sr-only">{t('news:verbatim.new_tab', ' (nouvel onglet)')}</span></a>
        ) : <span lang="fr">{verbatim.licence}</span>}
        {extracted && <>{' · '}{t('news:verbatim.extracted', 'Texte extrait le {{date}}', { date: extracted })}</>}
      </p>
      {detailed && (
        <>
          <p className="mt-1">{t('news:verbatim.unchanged', 'Titre et extrait repris mot pour mot, sans modification, sans résumé et sans traduction : ils restent en français, tels que l’éditeur les a publiés.')}</p>
          <p className="mt-1">{t('news:verbatim.no_endorsement', 'Cette reprise ne signifie pas que l’éditeur approuve AccesDirectAide.')}</p>
        </>
      )}
      {sourceUrl && (
        <p className="mt-1">
          <a className={link} href={sourceUrl} target="_blank" rel="noopener noreferrer" data-testid="news-verbatim-original">
            {t('news:verbatim.read_original', 'Lire l’article original sur le site de l’éditeur')}<span className="sr-only">{t('news:verbatim.new_tab', ' (nouvel onglet)')}</span>
          </a>
        </p>
      )}
    </div>
  );
}
