import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { db } from "@/lib/db";
import { env, isSupabaseConfigured } from "@/lib/env";
import { hashPassword, verifyPassword } from "./password";
import { clearSessionCookie, createSessionCookie, readSessionUserId } from "./session";

export interface AuthProvider {
  readonly kind: "supabase" | "local";
  /** Returns the new user id, or an error code. */
  signUp(email: string, password: string): Promise<{ userId: string } | { error: "email_taken" | "failed" }>;
  signIn(email: string, password: string): Promise<{ userId: string } | null>;
  signOut(): Promise<void>;
  currentUserId(): Promise<string | null>;
}

/** Local provider: scrypt-hashed passwords in auth.users (PGlite shim) + signed httpOnly cookie. */
const localAuth: AuthProvider = {
  kind: "local",
  async signUp(email, password) {
    const database = await db();
    const hash = await hashPassword(password);
    const rows = await database.asSystem((tx) =>
      tx.query<{ id: string }>(
        "insert into auth.users (email, encrypted_password) values ($1, $2) on conflict (email) do nothing returning id",
        [email, hash],
      ),
    );
    if (!rows[0]) return { error: "email_taken" };
    await createSessionCookie(rows[0].id);
    return { userId: rows[0].id };
  },
  async signIn(email, password) {
    const database = await db();
    const [row] = await database.asSystem((tx) =>
      tx.query<{ id: string; encrypted_password: string | null }>(
        "select id, encrypted_password from auth.users where email = $1",
        [email],
      ),
    );
    // Always run a hash comparison so response time doesn't reveal whether the email exists.
    const ok = await verifyPassword(password, row?.encrypted_password ?? (await dummyHash()));
    if (!row || !ok) return null;
    await createSessionCookie(row.id);
    return { userId: row.id };
  },
  async signOut() {
    await clearSessionCookie();
  },
  currentUserId: readSessionUserId,
};

let dummy: Promise<string> | undefined;
function dummyHash() {
  dummy ??= hashPassword("not-a-real-password-just-timing");
  return dummy;
}

async function supabaseServer() {
  const jar = await cookies();
  const e = env();
  return createServerClient(e.NEXT_PUBLIC_SUPABASE_URL!, e.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try {
          for (const c of list) jar.set(c.name, c.value, c.options);
        } catch {
          // Called from a Server Component: cookies are read-only there; proxy refreshes them.
        }
      },
    },
  });
}

/** Supabase Auth provider (email + password). */
const supabaseAuth: AuthProvider = {
  kind: "supabase",
  async signUp(email, password) {
    const sb = await supabaseServer();
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) return { error: /registered|exists/i.test(error.message) ? "email_taken" : "failed" };
    if (!data.user) return { error: "failed" };
    return { userId: data.user.id };
  },
  async signIn(email, password) {
    const sb = await supabaseServer();
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error || !data.user) return null;
    return { userId: data.user.id };
  },
  async signOut() {
    const sb = await supabaseServer();
    await sb.auth.signOut();
  },
  async currentUserId() {
    const sb = await supabaseServer();
    const { data } = await sb.auth.getUser();
    return data.user?.id ?? null;
  },
};

export function auth(): AuthProvider {
  return isSupabaseConfigured() ? supabaseAuth : localAuth;
}
