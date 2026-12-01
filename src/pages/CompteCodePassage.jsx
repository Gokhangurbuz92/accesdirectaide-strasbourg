// @ts-nocheck
import { useCallback, useEffect, useState } from 'react';
import SEO from '@/components/SEO';
import { Button } from '@/components/ui/button';
import DegradedNotice from '@/components/DegradedNotice';
import { citizenApi } from '@/lib/citizenApi';
import { classifyFailure, retryRead } from '@/lib/degradedState';
import { formatDate, useT } from '@/i18n';

/**
 * R11-X M02 — « Code de passage » (/compte/code-passage; api/_handlers/citizen/reception-code.js). OPTIONAL: only if the person wants a visit at a
 * structure's reception to be recorded in her follow-up there. She shows the code; nothing else is asked. Without it the visit is only counted,
 * anonymously. The code is shown once, lives 15 minutes, works once, and is never stored in the browser.
 */
export default function CompteCodePassage() {
  const { t } = useT('reception');
  const [data, setData] = useState(null);
  const [code, setCode] = useState(null);
  const [failure, setFailure] = useState(null);
  const [busy, setBusy] = useState(false);
  // R11-H (AUD-124): the code works only at the structure she chooses here
  const [place, setPlace] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const load = useCallback(async () => {
    setFailure(null);
    try { setData(await retryRead(() => citizenApi.receptionCode())); } catch (e) { setFailure(classifyFailure(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const run = async (action) => {
    setBusy(true); setFailure(null);
    try { const out = await citizenApi.receptionCodeAction(action, action === 'issue' ? place : undefined); setCode(action === 'issue' ? out : null); await load(); } catch (e) { setFailure(classifyFailure(e, { write: true })); } finally { setBusy(false); }
  };
  const search = async (ev) => {
    ev.preventDefault();
    if (q.trim().length < 2) return;
    try { setFound((await citizenApi.receptionPlaces(q.trim())).places || []); } catch (e) { setFailure(classifyFailure(e)); }
  };
  const choices = [...(data?.places || []), ...found.filter((f) => !(data?.places || []).some((p) => p.id === f.id))];
  return (
    <div className="container mx-auto max-w-2xl space-y-6 px-4 py-8" data-testid="compte-code-passage">
      <SEO title={t('reception:code.title', 'Code de passage')} noindex />
      <h1 className="text-2xl font-bold text-ada-ink">{t('reception:code.title', 'Code de passage')}</h1>
      <div className="space-y-2 rounded-md border border-ada-line bg-ada-surface p-4 text-base">
        <p>{t('reception:code.falc1', 'Vous êtes à l’accueil d’une structure.')}</p>
        <p>{t('reception:code.falc2', 'Si vous le voulez, cette visite peut être notée dans votre suivi avec cette structure.')}</p>
        <p>{t('reception:code.falc3', 'Pour cela, montrez ce code à la personne de l’accueil. Il marche une seule fois, pendant 15 minutes.')}</p>
        <p>{t('reception:code.falc4', 'Ce n’est pas obligatoire. Sans code, votre visite est seulement comptée, sans votre nom.')}</p>
      </div>
      {failure && <DegradedNotice failure={failure} onRetry={load} audience="citizen" what={t('reception:code.what', 'le code')} />}
      <div role="status" aria-live="polite">
        {code && (
          <p className="rounded-md border border-ada-line-strong bg-ada-sunken p-4 text-center" data-testid="reception-code-value">
            <span className="block text-sm text-ada-ink-2">{t('reception:code.show', 'Votre code (à montrer) :')}</span>
            <span className="block font-mono text-3xl tracking-widest" dir="ltr" lang="en">{code.code.slice(0, 4)} {code.code.slice(4)}</span>
            <span className="block text-sm">{t('reception:code.until', 'Valable jusqu’à {{time}}', { time: formatDate(code.expiresAt, { timeStyle: 'short' }) })}</span>
            {code.structure?.name ? <span className="block text-sm">{t('reception:code.for', 'Seulement pour : {{name}}', { name: code.structure.name })}</span> : null}
          </p>
        )}
      </div>
      <form onSubmit={search} className="space-y-2" role="search" aria-label={t('reception:code.search_label', 'Chercher la structure où vous êtes')}>
        <label htmlFor="rcp-q" className="block font-medium">{t('reception:code.search_label', 'Chercher la structure où vous êtes')}</label>
        <div className="flex flex-wrap gap-2">
          <input id="rcp-q" type="search" className="min-h-11 flex-1 rounded-md border border-ada-line-strong px-3" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
          <Button type="submit" variant="outline" className="min-h-11">{t('reception:code.search', 'Chercher')}</Button>
        </div>
      </form>
      <div className="space-y-1">
        <label htmlFor="rcp-place" className="block font-medium">{t('reception:code.place', 'Structure où vous êtes')}</label>
        <select id="rcp-place" className="min-h-11 w-full rounded-md border border-ada-line-strong px-3" value={place} onChange={(e) => setPlace(e.target.value)} data-testid="reception-code-place">
          <option value="">{t('reception:code.place_choose', 'Choisissez la structure')}</option>
          {choices.map((p) => <option key={p.id} value={p.id}>{p.town ? `${p.name} (${p.town})` : p.name}</option>)}
        </select>
        <p className="text-sm text-ada-ink-2">{t('reception:code.place_hint', 'Le code ne marchera que dans cette structure.')}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="button" className="min-h-11" disabled={busy || !place} onClick={() => run('issue')}>{t('reception:code.issue', 'Obtenir un code')}</Button>
        {(code || data?.liveCodeUntil) && <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => run('cancel')}>{t('reception:code.cancel', 'Annuler le code')}</Button>}
      </div>
      {data?.visits?.length > 0 && (
        <section aria-labelledby="rcp-visits">
          <h2 id="rcp-visits" className="text-lg font-semibold">{t('reception:code.visits', 'Visites notées dans mon suivi')}</h2>
          <ul className="list-disc ps-5">{data.visits.map((v, i) => <li key={`${v.at}-${i}`}>{formatDate(v.at, { dateStyle: 'medium' })} — {v.structureName || ''}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
