// @ts-nocheck
import { useCallback, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import DegradedNotice from '@/components/DegradedNotice';
import { NotYetOpenNotice } from '@/components/pro/NotYetOpen';
import { proRdvRequest } from '@/api/pro-rdv-client';
import { classifyFailure, retryRead } from '@/lib/degradedState';
import { useT } from '@/i18n';

/**
 * R11-X M02 — « Accueil et permanences » (/pro/accueil; api/_handlers/pro/reception.js). Count walk-in visits WITHOUT any identity (default), correct a
 * mistake, or — only when the person has an account and shows the code she issued herself — record the visit in her follow-up. No name is ever typed
 * here and no account is ever created for her. Online booking is untouched.
 */
export default function Reception() {
  const { t } = useT('reception');
  const uid = useId();
  const [ov, setOv] = useState(null);
  const [failure, setFailure] = useState(null);
  const [writeFailure, setWriteFailure] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ channel: 'RECEPTION_DESK', purpose: '', unitId: '', count: 1 });
  const [code, setCode] = useState('');
  const [correct, setCorrect] = useState({ reason: '', count: 1 });

  const CHANNEL = { RECEPTION_DESK: t('reception:channel.desk', 'Accueil physique'), PERMANENCE: t('reception:channel.permanence', 'Permanence'), OUTREACH: t('reception:channel.outreach', 'Hors les murs') };
  const PURPOSE = {
    INFORMATION: t('reception:purpose.information', 'Information'), ORIENTATION: t('reception:purpose.orientation', 'Orientation'), ADMIN_HELP: t('reception:purpose.admin_help', 'Aide administrative'),
    DIGITAL_HELP: t('reception:purpose.digital_help', 'Aide numérique'), RIGHTS_ACCESS: t('reception:purpose.rights_access', 'Accès aux droits'), DOCUMENT_HELP: t('reception:purpose.document_help', 'Aide aux documents'),
    LISTENING: t('reception:purpose.listening', 'Écoute'), OTHER: t('reception:purpose.other', 'Autre'),
  };
  const REASON = { ENTERED_TWICE: t('reception:reason.twice', 'Saisi deux fois'), WRONG_PURPOSE: t('reception:reason.purpose', 'Mauvais objet'), WRONG_DAY: t('reception:reason.day', 'Mauvais jour'), OTHER: t('reception:reason.other', 'Autre') };

  const load = useCallback(async () => {
    setFailure(null);
    try { setOv(await retryRead(() => proRdvRequest('/api/pro/reception', { query: { days: 30 } }))); } catch (e) { setFailure(classifyFailure(e)); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const post = async (body, done) => {
    setBusy(true); setWriteFailure(null); setStatus('');
    try { await proRdvRequest('/api/pro/reception', { method: 'POST', body }); setStatus(done); await load(); return true; } catch (e) { setWriteFailure(classifyFailure(e, { write: true })); return false; } finally { setBusy(false); }
  };
  const base = () => ({ channel: form.channel, purpose: form.purpose, unitId: form.unitId || undefined });

  if (failure?.kind === 'NOT_OPEN') return <NotYetOpenNotice />;
  if (!ov && !failure) return <p role="status">{t('reception:loading', 'Chargement…')}</p>;
  const sel = 'min-h-11 w-full rounded-md border border-ada-line bg-ada-surface px-3';
  return (
    <div className="space-y-6" data-testid="pro-reception">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-ada-ink">{t('reception:title', 'Accueil et permanences')}</h1>
        <p className="max-w-3xl text-ada-ink-2">{t('reception:intro', 'Comptez les passages sans aucune identité. Une visite n’est rattachée au suivi d’une personne que si elle a un compte et vous montre le code qu’elle a demandé elle-même. Aucun compte n’est créé pour elle.')}</p>
      </header>
      {failure && <DegradedNotice failure={failure} onRetry={load} what={t('reception:what', 'les compteurs')} />}
      {writeFailure && <DegradedNotice failure={writeFailure} what={t('reception:what_visit', 'le passage')} testId="reception-write-failure" />}
      <div role="status" aria-live="polite">{status ? <p className="rounded-md border border-ada-line bg-ada-sunken p-3">{status}</p> : null}</div>

      {ov && (<>
        <section aria-labelledby={`${uid}-counts`} className="rounded-xl border border-ada-line bg-ada-surface p-4">
          <h2 id={`${uid}-counts`} className="text-lg font-semibold">{t('reception:counts.title', 'Passages')}</h2>
          <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div><dt className="text-sm text-ada-ink-2">{t('reception:counts.today', 'Aujourd’hui')}</dt><dd className="text-2xl font-bold" data-testid="reception-today">{ov.todayCounts.total}</dd></div>
            <div><dt className="text-sm text-ada-ink-2">{t('reception:counts.period', '30 derniers jours')}</dt><dd className="text-2xl font-bold">{ov.periodCounts.total}</dd></div>
            <div><dt className="text-sm text-ada-ink-2">{t('reception:counts.anonymous', 'dont anonymes')}</dt><dd className="text-2xl font-bold">{ov.periodCounts.anonymous}</dd></div>
            <div><dt className="text-sm text-ada-ink-2">{t('reception:counts.identified', 'dont notés dans un suivi')}</dt><dd className="text-2xl font-bold">{ov.periodCounts.identified}</dd></div>
          </dl>
        </section>

        <form className="space-y-4 rounded-xl border border-ada-line bg-ada-surface p-4" onSubmit={async (e) => { e.preventDefault(); const ok = await post({ action: 'count', ...base(), count: Number(form.count) }, t('reception:counted', 'Passage compté (sans identité).')); if (ok) setForm({ ...form, count: 1 }); }}>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 text-lg font-semibold">{t('reception:form.title', 'Compter un passage anonyme')}</legend>
            <label className="space-y-1"><span className="block text-sm font-medium">{t('reception:form.channel', 'Lieu d’accueil')}</span>
              <select className={sel} value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })}>{ov.channels.map((c) => <option key={c} value={c}>{CHANNEL[c] || c}</option>)}</select></label>
            <label className="space-y-1"><span className="block text-sm font-medium">{t('reception:form.purpose', 'Objet du passage')}</span>
              <select className={sel} required value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })}>
                <option value="">{t('reception:form.choose', 'Choisir…')}</option>{ov.purposes.map((p) => <option key={p} value={p}>{PURPOSE[p] || p}</option>)}</select></label>
            {ov.units.length > 0 && <label className="space-y-1"><span className="block text-sm font-medium">{t('reception:form.unit', 'Site ou équipe (facultatif)')}</span>
              <select className={sel} value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })}><option value="">{t('reception:form.no_unit', 'Toute la structure')}</option>{ov.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
            <label className="space-y-1"><span className="block text-sm font-medium">{t('reception:form.count', 'Nombre de passages')}</span>
              <input type="number" min={1} max={50} className={sel} value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} /></label>
          </fieldset>
          <Button type="submit" className="min-h-11" disabled={busy || !form.purpose}>{t('reception:form.submit', 'Compter')}</Button>
        </form>

        <form className="space-y-3 rounded-xl border border-ada-line bg-ada-surface p-4" onSubmit={async (e) => { e.preventDefault(); const ok = await post({ action: 'link', ...base(), code }, t('reception:linked', 'Visite notée dans le suivi de la personne.')); if (ok) setCode(''); }}>
          <h2 className="text-lg font-semibold">{t('reception:link.title', 'La personne veut que la visite soit notée dans son suivi')}</h2>
          {ov.identified.available ? (<>
            <p className="text-ada-ink-2">{t('reception:link.text', 'Elle ouvre « Code de passage » dans son compte ADA et vous montre le code. Choisissez d’abord l’objet ci-dessus. Sans code, comptez le passage de façon anonyme.')}</p>
            <label className="block max-w-xs space-y-1"><span className="block text-sm font-medium">{t('reception:link.code', 'Code de la personne (8 caractères)')}</span>
              <input className={sel} autoComplete="off" inputMode="text" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} maxLength={12} /></label>
            <Button type="submit" className="min-h-11" disabled={busy || !form.purpose || code.replace(/[\s-]/g, '').length !== 8}>{t('reception:link.submit', 'Noter la visite')}</Button>
          </>) : <p className="text-ada-ink-2">{t('reception:link.closed', 'Le suivi des dossiers n’est pas ouvert sur ce service : comptez le passage de façon anonyme.')}</p>}
        </form>

        <form className="space-y-3 rounded-xl border border-ada-line bg-ada-surface p-4" onSubmit={(e) => { e.preventDefault(); post({ action: 'correct', ...base(), count: Number(correct.count), reason: correct.reason }, t('reception:corrected', 'Compteur corrigé.')); }}>
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 text-lg font-semibold">{t('reception:correct.title', 'Corriger une erreur de comptage (lieu et objet choisis ci-dessus)')}</legend>
            <label className="space-y-1"><span className="block text-sm font-medium">{t('reception:correct.reason', 'Raison')}</span>
              <select className={sel} required value={correct.reason} onChange={(e) => setCorrect({ ...correct, reason: e.target.value })}><option value="">{t('reception:form.choose', 'Choisir…')}</option>{ov.corrections.map((r) => <option key={r} value={r}>{REASON[r] || r}</option>)}</select></label>
            <label className="space-y-1"><span className="block text-sm font-medium">{t('reception:form.count', 'Nombre de passages')}</span>
              <input type="number" min={1} max={50} className={sel} value={correct.count} onChange={(e) => setCorrect({ ...correct, count: e.target.value })} /></label>
          </fieldset>
          <Button type="submit" variant="outline" className="min-h-11" disabled={busy || !form.purpose || !correct.reason}>{t('reception:correct.submit', 'Retirer du compteur')}</Button>
        </form>
      </>)}
    </div>
  );
}
