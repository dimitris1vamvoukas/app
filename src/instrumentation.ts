import type { Instrumentation } from "next";

/**
 * Server-side error monitoring. Sentry is only initialised when SENTRY_DSN is set; otherwise errors go to the
 * console (the mock). PII is not sent: no cookies, headers or request bodies.
 */
export async function register() {
  if (!process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    tracesSampleRate: 0.1,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.data;
        // Customer links carry a secret token in the path.
        if (event.request.url)
          event.request.url = event.request.url.replace(/\/q\/[A-Za-z0-9_-]{43}/g, "/q/[token]");
      }
      return event;
    },
  });
}

export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (!process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(...args);
};
