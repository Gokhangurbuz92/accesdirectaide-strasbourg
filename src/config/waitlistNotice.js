/**
 * The information shown with « M'inscrire » on an appointment service's waiting list (rdv.allocation_v2, art. 13 GDPR at the point of collection) and the
 * version id recorded with each sign-up (ServiceWaitlistEntry.noticeVersion, api/_services/rdv-waitlist.js). Every version id that can be stored maps to the
 * text the person saw (French = the reference; the translation key renders it in the other five languages). Never reuse an id for another text.
 *   r11-waitlist-2026-12-01  the R11 rule sentence (no art. 13 content: no data list, durations or rights) — the text of the sign-ups recorded until 03/12/2026
 *   v20-waitlist-2026-12-03  D-1 (CONTROL/…/R11_MODULES_OPENING_2026-12-03/PASSAGES_A_INTEGRER_FR.md): what is recorded, who sees it, the 60 / 90-day
 *                            durations (the 90-day purge step is decided, not approved: « pas encore activé »), how to leave, the notice P35 reference.
 *                            PROPOSED with notice v20 (D0303): not approved by the controller.
 */
export const WAITLIST_NOTICE_R11 = 'r11-waitlist-2026-12-01';
export const WAITLIST_NOTICE_V20 = 'v20-waitlist-2026-12-03';
/** the version recorded with a new sign-up */
export const WAITLIST_NOTICE_CURRENT = WAITLIST_NOTICE_V20;

export const WAITLIST_NOTICE_R11_TEXT = 'Ce n’est pas un rendez-vous. Si un créneau se libère, il vous est proposé dans l’ordre d’inscription et réservé pour vous pendant {{hours}} heures au plus ; vous l’acceptez ou le refusez dans Mes rendez-vous.';
export const WAITLIST_NOTICE_V20_TEXT = 'Ce n’est pas un rendez-vous. En vous inscrivant, vous demandez à la structure de vous proposer un créneau qui se libère pour ce service, dans l’ordre d’inscription ; un créneau proposé est réservé pour vous pendant {{hours}} heures au plus et vous l’acceptez ou le refusez dans Mes rendez-vous. Nous enregistrons votre compte, le service, la date de votre inscription et les suites données (proposition, acceptation, refus). La structure voit votre demande comme une demande de rendez-vous. Votre inscription prend fin au plus tard après 60 jours ; elle est ensuite effacée 90 jours après sa clôture (cet effacement automatique n’est pas encore activé). Vous pouvez quitter la liste à tout moment depuis Mes rendez-vous. Plus d’informations : notice de confidentialité, section 3 (P35).';

/** @type {Readonly<Record<string, { key: string, fr: string }>>} version id → the translation key and the French reference text shown */
export const WAITLIST_NOTICE_TEXTS = Object.freeze({
  [WAITLIST_NOTICE_R11]: Object.freeze({ key: 'booking:alternatives.waitlist_rules', fr: WAITLIST_NOTICE_R11_TEXT }),
  [WAITLIST_NOTICE_V20]: Object.freeze({ key: 'booking:alternatives.waitlist_notice_v20', fr: WAITLIST_NOTICE_V20_TEXT }),
});
