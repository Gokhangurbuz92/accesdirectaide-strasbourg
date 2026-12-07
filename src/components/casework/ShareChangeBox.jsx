// @ts-nocheck
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatDate, useT } from '@/i18n';
import { CHANGE_CODES, MAX_CHANGES } from '@/lib/changeSharing';

/**
 * R12.1 D1-§11B-13 — « Signaler un changement à cette structure » (LAB prototype, capability citizen.change_sharing). Optional, started only by the person,
 * for ONE organisation; closed codes, no text (she never has to tell her story again); the exact preview of what the organisation will see, an explicit
 * confirmation, and the withdrawal of a change the organisation has not handled yet.
 * @param {{ organization: string, caseId: string, shared: { id: string, code: string, status: string, at: string }[], busy: boolean,
 *   onSend: (body: object, ok: string) => void }} props
 */
export default function ShareChangeBox({ organization, caseId, shared, busy, onSend }) {
  const { t } = useT('casework');
  const uid = useId();
  const [picked, setPicked] = useState([]);
  const [confirm, setConfirm] = useState(false);
  const label = (c) => ({
    ADDRESS: t('casework:chg.ADDRESS', 'Mon adresse a changé'), CONTACT_DETAILS: t('casework:chg.CONTACT_DETAILS', 'Mes coordonnées ont changé'),
    HOUSEHOLD: t('casework:chg.HOUSEHOLD', 'Mon foyer a changé'), INCOME: t('casework:chg.INCOME', 'Mes ressources ont changé'),
    WORK_SITUATION: t('casework:chg.WORK_SITUATION', 'Ma situation professionnelle a changé'), HOUSING_SITUATION: t('casework:chg.HOUSING_SITUATION', 'Mon logement a changé'),
    AVAILABILITY: t('casework:chg.AVAILABILITY', 'Mes disponibilités ont changé'),
  }[c] || c);
  const toggle = (c, on) => { setConfirm(false); setPicked((p) => (on ? (p.length < MAX_CHANGES ? [...p, c] : p) : p.filter((x) => x !== c))); };
  const send = () => { onSend({ action: 'share_change', caseId, changes: picked, confirm: true }, t('casework:chg.sent', 'C’est transmis à {{org}}. Vous pouvez retirer un changement tant qu’il n’a pas été pris en compte.', { org: organization })); setPicked([]); setConfirm(false); };
  return (
    <section className="space-y-2 rounded-md border border-ada-line p-3" aria-labelledby={`${uid}-t`} data-testid="share-change">
      <h2 id={`${uid}-t`} className="font-semibold">{t('casework:chg.title', 'Signaler un changement à cette structure (facultatif)')}</h2>
      <p className="text-sm text-ada-ink-2">{t('casework:chg.intro', 'Vous n’avez rien à raconter ni à justifier : cochez seulement ce qui a changé. Seule cette structure le saura. Ne rien signaler n’a aucune conséquence.')}</p>
      <fieldset>
        <legend className="text-sm font-medium">{t('casework:chg.pick', 'Ce qui a changé (3 au plus)')}</legend>
        {CHANGE_CODES.map((c) => (
          <label key={c} className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={picked.includes(c)} disabled={!picked.includes(c) && picked.length >= MAX_CHANGES} onChange={(e) => toggle(c, e.target.checked)} data-testid={`share-change-${c}`} />{label(c)}
          </label>
        ))}
      </fieldset>
      {picked.length ? (
        <div className="rounded-md bg-ada-surface p-2 text-sm" data-testid="share-change-preview">
          <p className="font-medium">{t('casework:chg.preview', 'Ce que {{org}} verra, et rien d’autre :', { org: organization })}</p>
          <ul className="list-disc ps-5">{picked.map((c) => <li key={c}>{label(c)}</li>)}</ul>
          <label className="mt-1 flex min-h-11 items-start gap-2">
            <input type="checkbox" className="mt-1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid="share-change-confirm" />
            {t('casework:chg.confirm', 'J’ai relu : je veux transmettre seulement cela à cette structure.')}
          </label>
          <Button type="button" size="sm" disabled={busy || !confirm} onClick={send} data-testid="share-change-send">{t('casework:chg.send', 'Transmettre')}</Button>
        </div>
      ) : null}
      {shared?.length ? (
        <ul className="space-y-1 text-sm" data-testid="share-change-sent">
          {shared.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2">{label(x.code)} · {formatDate(x.at)}
              {x.status === 'OPEN' ? <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onSend({ action: 'withdraw_change', taskId: x.id }, t('casework:chg.withdrawn', 'Changement retiré.'))} data-testid={`share-change-withdraw-${x.id}`}>{t('casework:chg.withdraw', 'Retirer')}</Button>
                : <span className="text-ada-ink-2">{t('casework:chg.handled', 'pris en compte par la structure')}</span>}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
