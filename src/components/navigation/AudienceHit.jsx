import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { frontendEnv } from '@/config/env';
import { csrfFetch } from '@/lib/csrf';
import i18n from '@/i18n';
import { sendHit } from '@/lib/audienceMeasurement';

/**
 * A18 (docs/adr/ADR-024-first-party-audience-measurement.md): one first-party, cookieless page count per route change — the route TEMPLATE and the UI
 * language only. Sends nothing while the build flag is off (default), in the excluded sections, with Do Not Track / Global Privacy Control, or after the
 * person objected (src/lib/audienceMeasurement.js). A change of the query string or the fragment alone is not a new page.
 */
export default function AudienceHit() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!frontendEnv.flags.audienceMeasurement) return;
    sendHit(pathname, i18n.language, { enabled: true, fetchImpl: csrfFetch });
  }, [pathname]);
  return null;
}
