import posthog from 'posthog-js'

/**
 * PostHog Cloud EU — cookieless configuration, served through a first-party
 * reverse proxy (t.gcasau.dev) so requests aren't blocked by ad/tracker blockers.
 *
 * `persistence: 'memory'` keeps everything in-page: no cookies, no
 * localStorage, so no consent banner is required (visitors are counted
 * per-session rather than deduplicated across visits — accepted tradeoff).
 *
 * Autocapture is on by default: every click is recorded with the element's
 * tag, text and href, and pageviews (including SPA navigations) are captured
 * automatically via the `defaults: '2026-05-30'` preset.
 *
 * Web Vitals (LCP, CLS, INP) are captured per pageview as `$web_vitals`
 * events — also needs "Web vitals autocapture" enabled in the PostHog
 * project settings, since remote config can gate this feature server-side.
 *
 * Must only run in the browser: the SSR/prerender entry never calls this.
 */
export function initAnalytics(): void {
  const key = import.meta.env.VITE_PUBLIC_POSTHOG_KEY
  const host = import.meta.env.VITE_PUBLIC_POSTHOG_HOST ?? 'https://t.gcasau.dev'

  if (!key) return

  posthog.init(key, {
    api_host: host,
    defaults: '2026-05-30',
    persistence: 'memory',
    capture_performance: { web_vitals: true },
  })
}

/**
 * Programmatic PostHog event tracking.
 *
 * Clicks and pageviews are already autocaptured — use this only for events
 * that aren't plain element clicks (scroll depth, timers, form outcomes, …).
 *
 * No-ops when PostHog isn't initialized (dev/local builds without a key).
 */
export function useAnalytics() {
  function trackEvent(event: string, data?: Record<string, unknown>) {
    if (posthog.__loaded) posthog.capture(event, data)
  }

  return { trackEvent }
}
