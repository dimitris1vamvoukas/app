import type { QuoteStatus } from "@/lib/server/quotes";

export function statusTone(s: QuoteStatus) {
  return (
    {
      awaiting_customer: "neutral",
      analysing: "info",
      pending_review: "warning",
      approved: "info",
      sent: "info",
      accepted: "success",
      rejected: "danger",
      expired: "neutral",
    } as const
  )[s];
}
