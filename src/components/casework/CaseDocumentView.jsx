// @ts-nocheck
import { documentModel, wordsOf } from '@/lib/caseDocumentRender';

/**
 * R11 phase C — an accessible reading of a case document (the same model as the printed / downloaded file, src/lib/caseDocumentRender.js): the document's
 * own language and direction, one heading per section, a definition list per field, the « sans objet / inconnu / non renseigné » states written out,
 * manual overrides and reviewed AI wording labelled. React escapes every text: nothing of the body is ever injected as markup.
 */
export default function CaseDocumentView({ body, sha256 = null, draft = false, headingLevel = 2, testid = 'case-document-view' }) {
  if (!body) return null;
  const m = documentModel(body);
  const w = wordsOf(m.lang);   // the document's own language, not the interface's
  const H = `h${headingLevel}`; const H2 = `h${Math.min(6, headingLevel + 1)}`;
  return (
    <article lang={m.lang} dir={m.dir} className="space-y-4 rounded-md border border-ada-line bg-ada-surface p-4 text-ada-ink print:border-0 print:p-0" data-testid={testid}>
      {draft ? <p className="rounded-md border-2 border-ada-ink p-2 font-semibold">{w.draft}</p> : null}
      <header className="space-y-1">
        <p className="text-sm text-ada-ink-2">{m.structureName}</p>
        <H className="text-xl font-bold">{m.title}</H>
        {m.version !== null ? <p className="text-sm text-ada-ink-2">v{m.version}</p> : null}
      </header>
      {m.sections.map((s) => (
        <section key={s.key} aria-labelledby={`doc-s-${s.key}`} className="space-y-2">
          <H2 id={`doc-s-${s.key}`} className="border-b border-ada-line pb-1 text-base font-semibold">{s.title}</H2>
          <dl className="space-y-2">
            {s.items.map((it) => (
              <div key={it.key}>
                <dt className="font-semibold">{it.label}</dt>
                <dd className="ms-0">
                  {it.lines.map((l, i) => <p key={i} className="whitespace-pre-wrap">{l}</p>)}
                  {it.note ? <p className="text-sm italic text-ada-ink-2">{it.note}</p> : null}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {m.computed.length ? (
        <section aria-labelledby="doc-s-computed" className="space-y-2">
          <H2 id="doc-s-computed" className="border-b border-ada-line pb-1 text-base font-semibold">{w.computed}</H2>
          <dl>{m.computed.map((c) => <div key={c.key}><dt className="font-semibold">{c.label}</dt><dd className="ms-0"><p>{c.value}</p>{c.note ? <p className="text-sm italic text-ada-ink-2">{c.note}</p> : null}</dd></div>)}</dl>
        </section>
      ) : null}
      {sha256 ? <p className="break-all text-xs text-ada-ink-2" dir="ltr">{w.hash.replace('{h}', sha256)}</p> : null}
    </article>
  );
}
