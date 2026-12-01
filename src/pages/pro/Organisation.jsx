// @ts-nocheck
/**
 * R11-P (addendum 02 §1 and §5, directive 03 §9–11 and §14) — « Organisation interne »: guided configuration from an organisation template, the unit
 * tree (établissements, sites, services, équipes) with memberships and their validity, members' functions and responsibilities (several per member,
 * confirmation required), absences and replacements, readiness checks. The server decides everything (api/_handlers/pro/org.js); this screen only
 * shows and asks. Administrator: read and write; unit manager: read only. Nothing here grants an access to a dossier.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { orgApi } from '@/components/pro/org/orgShared';
import { useT } from '@/i18n';
import { isNotOpenRefusal } from '@/lib/proModules';
import { NotYetOpenNotice } from '@/components/pro/NotYetOpen';
import DegradedNotice from '@/components/DegradedNotice';
import { classifyFailure, retryRead } from '@/lib/degradedState';
import { SkeletonList } from '@/components/ui/skeleton';
import TemplateWizard from '@/components/pro/org/TemplateWizard';
import UnitTree from '@/components/pro/org/UnitTree';
import MemberFunctions from '@/components/pro/org/MemberFunctions';
import AbsencesView from '@/components/pro/org/AbsencesView';
import ReadinessPanel from '@/components/pro/org/ReadinessPanel';

const ORG_TABS = ['setup', 'units', 'members', 'absences', 'readiness'];

export default function Organisation() {
  const { t } = useT('proworkspace');
  const [params, setParams] = useSearchParams();
  const tab = ORG_TABS.includes(params.get('tab')) ? params.get('tab') : 'setup';
  const [overview, setOverview] = useState(null);
  const [library, setLibrary] = useState(null);
  const [state, setState] = useState('loading');   // loading | ready | closed | forbidden | unavailable | error
  const tabRefs = useRef({});
  const [failure, setFailure] = useState(null);

  const load = useCallback(async () => {
    try {
      // R11-X M13: a read is retried once on an outage before the degraded state is shown
      const [o, l] = await retryRead(() => Promise.all([orgApi('GET', undefined, { view: 'overview' }), orgApi('GET', undefined, { view: 'library' })]));
      if (!o?.available) { setState('unavailable'); return; }
      setOverview(o); setLibrary(l); setState('ready');
    } catch (e) {
      if (isNotOpenRefusal(e)) setState('closed');
      else if (e?.status === 403) setState('forbidden');
      else { setFailure(classifyFailure(e)); setState('error'); }
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const labels = {
    setup: t('proworkspace:org.tab.setup', 'Configuration guidée'),
    units: t('proworkspace:org.tab.units', 'Structure interne'),
    members: t('proworkspace:org.tab.members', 'Membres et fonctions'),
    absences: t('proworkspace:org.tab.absences', 'Absences et remplacements'),
    readiness: t('proworkspace:org.tab.readiness', 'Vérifications'),
  };
  const select = (id) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', id); return n; }, { replace: true });
  // WAI-ARIA tabs: arrow keys move between tabs, Home / End go to the ends
  const onKey = (e) => {
    const i = ORG_TABS.indexOf(tab);
    let n = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const rtl = document.documentElement.dir === 'rtl';
      const step = (e.key === 'ArrowRight') !== rtl ? 1 : -1;
      n = (i + step + ORG_TABS.length) % ORG_TABS.length;
    } else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = ORG_TABS.length - 1;
    if (n === null) return;
    e.preventDefault();
    select(ORG_TABS[n]);
    tabRefs.current[ORG_TABS[n]]?.focus();
  };

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-ada-ink">{t('proworkspace:org.title', 'Organisation interne')}</h1>
        <p className="max-w-3xl text-ada-ink-2">{t('proworkspace:org.intro', 'Établissements, services et équipes, fonctions réellement exercées par chaque membre, absences et remplacements. Une fonction ou un modèle ne donne jamais accès à un dossier : les droits d’accès restent ceux du compte.')}</p>
      </header>
      {state === 'loading' && <SkeletonList count={3} variant="card" />}
      {state === 'closed' && <NotYetOpenNotice />}
      {state === 'forbidden' && <p role="alert" className="rounded-lg border border-ada-line bg-ada-surface p-4 text-ada-ink">{t('proworkspace:org.forbidden', 'Cet écran est réservé à l’administrateur de la structure et aux responsables d’unité.')}</p>}
      {state === 'unavailable' && <p role="status" className="rounded-lg border border-ada-line bg-ada-surface p-4 text-ada-ink">{t('proworkspace:org.unavailable', 'L’organisation interne n’est pas encore disponible sur ce serveur.')}</p>}
      {state === 'error' && (
        <DegradedNotice failure={failure} onRetry={() => { setState('loading'); load(); }} what={t('proworkspace:org.what', 'l’organisation')} />
      )}
      {state === 'ready' && (
        <>
          {!overview.canEdit && <p role="note" className="rounded-lg border border-ada-line bg-ada-sunken p-3 text-sm text-ada-ink-2">{t('proworkspace:org.read_only', 'Lecture seule : seul l’administrateur de la structure modifie l’organisation.')}</p>}
          <div role="tablist" aria-label={t('proworkspace:org.tabs', 'Sections de l’organisation')} className="flex flex-wrap gap-2 border-b border-ada-line pb-2">
            {ORG_TABS.map((id) => (
              <button key={id} type="button" role="tab" id={`org-tab-${id}`} aria-controls={`org-panel-${id}`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
                ref={(el) => { tabRefs.current[id] = el; }} onClick={() => select(id)} onKeyDown={onKey}
                className={`min-h-11 rounded-lg px-3 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ada-focus ${tab === id ? 'bg-ada-action text-white' : 'text-ada-ink-2 hover:bg-ada-sunken'}`}>
                {labels[id]}
              </button>
            ))}
          </div>
          <section role="tabpanel" id={`org-panel-${tab}`} aria-labelledby={`org-tab-${tab}`} tabIndex={0} className="focus:outline-none">
            {tab === 'setup' && <TemplateWizard overview={overview} library={library} onApplied={load} goTo={select} />}
            {tab === 'units' && <UnitTree overview={overview} onChanged={load} />}
            {tab === 'members' && <MemberFunctions overview={overview} library={library} onChanged={load} />}
            {tab === 'absences' && <AbsencesView overview={overview} onChanged={load} />}
            {tab === 'readiness' && <ReadinessPanel overview={overview} onChanged={load} />}
          </section>
        </>
      )}
    </div>
  );
}
