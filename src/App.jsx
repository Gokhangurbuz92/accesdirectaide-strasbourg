import './App.css'
import Pages from "@/pages/index.jsx"
import { Toaster } from "@/components/ui/toaster"
import { Toaster as SonnerToaster } from "@/components/ui/sonner"
import { HelmetProvider } from 'react-helmet-async'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from "@/lib/queryClient";
import ErrorBoundary from "@/components/ErrorBoundary";
import { Suspense } from 'react';
import lazyWithRetry from '@/lib/lazyWithRetry';

const CookieBanner = lazyWithRetry(() => import('@/components/CookieBanner'));   // R3: mounted on every page, outside the routes

import { MotionConfig } from 'framer-motion';

// A18 (owner decision 09/12/2026, docs/adr/ADR-024-first-party-audience-measurement.md, superseding ADR-022): no third-party measurement script is
// mounted any more (Vercel Web Analytics / Speed Insights removed). The only audience measurement is the first-party, cookieless page count sent by
// src/components/navigation/AudienceHit.jsx inside the router — behind the same OFF-by-default flag (frontendEnv.flags.audienceMeasurement), Do Not
// Track / Global Privacy Control and the person's objection (src/lib/audienceObjection.js); the server side stays closed by capability.

function App(/** @type {Record<string, string | number | boolean | null | undefined>} */ { url }) {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={queryClient}>
          <HelmetProvider>
            <Pages url={url} />
            <Toaster />
            {/* R8: the messages of the pages that use sonner (team management, content report, feedback) were never shown: no sonner toaster was mounted */}
            <SonnerToaster position="top-center" closeButton />
            <Suspense fallback={null}>
              <CookieBanner />
            </Suspense>
          </HelmetProvider>
        </QueryClientProvider>
      </MotionConfig>
    </ErrorBoundary>
  )
}

export default App

