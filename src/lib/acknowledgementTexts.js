// @ts-check
/**
 * R11 phase C — the VERSIONED intent texts of the native acknowledgement (directive 01 §8: « explicit intent text versioned »). The text a person reads
 * and confirms is fixed in the code under a version (ACK_TEXT_VERSION), in the six interface languages; the request row records the version and the
 * language, and the evidence export reproduces the exact text. Changing a sentence means a new version (ack.2), never an edit of ack.1.
 * French is the reference; the other languages are drafts awaiting human review (they say the same thing, never more).
 */

export const ACK_TEXT_VERSION = 'ack.1';
/** @typedef {'ACKNOWLEDGE_RECEIPT' | 'CONFIRM_READ' | 'AGREE_CONTENT'} Intent */

const TEXTS = {
  'ack.1': {
    fr: {
      ACKNOWLEDGE_RECEIPT: 'J’ai bien reçu ce document (version {version}, empreinte {hash}). Cela ne veut pas dire que je l’ai lu ni que je suis d’accord avec son contenu.',
      CONFIRM_READ: 'J’ai lu ce document (version {version}, empreinte {hash}). Confirmer ma lecture ne veut pas dire que je suis d’accord avec tout son contenu.',
      AGREE_CONTENT: 'J’ai lu ce document (version {version}, empreinte {hash}) et je suis d’accord avec son contenu.',
      PROFESSIONAL: 'Au nom de la structure, je confirme ce document (version {version}, empreinte {hash}).',
      NOTICE: 'Votre réponse est enregistrée dans AccesDirectAide avec la date et l’heure du serveur. Ce n’est pas une signature électronique certifiée par un prestataire de confiance. Vous pouvez refuser, demander une correction ou signer sur papier : cela ne change rien à vos autres droits, rendez-vous et démarches.',
    },
    en: {
      ACKNOWLEDGE_RECEIPT: 'I have received this document (version {version}, fingerprint {hash}). This does not mean I have read it or agree with its content.',
      CONFIRM_READ: 'I have read this document (version {version}, fingerprint {hash}). Confirming that I read it does not mean I agree with all of its content.',
      AGREE_CONTENT: 'I have read this document (version {version}, fingerprint {hash}) and I agree with its content.',
      PROFESSIONAL: 'On behalf of the organisation, I confirm this document (version {version}, fingerprint {hash}).',
      NOTICE: 'Your answer is recorded in AccesDirectAide with the server’s date and time. It is not an electronic signature certified by a trust service provider. You can decline, ask for a correction or sign on paper: this changes nothing for your other rights, appointments and procedures.',
    },
    de: {
      ACKNOWLEDGE_RECEIPT: 'Ich habe dieses Dokument erhalten (Version {version}, Fingerabdruck {hash}). Das heißt nicht, dass ich es gelesen habe oder seinem Inhalt zustimme.',
      CONFIRM_READ: 'Ich habe dieses Dokument gelesen (Version {version}, Fingerabdruck {hash}). Die Lesebestätigung bedeutet nicht, dass ich dem gesamten Inhalt zustimme.',
      AGREE_CONTENT: 'Ich habe dieses Dokument gelesen (Version {version}, Fingerabdruck {hash}) und stimme seinem Inhalt zu.',
      PROFESSIONAL: 'Im Namen der Einrichtung bestätige ich dieses Dokument (Version {version}, Fingerabdruck {hash}).',
      NOTICE: 'Ihre Antwort wird in AccesDirectAide mit Datum und Uhrzeit des Servers gespeichert. Sie ist keine von einem Vertrauensdiensteanbieter zertifizierte elektronische Signatur. Sie können ablehnen, eine Berichtigung verlangen oder auf Papier unterschreiben: an Ihren anderen Rechten, Terminen und Verfahren ändert das nichts.',
    },
    tr: {
      ACKNOWLEDGE_RECEIPT: 'Bu belgeyi aldım (sürüm {version}, parmak izi {hash}). Bu, belgeyi okuduğum veya içeriğine katıldığım anlamına gelmez.',
      CONFIRM_READ: 'Bu belgeyi okudum (sürüm {version}, parmak izi {hash}). Okuduğumu onaylamam, içeriğinin tamamına katıldığım anlamına gelmez.',
      AGREE_CONTENT: 'Bu belgeyi okudum (sürüm {version}, parmak izi {hash}) ve içeriğine katılıyorum.',
      PROFESSIONAL: 'Kuruluş adına bu belgeyi onaylıyorum (sürüm {version}, parmak izi {hash}).',
      NOTICE: 'Yanıtınız AccesDirectAide’de sunucunun tarih ve saatiyle kaydedilir. Bu, bir güven hizmeti sağlayıcısı tarafından onaylanmış elektronik imza değildir. Reddedebilir, düzeltme isteyebilir veya kâğıt üzerinde imzalayabilirsiniz: diğer haklarınız, randevularınız ve işlemleriniz değişmez.',
    },
    uk: {
      ACKNOWLEDGE_RECEIPT: 'Я отримав(ла) цей документ (версія {version}, відбиток {hash}). Це не означає, що я його прочитав(ла) або погоджуюся з його змістом.',
      CONFIRM_READ: 'Я прочитав(ла) цей документ (версія {version}, відбиток {hash}). Підтвердження прочитання не означає згоди з усім його змістом.',
      AGREE_CONTENT: 'Я прочитав(ла) цей документ (версія {version}, відбиток {hash}) і погоджуюся з його змістом.',
      PROFESSIONAL: 'Від імені організації я підтверджую цей документ (версія {version}, відбиток {hash}).',
      NOTICE: 'Вашу відповідь зафіксовано в AccesDirectAide з датою і часом сервера. Це не електронний підпис, засвідчений постачальником довірчих послуг. Ви можете відмовитися, попросити виправлення або підписати на папері: це нічого не змінює для інших ваших прав, зустрічей і процедур.',
    },
    ar: {
      ACKNOWLEDGE_RECEIPT: 'استلمتُ هذه الوثيقة (الإصدار {version}، البصمة {hash}). ولا يعني ذلك أنني قرأتها أو أنني موافق على محتواها.',
      CONFIRM_READ: 'قرأتُ هذه الوثيقة (الإصدار {version}، البصمة {hash}). وتأكيد القراءة لا يعني موافقتي على كل محتواها.',
      AGREE_CONTENT: 'قرأتُ هذه الوثيقة (الإصدار {version}، البصمة {hash}) وأوافق على محتواها.',
      PROFESSIONAL: 'باسم الجهة، أؤكد هذه الوثيقة (الإصدار {version}، البصمة {hash}).',
      NOTICE: 'يُسجَّل ردّك في AccesDirectAide مع تاريخ الخادم ووقته. وهو ليس توقيعاً إلكترونياً مصادقاً عليه من مقدّم خدمة ثقة. يمكنك الرفض أو طلب تصحيح أو التوقيع على الورق: ولا يغيّر ذلك شيئاً في حقوقك ومواعيدك وإجراءاتك الأخرى.',
    },
  },
};

export const ACK_LANGS = Object.freeze(['fr', 'en', 'de', 'tr', 'uk', 'ar']);

/**
 * The exact text shown and recorded. @param {{ textVersion?: string, language?: string, intent: Intent, signerKind?: string, version: number, sha256: string }} a
 * @returns {{ statement: string, notice: string, textVersion: string, language: string } | null}
 */
export function ackText(a) {
  const tv = a.textVersion || ACK_TEXT_VERSION;
  const lang = ACK_LANGS.includes(String(a.language)) ? String(a.language) : 'fr';
  const set = /** @type {any} */ (TEXTS)[tv]?.[lang];
  if (!set) return null;
  const key = a.signerKind === 'PROFESSIONAL' ? 'PROFESSIONAL' : a.intent;
  const s = set[key];
  if (!s) return null;
  const fill = (/** @type {string} */ x) => x.replace('{version}', String(a.version)).replace('{hash}', `${String(a.sha256).slice(0, 12)}…${String(a.sha256).slice(-4)}`);
  return { statement: fill(s), notice: set.NOTICE, textVersion: tv, language: lang };
}
