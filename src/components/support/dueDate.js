import { formatDate } from '@/i18n';

/**
 * R12 S2 — a request's due date as a calendar day. The server computes it as the end of that day in UTC (GDPR art. 12(3), api/_services/dsr-deadline.js);
 * read in Paris time it would show the NEXT day, a later date than the law's. @param {string | null | undefined} iso
 */
export const formatDueDate = (iso) => formatDate(iso, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
