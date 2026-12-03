// @ts-nocheck
import { useT } from '@/i18n';

const CNIL_URL = 'https://www.cnil.fr';

/**
 * R12 S2 — a complaint, including one about the operator himself (support AIPD risk S2). ADA has no independent person inside: the approved text says so
 * (src/config/legal-drafts.js LEGAL_DRAFTS_V20_P36_OPERATOR, reused word for word — tests/unit/r12-s2-continuity-ui.test.jsx), with the CNIL route
 * (GDPR art. 77) and, for accessibility, the Défenseur des droits route of the accessibility statement (its own approved wording and keys).
 * @param {{ accessibility?: boolean, as?: 'h2' | 'h3', testid?: string }} props
 */
export default function ComplaintRecourse({ accessibility = false, as: H = 'h2', testid = 'complaint-recourse' }) {
  const { t } = useT('contact');
  const titleId = `${testid}-title`;
  return (
    <section aria-labelledby={titleId} data-testid={testid} className="space-y-2 rounded-lg border border-ada-line bg-ada-surface p-3 text-sm text-ada-ink">
      <H id={titleId} className="text-base font-semibold">{t('contact:complaint.title', 'Réclamation, y compris contre l’exploitant')}</H>
      <p data-testid={`${testid}-operator`}>{t('contact:complaint.operator', "Le service est exploité par une seule personne : les demandes sont traitées dans l'ordre et selon leur urgence, sans délai garanti, à l'exception des délais prévus par la loi pour l'exercice de vos droits. Si votre réclamation vise l'exploitant lui-même, aucune personne indépendante n'est disponible pour l'examiner : elle est enregistrée, sa réception vous est confirmée et vous pouvez à tout moment saisir la CNIL.")}</p>
      <p>{t('contact:complaint.cnil', 'Pour vos données personnelles, la réclamation auprès de la CNIL est possible à tout moment (RGPD, article 77) :')}{' '}
        <a href={CNIL_URL} className="font-medium text-ada-link underline underline-offset-2" dir="ltr">{new URL(CNIL_URL).host}</a></p>
      {accessibility ? (
        <p data-testid={`${testid}-ddd`}>{t('accessibility:recourse.text', 'Si vous constatez un défaut d’accessibilité qui vous empêche d’accéder à un contenu ou à une fonctionnalité, que vous nous le signalez et que vous n’obtenez pas de réponse satisfaisante, vous pouvez saisir le Défenseur des droits.')}{' '}
          <a href="https://formulaire.defenseurdesdroits.fr/" className="font-medium text-ada-link underline underline-offset-2">{t('accessibility:recourse.link', 'Saisir le Défenseur des droits')}</a></p>
      ) : null}
    </section>
  );
}
