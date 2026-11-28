import type { Database } from "@/lib/db/database";
import type { SmsProvider } from "@/lib/services/sms";
import type { EmailProvider } from "@/lib/services/email";
import { fill, t } from "@/lib/i18n";
import { normaliseAuMobile } from "@/lib/phone";

/** Tells the company a new quote is ready for review (email and/or SMS, per its notification settings). */
export async function notifyCompanyNewQuote(
  deps: { db: Database; sms: SmsProvider; email: EmailProvider; appUrl: string },
  quoteId: string,
): Promise<{ email: boolean; sms: boolean }> {
  const [q] = await deps.db.asSystem((tx) =>
    tx.query<{
      reference: string;
      customer_name: string;
      notify_email: string | null;
      notify_phone: string | null;
    }>(
      `select q.reference, q.customer_name, s.notify_email, s.notify_phone
         from public.quotes q join public.settings s on s.company_id = q.company_id where q.id = $1`,
      [quoteId],
    ),
  );
  if (!q) return { email: false, sms: false };
  const link = `${deps.appUrl.replace(/\/$/, "")}/app/quotes/${quoteId}`;
  const vars = { name: q.customer_name, reference: q.reference, link };
  const sent = { email: false, sms: false };
  if (q.notify_email) {
    await deps.email
      .send({
        to: q.notify_email,
        subject: fill(t.notify.newQuoteSubject, vars),
        text: fill(t.notify.newQuoteBody, vars),
      })
      .then(() => (sent.email = true))
      .catch((e: unknown) => console.error("notify email failed", e instanceof Error ? e.message : e));
  }
  const phone = q.notify_phone ? normaliseAuMobile(q.notify_phone) : null;
  if (phone) {
    await deps.sms
      .send(phone, fill(t.notify.newQuoteSms, vars))
      .then(() => (sent.sms = true))
      .catch((e: unknown) => console.error("notify sms failed", e instanceof Error ? e.message : e));
  }
  return sent;
}
