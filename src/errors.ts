/**
 * Error reporting to self-hosted GlitchTip (Sentry-compatible).
 *
 * Off unless the build-time env var is set, so dev and forks send nothing:
 *   VITE_SENTRY_DSN   the project's DSN from GlitchTip
 * The SDK is loaded lazily as its own chunk, so it doesn't slow the first paint.
 */

type SentryLike = typeof import('@sentry/browser');

const DSN = import.meta.env.VITE_SENTRY_DSN as string | undefined;
let sentry: Promise<SentryLike | null> = Promise.resolve(null);

export function initErrors(): void {
  if (!DSN || import.meta.env.DEV) return;
  sentry = import('@sentry/browser')
    .then((S) => {
      S.init({
        dsn: DSN,
        release: import.meta.env.VITE_RELEASE as string | undefined,
        environment: 'production',
        sampleRate: 1,
        // Noise that isn't ours: extensions and cross-origin script errors.
        denyUrls: [/extensions\//i, /^chrome:\/\//i, /^moz-extension:\/\//i, /^safari-extension:\/\//i],
        ignoreErrors: ['ResizeObserver loop', 'Script error.'],
      });
      S.setTag('webgpu', 'gpu' in navigator ? 'yes' : 'no');
      return S;
    })
    .catch(() => null);
}

/** Report a handled error (e.g. the 3D scene failing to start), with context. */
export function reportError(err: unknown, context: Record<string, string | number | boolean> = {}): void {
  void sentry.then((S) => S?.captureException(err, { extra: context }));
}
