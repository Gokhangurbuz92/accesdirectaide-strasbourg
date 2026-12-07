import { BookOpenText } from 'lucide-react';
import { useFalc } from '@/contexts/FalcContext';
import { useLanguage, useT } from '@/i18n';
import { TONES } from '@/design/categoryTone';
import { ToneBar, ToneIcon } from '@/components/ui/Tone';
import FalcPageDraft from '@/components/FalcPageDraft';
import { buildFaqEasy } from '@/components/help/faqEasyContent';

const BLOCK_TONES = [TONES.blue, TONES.teal, TONES.amber, TONES.violet];

/**
 * R12.2 D4-§22-02 — « Questions fréquentes » in easy-to-read form. A switch on the page turns on the site-wide « Facile à lire » mode (FalcContext, the
 * same mode as the header's accessibility panel). In French the simplified draft `faq` is shown (FalcPageDraft: provisional label, French text); in the
 * other languages, its plain-language equivalent (src/components/help/faqEasyContent.js), said to be a plain-language version of the French text.
 * Same layout as the drafts: short blocks, one sentence per line, text aligned to the start.
 */
export default function FaqEasyRead() {
  const { t } = useT('help');
  const { isFalcEnabled, toggleFalc } = useFalc();
  const { code, dir } = useLanguage();
  const easy = buildFaqEasy(t);
  return (
    <div data-testid="faq-easy">
      <button type="button" aria-pressed={isFalcEnabled} onClick={toggleFalc} data-testid="faq-easy-toggle"
        className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-ada-line bg-ada-surface px-4 py-2 font-semibold text-ada-ink hover:bg-ada-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ada-action">
        <BookOpenText className="h-5 w-5" aria-hidden="true" />
        {isFalcEnabled ? t('help:faq.easy.toggle_off', 'Revenir à la version complète') : t('help:faq.easy.toggle_on', 'Lire la version facile à lire')}
      </button>
      {isFalcEnabled && code === 'fr' ? <FalcPageDraft id="faq" /> : null}
      {isFalcEnabled && code !== 'fr' ? (
        <section aria-labelledby="faq-easy-title" lang={code} dir={dir} className="my-6 overflow-hidden rounded-2xl border border-ada-line bg-ada-surface text-start text-lg leading-relaxed text-ada-ink shadow-sm" data-testid="faq-easy-plain">
          <div className="flex items-center gap-3 border-b border-ada-line bg-ada-sunken p-5">
            <ToneIcon tone={TONES.blue} icon={BookOpenText} />
            <div>
              <h2 id="faq-easy-title" className="text-xl font-bold">{easy.title}</h2>
              <p className="mt-1 text-sm text-ada-ink-2" data-testid="faq-easy-plain-label">{t('help:faq.easy.plain_label', 'Version en langage simple du texte français. Elle explique comment le site fonctionne. Elle ne dit rien sur vos droits.')}</p>
            </div>
          </div>
          <div className="grid gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
            {easy.blocks.map((b, i) => (
              <div key={b.heading} className="relative overflow-hidden rounded-xl border border-ada-line bg-ada-surface p-4 ps-5">
                <ToneBar tone={BLOCK_TONES[i % BLOCK_TONES.length]} side="start" />
                <h3 className="mb-2 text-lg font-semibold">{b.heading}</h3>
                {b.lines.map((line) => <p key={line} className="mb-1">{line}</p>)}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
