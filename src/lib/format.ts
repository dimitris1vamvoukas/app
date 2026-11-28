export const LOCALE = "en-AU";
export const TIME_ZONE = "Australia/Sydney";
export const CURRENCY = "AUD";

const aud = new Intl.NumberFormat(LOCALE, { style: "currency", currency: CURRENCY });
const audWhole = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: CURRENCY,
  maximumFractionDigits: 0,
});

export function formatCents(cents: number, opts: { whole?: boolean } = {}): string {
  return (opts.whole ? audWhole : aud).format(cents / 100);
}

export function formatM3(m3: number): string {
  return `${m3.toLocaleString(LOCALE, { maximumFractionDigits: 1, minimumFractionDigits: 1 })} m³`;
}

export function formatKm(km: number): string {
  return `${km.toLocaleString(LOCALE, { maximumFractionDigits: 1 })} km`;
}

export function formatHours(hours: number): string {
  const totalMinutes = Math.round(hours * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function formatDate(d: Date | string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(typeof d === "string" ? new Date(d) : d);
}

export function formatDateTime(d: Date | string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(typeof d === "string" ? new Date(d) : d);
}

/** A `date` column value (YYYY-MM-DD) formatted without timezone shifting. */
export function formatPlainDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(y!, m! - 1, d!)));
}
