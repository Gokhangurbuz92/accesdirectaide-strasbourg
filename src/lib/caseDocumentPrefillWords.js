// @ts-check
/**
 * R11 phase C — the words of the deterministic prefill lines, in the document's language (the prefill writes facts of the case record as short lines:
 * dates, counts, statuses — never an inference). An unknown code is written as the code itself, never guessed. French is the reference; the other
 * languages are drafts awaiting human review.
 */
/** @param {string} fr @param {string} en @param {string} de @param {string} tr @param {string} uk @param {string} ar */
const L = (fr, en, de, tr, uk, ar) => ({ fr, en, de, tr, uk, ar });

const WORDS = {
  period: L('Du {a} au {b}', 'From {a} to {b}', 'Vom {a} bis {b}', '{a} – {b}', 'З {a} по {b}', 'من {a} إلى {b}'),
  ongoing: L('en cours', 'ongoing', 'laufend', 'devam ediyor', 'триває', 'جارية'),
  appointments: L('Rendez-vous liés au dossier : {n} (dont à venir : {u})', 'Appointments linked to the case: {n} (upcoming: {u})', 'Mit der Akte verknüpfte Termine: {n} (davon anstehend: {u})', 'Dosyaya bağlı randevular: {n} (yaklaşan: {u})', 'Зустрічі, пов’язані зі справою: {n} (майбутні: {u})', 'المواعيد المرتبطة بالملف: {n} (القادمة: {u})'),
  contacts: L('Entretiens tenus : {held} · absences : {noShow} · annulés : {cancelled}', 'Meetings held: {held} · no-shows: {noShow} · cancelled: {cancelled}', 'Geführte Gespräche: {held} · nicht erschienen: {noShow} · abgesagt: {cancelled}', 'Yapılan görüşmeler: {held} · gelmeme: {noShow} · iptal: {cancelled}', 'Проведені зустрічі: {held} · неявки: {noShow} · скасовані: {cancelled}', 'المقابلات المنعقدة: {held} · الغياب: {noShow} · الملغاة: {cancelled}'),
  tasks: L('Actions ouvertes : {open} · terminées : {done} · confiées à la personne : {citizen}', 'Open actions: {open} · done: {done} · given to the person: {citizen}', 'Offene Schritte: {open} · erledigt: {done} · bei der Person: {citizen}', 'Açık işlemler: {open} · tamamlanan: {done} · kişiye verilen: {citizen}', 'Відкриті дії: {open} · виконані: {done} · доручені особі: {citizen}', 'إجراءات مفتوحة: {open} · منجزة: {done} · موكلة إلى الشخص: {citizen}'),
  goal: L('{text} — {status}{due}', '{text} — {status}{due}', '{text} — {status}{due}', '{text} — {status}{due}', '{text} — {status}{due}', '{text} — {status}{due}'),
  due: L(' (échéance {d})', ' (due {d})', ' (fällig {d})', ' (son tarih {d})', ' (строк {d})', ' (الموعد {d})'),
  noText: L('(intitulé non disponible)', '(wording not available)', '(Bezeichnung nicht verfügbar)', '(ifade mevcut değil)', '(формулювання недоступне)', '(الصياغة غير متاحة)'),
  demarche: L('{title} — {status} ({date})', '{title} — {status} ({date})', '{title} — {status} ({date})', '{title} — {status} ({date})', '{title} — {status} ({date})', '{title} — {status} ({date})'),
  referral: L('Orientation vers {org} — {status} ({date})', 'Referral to {org} — {status} ({date})', 'Weiterleitung an {org} — {status} ({date})', '{org} kuruluşuna yönlendirme — {status} ({date})', 'Направлення до {org} — {status} ({date})', 'إحالة إلى {org} — {status} ({date})'),
  contact: L('{date} — {text}', '{date} — {text}', '{date} — {text}', '{date} — {text}', '{date} — {text}', '{date} — {text}'),
};
const CODES = {
  ACTIVE: L('en cours', 'in progress', 'laufend', 'sürüyor', 'триває', 'جارٍ'), PROPOSED: L('proposé', 'proposed', 'vorgeschlagen', 'önerildi', 'запропоновано', 'مقترح'),
  PAUSED: L('suspendu', 'paused', 'pausiert', 'askıda', 'призупинено', 'معلّق'), MET: L('atteint', 'met', 'erreicht', 'ulaşıldı', 'досягнуто', 'متحقق'),
  PARTIALLY_MET: L('atteint en partie', 'partly met', 'teilweise erreicht', 'kısmen ulaşıldı', 'частково досягнуто', 'متحقق جزئياً'), NOT_MET: L('non atteint', 'not met', 'nicht erreicht', 'ulaşılamadı', 'не досягнуто', 'غير متحقق'),
  ABANDONED: L('abandonné', 'dropped', 'aufgegeben', 'bırakıldı', 'відкинуто', 'متروك'), UNKNOWN: L('inconnu', 'unknown', 'unbekannt', 'bilinmiyor', 'невідомо', 'غير معروف'),
  TO_PREPARE: L('à préparer', 'to prepare', 'vorzubereiten', 'hazırlanacak', 'підготувати', 'قيد الإعداد'), DOCUMENTS_MISSING: L('pièces manquantes', 'documents missing', 'Unterlagen fehlen', 'eksik belgeler', 'бракує документів', 'وثائق ناقصة'),
  SUBMITTED_BY_PERSON: L('déposée par la personne', 'submitted by the person', 'von der Person eingereicht', 'kişi tarafından sunuldu', 'подано особою', 'قدّمها الشخص'), SUBMITTED_WITH_HELP: L('déposée avec aide', 'submitted with help', 'mit Hilfe eingereicht', 'yardımla sunuldu', 'подано з допомогою', 'قُدّمت بمساعدة'),
  RECEIPT_RECEIVED: L('accusé de réception reçu', 'receipt received', 'Eingangsbestätigung erhalten', 'alındı belgesi geldi', 'підтвердження отримано', 'وصل الإشعار بالاستلام'), AWAITING_RESPONSE: L('en attente de réponse', 'awaiting response', 'Antwort ausstehend', 'yanıt bekleniyor', 'очікує відповіді', 'بانتظار الرد'),
  RENEWAL_DUE: L('renouvellement à faire', 'renewal due', 'Verlängerung fällig', 'yenileme gerekli', 'потрібне поновлення', 'التجديد مستحق'), APPEAL_IN_PROGRESS: L('recours en cours', 'appeal in progress', 'Rechtsbehelf läuft', 'itiraz sürüyor', 'оскарження триває', 'الطعن جارٍ'),
  GRANTED: L('accordé (décision de l’organisme)', 'granted (agency decision)', 'bewilligt (Entscheidung der Stelle)', 'kabul edildi (kurum kararı)', 'надано (рішення установи)', 'مُنح (قرار الجهة)'), PARTLY_GRANTED: L('accordé en partie', 'partly granted', 'teilweise bewilligt', 'kısmen kabul edildi', 'частково надано', 'مُنح جزئياً'),
  REFUSED: L('refusé (décision de l’organisme)', 'refused (agency decision)', 'abgelehnt (Entscheidung der Stelle)', 'reddedildi (kurum kararı)', 'відмовлено (рішення установи)', 'رُفض (قرار الجهة)'), NO_DECISION_YET: L('pas encore de décision', 'no decision yet', 'noch keine Entscheidung', 'henüz karar yok', 'рішення ще немає', 'لا قرار بعد'),
  PENDING_CITIZEN: L('en attente de l’accord de la personne', 'awaiting the person’s agreement', 'wartet auf Zustimmung der Person', 'kişinin onayı bekleniyor', 'очікує згоди особи', 'بانتظار موافقة الشخص'), SENT: L('envoyée', 'sent', 'gesendet', 'gönderildi', 'надіслано', 'مُرسلة'),
  ACKNOWLEDGED: L('reçue par le partenaire', 'received by the partner', 'vom Partner erhalten', 'ortak tarafından alındı', 'отримано партнером', 'استلمها الشريك'), NEEDS_INFO: L('complément demandé', 'more information requested', 'Rückfrage', 'ek bilgi istendi', 'запитано доповнення', 'طُلبت معلومات إضافية'),
  ACCEPTED: L('acceptée', 'accepted', 'angenommen', 'kabul edildi', 'прийнято', 'مقبولة'), DECLINED: L('déclinée', 'declined', 'abgelehnt', 'reddedildi', 'відхилено', 'مرفوضة'),
  IN_PROGRESS: L('en cours', 'in progress', 'in Bearbeitung', 'sürüyor', 'у роботі', 'قيد التنفيذ'), COMPLETED: L('terminée', 'completed', 'abgeschlossen', 'tamamlandı', 'завершено', 'مكتملة'),
  CANCELLED: L('annulée', 'cancelled', 'storniert', 'iptal edildi', 'скасовано', 'ملغاة'), EXPIRED: L('expirée', 'expired', 'abgelaufen', 'süresi doldu', 'термін минув', 'منتهية'),
  CLOSED: L('clôturée', 'closed', 'geschlossen', 'kapatıldı', 'закрито', 'مغلقة'), DRAFT: L('brouillon', 'draft', 'Entwurf', 'taslak', 'чернетка', 'مسودة'),
};

/** @param {keyof typeof WORDS} key @param {string} lang @param {Record<string, string | number>} [v] */
export function prefillWord(key, lang, v = {}) {
  const s = WORDS[key]?.[/** @type {'fr'} */ (lang)] || WORDS[key]?.fr || String(key);
  return s.replace(/\{(\w+)\}/g, (/** @type {string} */ _, /** @type {string} */ k) => String(v[k] ?? ''));
}
/** @param {string} code @param {string} lang */
export const codeWord = (code, lang) => (/** @type {any} */ (CODES)[code]?.[lang] || /** @type {any} */ (CODES)[code]?.fr || String(code || ''));
/** a date as YYYY-MM-DD (Europe/Paris calendar day), language-neutral @param {unknown} d */
export const dayOf = (d) => (d ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d instanceof Date ? d : new Date(String(d))) : '');
