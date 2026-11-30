/**
 * Privacy-friendly event tracking via self-hosted Umami (cookieless).
 *
 * Off unless both build-time env vars are set, so dev and forks send nothing:
 *   VITE_UMAMI_SRC         e.g. https://umami.example.com/script.js
 *   VITE_UMAMI_WEBSITE_ID  the site's id from the Umami dashboard
 * Visitors with Do Not Track on are not tracked.
 */

type Umami = { track: (event: string, data?: Record<string, string | number | boolean>) => void };

const SRC = import.meta.env.VITE_UMAMI_SRC as string | undefined;
const ID = import.meta.env.VITE_UMAMI_WEBSITE_ID as string | undefined;

export function initAnalytics(): void {
  if (!SRC || !ID) return;
  const s = document.createElement('script');
  s.defer = true;
  s.src = SRC;
  s.dataset.websiteId = ID;
  s.dataset.doNotTrack = 'true';
  document.head.appendChild(s);

  // Outbound links (email, GitHub, LinkedIn, projects) wherever they appear.
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a) return;
    const to = a.protocol === 'mailto:' ? 'email' : a.host !== location.host ? a.host : '';
    if (to) track('outbound', { to });
  });
}

export function track(event: string, data?: Record<string, string | number | boolean>): void {
  try {
    (window as unknown as { umami?: Umami }).umami?.track(event, data);
  } catch {
    // Analytics must never break the site.
  }
}
