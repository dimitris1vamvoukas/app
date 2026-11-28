import { randomUUID } from "node:crypto";
import type { Database } from "@/lib/db/database";
import type { StorageProvider } from "@/lib/storage";
import type { SmsProvider } from "@/lib/services/sms";
import type { EmailProvider } from "@/lib/services/email";
import { fill, t } from "@/lib/i18n";
import { renderQuotePdf, type QuotePdfData } from "@/lib/pdf/quote-pdf";
import { generateToken, hashToken } from "@/lib/tokens";
import { customerLink } from "./requests";
import {
  defaultFinal,
  EDITABLE,
  getQuoteDetail,
  QuoteError,
  type FinalQuote,
  type MemberRef,
  type QuoteStatus,
} from "./quotes";

/** Links to view/accept a sent quote stay valid for 30 days. */
export const QUOTE_LINK_TTL_DAYS = 30;
export const QUOTE_VALID_DAYS = 30;

export interface WorkflowDeps {
  db: Database;
  storage: Pick<StorageProvider, "get" | "put" | "signedUrl">;
}

/** Assembles everything the PDF shows. `final` overrides the saved figures (used for the live preview). */
export async function buildPdfData(
  deps: WorkflowDeps,
  m: MemberRef,
  quoteId: string,
  override?: FinalQuote,
  opts: { includeLogo?: boolean } = {},
): Promise<QuotePdfData> {
  const q = await getQuoteDetail(deps.db, deps.storage, m, quoteId);
  if (!q) throw new QuoteError("not_found");
  const final = override ?? q.final ?? defaultFinal(q.estimate);
  if (!final) throw new QuoteError("invalid");
  const [c] = await deps.db.asUser(m.userId, (tx) =>
    tx.query<{
      name: string;
      logo_path: string | null;
      contact_email: string | null;
      contact_phone: string | null;
      hourly_rate_cents: number;
      fixed_fee_cents: number;
      extra_man_hourly_cents: number;
    }>(
      `select c.name, c.logo_path, s.contact_email, s.contact_phone, s.hourly_rate_cents, s.fixed_fee_cents,
              s.extra_man_hourly_cents
         from public.companies c join public.settings s on s.company_id = c.id where c.id = $1`,
      [m.companyId],
    ),
  );
  if (!c) throw new QuoteError("not_found");
  const logo = opts.includeLogo !== false && c.logo_path ? await deps.storage.get(c.logo_path) : null;
  const issuedAt = q.approvedAt ?? new Date();
  return {
    company: { name: c.name, logoPng: logo, email: c.contact_email, phone: c.contact_phone },
    reference: q.reference,
    issuedAt,
    validUntil: new Date(issuedAt.getTime() + QUOTE_VALID_DAYS * 86400_000),
    customerName: q.customerName,
    origin: q.origin?.address ?? "",
    destination: q.destination?.address ?? "",
    moveDate: q.moveDate,
    rooms: q.rooms
      .map((r) => ({
        name: r.name,
        items: r.items
          .filter((i) => i.quantity > 0)
          .map((i) => ({ label: i.label, quantity: i.quantity, staying: i.staying })),
      }))
      .filter((r) => r.items.length > 0),
    volumeM3: q.analysis?.volume.expectedM3 ?? 0,
    men: final.men,
    truck: final.truck,
    hours: final.hours,
    hourlyRateCents: c.hourly_rate_cents + Math.max(0, final.men - 2) * c.extra_man_hourly_cents,
    fixedFeeCents: c.fixed_fee_cents,
    priceCents: final.priceCents,
    notes: final.notes,
  };
}

/** Saves the final figures, renders the branded PDF, stores it privately and marks the quote approved. */
export async function approveQuote(
  deps: WorkflowDeps,
  m: MemberRef,
  quoteId: string,
  final: FinalQuote,
  opts: { includeLogo?: boolean } = {},
): Promise<{ pdfPath: string }> {
  const [row] = await deps.db.asUser(m.userId, (tx) =>
    tx.query<{ status: QuoteStatus }>("select status from public.quotes where id = $1 and company_id = $2", [
      quoteId,
      m.companyId,
    ]),
  );
  if (!row) throw new QuoteError("not_found");
  if (!EDITABLE.includes(row.status)) throw new QuoteError("not_editable");
  const pdf = await renderQuotePdf(await buildPdfData(deps, m, quoteId, final, opts));
  const pdfPath = `quotes/${quoteId}/quote-${randomUUID()}.pdf`;
  await deps.storage.put(pdfPath, pdf, "application/pdf");
  await deps.db.asUser(m.userId, (tx) =>
    tx.query(
      `update public.quotes set final = $3::jsonb, pdf_path = $4, status = 'approved', approved_at = now(), updated_at = now()
        where id = $1 and company_id = $2`,
      [quoteId, m.companyId, JSON.stringify(final), pdfPath],
    ),
  );
  return { pdfPath };
}

export interface SendResult {
  smsSent: boolean;
  emailSent: boolean;
  link: string;
}

/**
 * Sends an approved quote: rotates the customer token (the photo link stops working; a fresh 30-day link to view
 * and accept the quote is issued), texts it, emails the PDF if we have an email, and marks the quote sent.
 */
export async function sendQuote(
  deps: WorkflowDeps & { sms: SmsProvider; email: EmailProvider; appUrl: string },
  m: MemberRef,
  quoteId: string,
): Promise<SendResult> {
  const token = generateToken();
  const q = await deps.db.asUser(m.userId, async (tx) => {
    const [row] = await tx.query<{
      status: QuoteStatus;
      pdf_path: string | null;
      customer_name: string;
      customer_phone: string;
      customer_email: string | null;
      reference: string;
      company_name: string;
      contact_email: string | null;
    }>(
      `select q.status, q.pdf_path, q.customer_name, q.customer_phone, q.customer_email, q.reference,
              c.name as company_name, s.contact_email
         from public.quotes q join public.companies c on c.id = q.company_id join public.settings s on s.company_id = q.company_id
        where q.id = $1 and q.company_id = $2 for update of q`,
      [quoteId, m.companyId],
    );
    if (!row) throw new QuoteError("not_found");
    if ((row.status !== "approved" && row.status !== "sent") || !row.pdf_path)
      throw new QuoteError("not_approved");
    await tx.query(
      `update public.quotes set token_hash = $3, token_expires_at = now() + make_interval(days => $4),
         status = 'sent', sent_at = now(), updated_at = now() where id = $1 and company_id = $2`,
      [quoteId, m.companyId, hashToken(token), QUOTE_LINK_TTL_DAYS],
    );
    return row;
  });

  const link = customerLink(deps.appUrl, token);
  const firstName = q.customer_name.split(/\s+/)[0] ?? q.customer_name;
  let smsSent = false;
  let emailSent = false;
  try {
    await deps.sms.send(
      q.customer_phone,
      fill(t.notify.quoteSms, { name: firstName, company: q.company_name, link }),
    );
    smsSent = true;
  } catch (err) {
    console.error("quote sms failed", err instanceof Error ? err.message : err);
  }
  if (q.customer_email) {
    try {
      const pdf = await deps.storage.get(q.pdf_path!);
      await deps.email.send({
        to: q.customer_email,
        subject: fill(t.notify.quoteEmailSubject, { company: q.company_name, reference: q.reference }),
        text: fill(t.notify.quoteEmailBody, { name: firstName, company: q.company_name, link }),
        replyTo: q.contact_email ?? undefined,
        attachments: pdf ? [{ filename: `${q.reference}.pdf`, content: pdf }] : [],
      });
      emailSent = true;
    } catch (err) {
      console.error("quote email failed", err instanceof Error ? err.message : err);
    }
  }
  return { smsSent, emailSent, link };
}
