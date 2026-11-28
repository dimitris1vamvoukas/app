/** Browser error monitoring, only when NEXT_PUBLIC_SENTRY_DSN is set. */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  void import("@sentry/nextjs").then((Sentry) =>
    Sentry.init({
      dsn,
      tracesSampleRate: 0.05,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
      },
      beforeSend(event) {
        if (event.request?.url)
          event.request.url = event.request.url.replace(/\/q\/[A-Za-z0-9_-]{43}/g, "/q/[token]");
        return event;
      },
    }),
  );
}
