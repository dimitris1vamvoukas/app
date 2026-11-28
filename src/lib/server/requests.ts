import type { Database } from "@/lib/db/database";
import type { Queryable } from "@/lib/db/types";
import { fill } from "@/lib/i18n";
import { generateToken, hashToken, TOKEN_PATTERN } from "@/lib/tokens";

export const LINK_TTL_DAYS = 14;

export interface NewRequestInput {
  customerName: string;
  customerPhone: string; // E.164
  customerEmail: string | null;
}

export async function nextReference(tx: Queryable, companyId: string): Promise<string> {
  const [r] = await tx.query<{ n: number }>(
    `select coalesce(max(nullif(regexp_replace(reference, '\\D', '', 'g'), '')::int), 1000) + 1 as n
       from public.quotes where company_id = $1`,
    [companyId],
  );
  return `Q-${r?.n ?? 1001}`;
}

/** Creates the quote row in `awaiting_customer` with a fresh unguessable token. Returns the raw token once. */
export async function createQuoteRequest(
  database: Database,
  ctx: { userId: string; companyId: string },
  input: NewRequestInput,
  now = new Date(),
): Promise<{ quoteId: string; token: string; reference: string; expiresAt: Date }> {
  const token = generateToken();
  const expiresAt = new Date(now.getTime() + LINK_TTL_DAYS * 24 * 3600 * 1000);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await database.asUser(ctx.userId, async (tx) => {
        const reference = await nextReference(tx, ctx.companyId);
        const [q] = await tx.query<{ id: string }>(
          `insert into public.quotes (company_id, reference, customer_name, customer_phone, customer_email,
             token_hash, token_expires_at)
           values ($1, $2, $3, $4, $5, $6, $7) returning id`,
          [
            ctx.companyId,
            reference,
            input.customerName,
            input.customerPhone,
            input.customerEmail,
            hashToken(token),
            expiresAt,
          ],
        );
        return { quoteId: q!.id, token, reference, expiresAt };
      });
    } catch (err) {
      // Two requests created at the same instant can race on the reference; retry with the next number.
      if (
        attempt < 2 &&
        err instanceof Error &&
        /quotes_company_id_reference_key|duplicate key/.test(err.message)
      )
        continue;
      throw err;
    }
  }
  throw new Error("could not allocate reference");
}

export type TokenResolution =
  | { status: "ok"; quoteId: string; companyId: string; quoteStatus: string; expiresAt: Date }
  | { status: "expired"; quoteId: string; companyId: string }
  | { status: "invalid" };

/** Looks up a customer link token. Never trusts the token format; compares only the SHA-256 hash. */
export async function resolveCustomerToken(
  database: Database,
  token: string,
  now = new Date(),
): Promise<TokenResolution> {
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return { status: "invalid" };
  const [row] = await database.asSystem((tx) =>
    tx.query<{ id: string; company_id: string; status: string; token_expires_at: Date }>(
      "select id, company_id, status, token_expires_at from public.quotes where token_hash = $1",
      [hashToken(token)],
    ),
  );
  if (!row) return { status: "invalid" };
  const expiresAt = new Date(row.token_expires_at);
  if (expiresAt.getTime() <= now.getTime() || row.status === "expired") {
    return { status: "expired", quoteId: row.id, companyId: row.company_id };
  }
  return { status: "ok", quoteId: row.id, companyId: row.company_id, quoteStatus: row.status, expiresAt };
}

export function customerLink(appUrl: string, token: string) {
  return `${appUrl.replace(/\/$/, "")}/q/${token}`;
}

/** Fills the company's SMS template; guarantees the link is present even if the template dropped it. */
export function buildRequestSms(
  template: string,
  values: { customerName: string; companyName: string; link: string },
) {
  const firstName = values.customerName.trim().split(/\s+/)[0] ?? values.customerName;
  let body = fill(template, {
    customer_name: firstName,
    company_name: values.companyName,
    link: values.link,
  });
  if (!body.includes(values.link)) body = `${body.trim()} ${values.link}`;
  return body;
}
