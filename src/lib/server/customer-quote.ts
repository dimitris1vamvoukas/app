import type { Database } from "@/lib/db/database";
import type { SmsProvider } from "@/lib/services/sms";
import type { EmailProvider } from "@/lib/services/email";
import { fill, t } from "@/lib/i18n";
import { formatCents } from "@/lib/format";
import { normaliseAuMobile } from "@/lib/phone";
import type { FinalQuote } from "./quotes";

export const VIEWABLE_STATUSES = ["sent", "accepted", "rejected"] as const;

export interface CustomerQuoteView {
  status: "sent" | "accepted" | "rejected";
  reference: string;
  customerName: string;
  final: FinalQuote;
  hourlyRateCents: number;
  fixedFeeCents: number;
  approvedAt: Date | null;
  respondedAt: Date | null;
}

/** What the customer sees on the quote page. Read in system context after the token was validated. */
export async function loadCustomerQuote(
  database: Database,
  quoteId: string,
): Promise<CustomerQuoteView | null> {
  const [q] = await database.asSystem((tx) =>
    tx.query<{
      status: string;
      reference: string;
      customer_name: string;
      final: FinalQuote | null;
      hourly_rate_cents: number;
      fixed_fee_cents: number;
      extra_man_hourly_cents: number;
      approved_at: Date | null;
      responded_at: Date | null;
    }>(
      `select q.status, q.reference, q.customer_name, q.final, s.hourly_rate_cents, s.fixed_fee_cents,
              s.extra_man_hourly_cents, q.approved_at, q.responded_at
         from public.quotes q join public.settings s on s.company_id = q.company_id where q.id = $1`,
      [quoteId],
    ),
  );
  if (!q || !q.final || !(VIEWABLE_STATUSES as readonly string[]).includes(q.status)) return null;
  return {
    status: q.status as CustomerQuoteView["status"],
    reference: q.reference,
    customerName: q.customer_name,
    final: q.final,
    hourlyRateCents: q.hourly_rate_cents + Math.max(0, q.final.men - 2) * q.extra_man_hourly_cents,
    fixedFeeCents: q.fixed_fee_cents,
    approvedAt: q.approved_at,
    respondedAt: q.responded_at,
  };
}

export type RespondOutcome =
  { ok: true; status: "accepted" | "rejected"; changed: boolean } | { ok: false; error: "not_sent" };

/**
 * Records the customer's answer. Only a quote in `sent` can change; repeated clicks return the existing answer
 * (a later click can't flip an accepted quote to rejected or vice versa).
 */
export async function respondToQuote(
  deps: { db: Database; sms: SmsProvider; email: EmailProvider; appUrl: string },
  quoteId: string,
  accept: boolean,
  note: string,
): Promise<RespondOutcome> {
  const next = accept ? "accepted" : "rejected";
  const result = await deps.db.asSystem(async (tx) => {
    const [q] = await tx.query<{
      status: string;
      reference: string;
      customer_name: string;
      final: FinalQuote | null;
      notify_email: string | null;
      notify_phone: string | null;
    }>(
      `select q.status, q.reference, q.customer_name, q.final, s.notify_email, s.notify_phone
         from public.quotes q join public.settings s on s.company_id = q.company_id where q.id = $1 for update of q`,
      [quoteId],
    );
    if (!q) return { ok: false as const, error: "not_sent" as const };
    if (q.status === "accepted" || q.status === "rejected") {
      return { ok: true as const, status: q.status as "accepted" | "rejected", changed: false, q };
    }
    if (q.status !== "sent") return { ok: false as const, error: "not_sent" as const };
    await tx.query(
      `update public.quotes set status = $2, responded_at = now(), response_note = nullif($3, ''), updated_at = now()
        where id = $1`,
      [quoteId, next, note.slice(0, 1000)],
    );
    return { ok: true as const, status: next as "accepted" | "rejected", changed: true, q };
  });
  if (!result.ok) return result;

  if (result.changed) {
    const q = result.q;
    const verb = accept ? "accepted" : "declined";
    const link = `${deps.appUrl.replace(/\/$/, "")}/app/quotes/${quoteId}`;
    const vars = {
      name: q.customer_name,
      reference: q.reference,
      verb,
      price: q.final ? formatCents(q.final.priceCents) : "",
      note: note ? ` Comment: "${note.slice(0, 300)}"` : "",
      link,
    };
    if (q.notify_email) {
      await deps.email
        .send({
          to: q.notify_email,
          subject: fill(accept ? t.notify.responseAcceptedSubject : t.notify.responseRejectedSubject, vars),
          text: fill(t.notify.responseBody, vars),
        })
        .catch((e: unknown) => console.error("response email failed", e instanceof Error ? e.message : e));
    }
    const phone = q.notify_phone ? normaliseAuMobile(q.notify_phone) : null;
    if (phone) {
      await deps.sms
        .send(phone, fill(t.notify.responseSms, vars))
        .catch((e: unknown) => console.error("response sms failed", e instanceof Error ? e.message : e));
    }
  }
  return { ok: true, status: result.status, changed: result.changed };
}
