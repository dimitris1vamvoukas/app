import type { Database } from "../src/lib/db/database";
import { createCompanyWithOwner } from "../src/lib/server/companies";
import { hashPassword } from "../src/lib/auth/password";
import { hashToken } from "../src/lib/tokens";

/** Demo data. Two tenants so isolation is always exercised. Tokens below are for local demo only. */
export const SEED = {
  companyA: {
    name: "Harbour City Removals",
    email: "owner@harbourcity.example",
    password: "demo-password-123",
  },
  companyB: { name: "Bayside Movers", email: "owner@baysidemovers.example", password: "demo-password-456" },
  quoteTokenA: "seedtokenAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  quoteTokenB: "seedtokenBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
} as const;

export interface SeedIds {
  userA: string;
  userB: string;
  companyA: string;
  companyB: string;
  quoteA: string;
  quoteB: string;
  roomA: string;
  roomB: string;
}

export async function seed(db: Database): Promise<SeedIds> {
  return db.asSystem(async (tx) => {
    const existing = await tx.query<{ id: string }>("select id from auth.users where email = $1", [
      SEED.companyA.email,
    ]);
    if (existing.length) throw new Error("database already seeded");

    async function tenant(
      c: { name: string; email: string; password: string },
      token: string,
      suburb: string,
    ) {
      const [user] = await tx.query<{ id: string }>(
        "insert into auth.users (email, encrypted_password) values ($1, $2) returning id",
        [c.email, await hashPassword(c.password)],
      );
      if (!user) throw new Error("user insert failed");
      const companyId = await createCompanyWithOwner(tx, { name: c.name, userId: user.id, email: c.email });
      const [quote] = await tx.query<{ id: string }>(
        `insert into public.quotes (company_id, reference, customer_name, customer_phone, token_hash, token_expires_at,
           origin, destination, move_date)
         values ($1, $2, $3, $4, $5, now() + interval '14 days', $6::jsonb, $7::jsonb, current_date + 21)
         returning id`,
        [
          companyId,
          "Q-1001",
          "Jordan Smith",
          "+61412345678",
          hashToken(token),
          JSON.stringify({ address: `12 Example St, ${suburb}` }),
          JSON.stringify({ address: `48 Sample Rd, ${suburb}` }),
        ],
      );
      if (!quote) throw new Error("quote insert failed");
      const [room] = await tx.query<{ id: string }>(
        "insert into public.rooms (quote_id, company_id, name, position) values ($1, $2, 'Living room', 0) returning id",
        [quote.id, companyId],
      );
      await tx.query(
        `insert into public.items (room_id, quote_id, company_id, volume_key, label, quantity, confidence, source)
         values ($1, $2, $3, 'sofa_3_seater', 'Sofa (3 seater)', 1, 0.95, 'ai')`,
        [room!.id, quote.id, companyId],
      );
      return { userId: user.id, companyId, quoteId: quote.id, roomId: room!.id };
    }

    const a = await tenant(SEED.companyA, SEED.quoteTokenA, "Parramatta NSW 2150");
    const b = await tenant(SEED.companyB, SEED.quoteTokenB, "St Kilda VIC 3182");
    return {
      userA: a.userId,
      userB: b.userId,
      companyA: a.companyId,
      companyB: b.companyId,
      quoteA: a.quoteId,
      quoteB: b.quoteId,
      roomA: a.roomId,
      roomB: b.roomId,
    };
  });
}
