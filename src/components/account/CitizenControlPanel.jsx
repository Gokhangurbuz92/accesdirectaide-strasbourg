// @ts-nocheck
import { Link } from 'react-router-dom';
import { useT } from '@/i18n';
import { frontendEnv } from '@/config/env';
import { openLinks } from '@/lib/publicBeta';
import ComplaintRecourse from '@/components/support/ComplaintRecourse';

/**
 * R11-E (directive 03 §3.7; D3-§3.7-01; CC:OPP-17, M14) — « Mes choix et mes recours »: every control the person already has, in one place, each routed
 * to the EXISTING mechanism (no parallel workflow): report incorrect information (the « Signaler une erreur » button of each record, or the contact
 * form), correct my own data (profile, art. 16), ask for another professional and end an accompaniment (Mes accompagnements, M14), refuse a referral
 * (Mes orientations), withdraw a sharing (trusted persons, shared dossiers), contest a moderation decision, complain. A closed screen is not offered
 * (openLinks). Refusing or ending never removes anything else: the pages say so.
 * INTEGRATION POINT (support schema 0067, another workstream): a complaint goes through the contact form until the support tickets land; it reaches
 * AccesDirectAide's team — never the professional concerned — so a complaint about the person who accompanies you is a safe route.
 * R12 S2: a complaint about the operator himself — no independent person inside ADA (approved text p36_operator_v20) and the CNIL route (art. 77).
 */
export const CONTROL_ENTRIES = Object.freeze([
  { key: 'report', to: '/contact?sujet=signalement_erreur' },
  { key: 'correct', to: '/compte/profil' },
  { key: 'other_pro', to: '/compte/accompagnements' },
  { key: 'end', to: '/compte/accompagnements' },
  { key: 'refuse', to: '/compte/orientations' },
  { key: 'refuse_social', to: '/compte/orientations-sociales' },
  { key: 'withdraw_trust', to: '/compte/delegations' },
  { key: 'withdraw_share', to: '/compte/profil#mes-dossiers' },
  { key: 'moderation', to: '/compte/moderation' },
  { key: 'complaint', to: '/contact?sujet=autre' },
]);

export default function CitizenControlPanel() {
  const { t } = useT('journey');
  const labels = {
    report: t('journey:control.report', 'Signaler une information fausse ou dépassée (aussi : bouton « Signaler une erreur » sur chaque fiche)'),
    correct: t('journey:control.correct', 'Corriger mes informations personnelles'),
    other_pro: t('journey:control.other_pro', 'Demander un ou une autre professionnelle'),
    end: t('journey:control.end', 'Refuser ou arrêter un accompagnement'),
    refuse: t('journey:control.refuse', 'Refuser une orientation proposée'),
    refuse_social: t('journey:control.refuse_social', 'Refuser une orientation sociale proposée'),
    withdraw_trust: t('journey:control.withdraw_trust', 'Retirer l’accès d’une personne de confiance'),
    withdraw_share: t('journey:control.withdraw_share', 'Retirer le partage d’un dossier'),
    moderation: t('journey:control.moderation', 'Contester une décision de modération'),
    complaint: t('journey:control.complaint', 'Faire une réclamation à AccesDirectAide'),
  };
  const entries = openLinks([...CONTROL_ENTRIES], frontendEnv.flags.publicBeta, (e) => e.to.split(/[?#]/)[0]);
  return (
    <details className="rounded-xl border border-ada-line bg-ada-surface p-4" data-testid="citizen-control">
      <summary className="min-h-11 cursor-pointer text-lg font-semibold text-ada-ink">{t('journey:control.title', 'Mes choix et mes recours')}</summary>
      <p className="mt-2 text-sm text-ada-ink-2">{t('journey:control.intro', 'Refuser, arrêter ou se plaindre ne vous fait perdre aucun autre rendez-vous, droit ou démarche. Une réclamation est lue par l’équipe d’AccesDirectAide, pas par la personne concernée.')}</p>
      <ul className="mt-2 space-y-1">
        {entries.map((e) => <li key={e.key}><Link to={e.to} className="inline-flex min-h-11 items-center font-medium text-ada-link underline underline-offset-2" data-testid={`control-${e.key}`}>{labels[e.key]}</Link></li>)}
      </ul>
      <div className="mt-3"><ComplaintRecourse as="h3" testid="control-complaint-recourse" /></div>
    </details>
  );
}
