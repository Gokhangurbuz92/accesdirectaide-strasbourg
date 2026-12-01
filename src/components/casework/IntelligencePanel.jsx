// @ts-nocheck
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { useT } from '@/i18n';

/**
 * R11-E2 (directive 03 §16) — ADA Intelligence in a case (LAB only; the server refuses it while ai.pro_intelligence is closed, i.e. always in Production).
 * Every result is a DRAFT the professional reviews: nothing is stored, sent, published or signed. Each sentence shows the case data it rests on; what the
 * data do not say is listed; the inconsistency check only lists points to verify. Translation and plain-language rewriting are drafts (« non validé FALC »).
 * The report editor's optional AI field stays the only drafting aid inside a document (Rapports & documents).
 */
const ctl = 'w-full rounded-md border border-ada-line bg-ada-surface px-2 py-1.5 text-sm text-ada-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ada-action';
const LANGS = ['en', 'tr', 'ar', 'de', 'uk'];

export default function IntelligencePanel({ caseId }) {
  const { t } = useT('intelligence');
  const [busy, setBusy] = useState(''); const [problem, setProblem] = useState(''); const [msg, setMsg] = useState('');
  const [draft, setDraft] = useState(null); const [checks, setChecks] = useState(null);
  const [question, setQuestion] = useState(''); const [answer, setAnswer] = useState(null);
  const [text, setText] = useState(''); const [lang, setLang] = useState('en'); const [tool, setTool] = useState(null);
  const call = async (name, body, done) => {
    setBusy(name); setProblem(''); setMsg('');
    try { done(await proRdvRequest('/api/pro/intelligence', { method: 'POST', body })); }
    catch (e) {
      const code = e?.payload?.error;
      setProblem(code === 'CAPABILITY_NOT_OPEN' ? t('intelligence:closed', 'ADA Intelligence n’est pas ouverte sur ce service (environnement de test uniquement).')
        : code === 'AI_LOCAL_UNAVAILABLE' ? t('intelligence:unavailable', 'Le modèle local n’a pas répondu : aucune proposition. Vous pouvez continuer sans IA.')
          : e?.payload?.message || t('intelligence:failed', 'La demande n’a pas abouti.'));
    } finally { setBusy(''); }
  };
  const review = (fn, decision, inputHash) => call(`review-${fn}`, { action: 'review', caseId, function: fn, decision, inputHash }, () => setMsg(decision === 'discarded' ? t('intelligence:review.discarded', 'Brouillon écarté.') : t('intelligence:review.used', 'Noté : brouillon utilisé après votre relecture.')));
  const MODE = { LOCAL_MODEL: t('intelligence:mode.local', 'Rédigé par le modèle local, à relire'), DETERMINISTIC: t('intelligence:mode.deterministic', 'Rédigé sans IA, à partir des données du dossier') };
  return (
    <div className="space-y-4" data-testid="intelligence-panel">
      <p className="text-sm text-ada-ink-2">{t('intelligence:intro', 'Aides à la préparation, toujours à relire : rien n’est enregistré, envoyé ni publié sans vous. Aucune décision sur un droit, aucune évaluation de risque.')}</p>
      <div aria-live="polite">{msg ? <p role="status" className="text-sm text-ada-ink">{msg}</p> : null}{problem ? <p role="alert" className="text-sm text-ada-danger">{problem}</p> : null}</div>

      <section aria-labelledby="intel-case" className="space-y-2">
        <h3 id="intel-case" className="font-semibold text-ada-ink">{t('intelligence:case.title', 'À partir des données du dossier')}</h3>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => call('prep', { action: 'interview_prep', caseId }, setDraft)} data-testid="intel-prep">{t('intelligence:case.prep', 'Préparer l’entretien')}</Button>
          <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => call('summary', { action: 'pathway_summary', caseId }, setDraft)} data-testid="intel-summary">{t('intelligence:case.summary', 'Synthèse du parcours')}</Button>
          <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => call('checks', { action: 'inconsistencies', caseId }, setChecks)} data-testid="intel-checks">{t('intelligence:case.checks', 'Vérifier les incohérences')}</Button>
        </div>
        {busy ? <p role="status" className="text-sm text-ada-ink-2">{t('intelligence:busy', 'Préparation en cours…')}</p> : null}
        {draft ? (
          <div className="space-y-2 rounded-md border border-ada-line p-3" data-testid="intel-draft">
            <p className="text-sm font-medium text-ada-ink">{MODE[draft.mode] || draft.mode} — {t('intelligence:draft_label', 'brouillon à relire')}</p>
            <ul className="space-y-2">{draft.sentences.map((x, i) => (
              <li key={i} className="text-sm text-ada-ink">
                <p>{x.text}</p>
                <details className="text-xs text-ada-ink-2"><summary>{t('intelligence:provenance', 'Données utilisées ({{n}})', { n: x.provenance.length })}</summary>
                  <ul className="ps-4">{x.provenance.map((p) => <li key={p.fact}><code>{p.fact}</code> = <span lang="fr">{String(p.value)}</span></li>)}</ul></details>
              </li>))}</ul>
            {draft.unknowns?.length ? <div><p className="text-sm font-medium text-ada-ink">{t('intelligence:unknowns', 'Ce que les données ne disent pas')}</p><ul className="list-disc ps-5 text-sm text-ada-ink-2">{draft.unknowns.map((u) => <li key={u} lang="fr">{u}</li>)}</ul></div> : null}
            {draft.dropped?.length ? <p className="text-xs text-ada-ink-2">{t('intelligence:dropped', '{{n}} phrase(s) proposée(s) par le modèle écartée(s) par les contrôles.', { n: draft.dropped.length })}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={Boolean(busy)} onClick={() => review(draft.function, 'used_after_review', draft.inputHash)}>{t('intelligence:review.use', 'J’ai relu, je m’en sers')}</Button>
              <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => { review(draft.function, 'discarded', draft.inputHash); setDraft(null); }}>{t('intelligence:review.discard', 'Écarter')}</Button>
            </div>
          </div>
        ) : null}
        {checks ? (
          <div className="rounded-md border border-ada-line p-3" data-testid="intel-checks-result">
            <p className="text-sm font-medium text-ada-ink">{t('intelligence:checks.title', 'Points à vérifier ({{n}}) — rien n’est corrigé automatiquement', { n: checks.items.length })}</p>
            {checks.items.length ? <ul className="list-disc ps-5 text-sm text-ada-ink">{checks.items.map((x, i) => <li key={`${x.code}-${i}`} lang="fr">{x.explanation}</li>)}</ul> : <p className="text-sm text-ada-ink-2">{t('intelligence:checks.none', 'Aucune incohérence détectée dans les données structurées.')}</p>}
          </div>
        ) : null}
      </section>

      <section aria-labelledby="intel-assistant" className="space-y-2">
        <h3 id="intel-assistant" className="font-semibold text-ada-ink">{t('intelligence:assistant.title', 'Assistant métier (fiches vérifiées)')}</h3>
        <label htmlFor="intel-question" className="block text-sm text-ada-ink">{t('intelligence:assistant.label', 'Votre question sur un droit ou une démarche (sans donnée sur une personne)')}</label>
        <textarea id="intel-question" className={ctl} rows={2} maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} />
        <Button type="button" size="sm" disabled={Boolean(busy) || question.trim().length < 5} onClick={() => call('assistant', { action: 'assistant', question }, setAnswer)} data-testid="intel-ask">{t('intelligence:assistant.ask', 'Chercher dans les fiches vérifiées')}</Button>
        {answer ? (
          <div className="rounded-md border border-ada-line p-3 text-sm" data-testid="intel-answer">
            <p lang="fr">{answer.answer}</p>
            {answer.citations?.length ? <ul className="mt-2 list-disc ps-5">{answer.citations.map((c) => <li key={c.sourceId}><a className="text-ada-action underline" href={c.sourceUrl} target="_blank" rel="noopener noreferrer" lang="fr">{c.title}</a></li>)}</ul> : null}
            <p className="mt-2 text-xs text-ada-ink-2">{t('intelligence:assistant.note', 'Réponse limitée aux fiches vérifiées ; l’organisme compétent décide. Vérifiez la source avant de conseiller.')}</p>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="intel-text" className="space-y-2">
        <h3 id="intel-text" className="font-semibold text-ada-ink">{t('intelligence:text.title', 'Traduire ou simplifier un texte (brouillon)')}</h3>
        <label htmlFor="intel-text-input" className="block text-sm text-ada-ink">{t('intelligence:text.label', 'Texte en français')}</label>
        <textarea id="intel-text-input" className={ctl} rows={3} maxLength={3000} value={text} onChange={(e) => setText(e.target.value)} lang="fr" />
        <div className="flex flex-wrap items-end gap-2">
          <div><label htmlFor="intel-lang" className="block text-xs text-ada-ink">{t('intelligence:text.lang', 'Langue')}</label>
            <select id="intel-lang" className={ctl} value={lang} onChange={(e) => setLang(e.target.value)}>{LANGS.map((l) => <option key={l} value={l}>{l}</option>)}</select></div>
          <Button type="button" size="sm" variant="outline" disabled={Boolean(busy) || text.trim().length < 2} onClick={() => call('translate', { action: 'translate', text, lang }, setTool)} data-testid="intel-translate">{t('intelligence:text.translate', 'Brouillon de traduction')}</Button>
          <Button type="button" size="sm" variant="outline" disabled={Boolean(busy) || text.trim().length < 2} onClick={() => call('falc', { action: 'falc', text }, setTool)} data-testid="intel-falc">{t('intelligence:text.falc', 'Brouillon en mots simples')}</Button>
        </div>
        {tool ? (
          <div className="rounded-md border border-ada-line p-3 text-sm" data-testid="intel-tool-result">
            {tool.text ? <p lang={tool.function === 'translate' ? tool.lang : 'fr'} dir={tool.dir || 'auto'} className="whitespace-pre-wrap">{tool.text}</p> : null}
            <p className="mt-2 text-xs text-ada-ink-2">{tool.function === 'translate'
              ? t('intelligence:text.translate_note', 'Brouillon de traduction automatique : le sens n’est pas garanti. Faites-le vérifier (relecture ou interprète) ; le texte français fait foi.')
              : t('intelligence:text.falc_note', 'Brouillon en mots simples, non validé FALC : seule une relecture par des personnes concernées permet ce label.')}</p>
            {tool.withheld ? <p role="alert" className="mt-1 text-xs text-ada-danger">{t('intelligence:text.withheld', 'Le brouillon n’a pas passé les contrôles (nombres, noms, liens ou sens) : il n’est pas proposé.')}</p> : null}
            {tool.warnings?.length && !tool.withheld ? <p className="mt-1 text-xs text-ada-ink-2">{t('intelligence:text.warnings', 'Points de vigilance : {{list}}', { list: tool.warnings.join(', ') })}</p> : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
