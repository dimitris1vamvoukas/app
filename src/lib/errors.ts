/** Error reporting behind an interface: Sentry when configured, console otherwise. */
export async function reportError(err: unknown, context: Record<string, string | number | boolean> = {}) {
  if (process.env.SENTRY_DSN) {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureException(err, { extra: context });
    return;
  }
  console.error("[error]", err instanceof Error ? err.message : err, context);
}
