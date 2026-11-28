import type { Driver, Queryable } from "./types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every query runs inside a transaction with an explicit security context:
 *  - asUser: role `authenticated` + JWT sub claim → RLS limits rows to the user's companies.
 *  - asCustomer: role `anon` + quote_id claim → RLS limits rows to one quote (no customer accounts).
 *  - asSystem: connection role (bypasses RLS). Only for trusted server code (jobs, webhooks, sign-up).
 */
export class Database {
  constructor(readonly driver: Driver) {}

  asSystem<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return this.driver.transaction(fn);
  }

  asUser<T>(userId: string, fn: (tx: Queryable) => Promise<T>): Promise<T> {
    if (!UUID.test(userId)) throw new Error("invalid user id");
    return this.withClaims("authenticated", { sub: userId, role: "authenticated" }, fn);
  }

  asCustomer<T>(quoteId: string, fn: (tx: Queryable) => Promise<T>): Promise<T> {
    if (!UUID.test(quoteId)) throw new Error("invalid quote id");
    return this.withClaims("anon", { role: "anon", quote_id: quoteId }, fn);
  }

  private withClaims<T>(
    role: "authenticated" | "anon",
    claims: Record<string, string>,
    fn: (tx: Queryable) => Promise<T>,
  ): Promise<T> {
    return this.driver.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
      // role is a fixed literal from the union type above, never user input
      await tx.query(`set local role ${role}`);
      return fn(tx);
    });
  }

  close() {
    return this.driver.close();
  }
}
