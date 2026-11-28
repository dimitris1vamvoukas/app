import "server-only";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { auth } from "./provider";

export interface MemberContext {
  userId: string;
  companyId: string;
  role: "owner" | "staff";
  email: string;
}

/** Current signed-in member, or null. Membership is read under RLS as the user. */
export async function getMember(): Promise<MemberContext | null> {
  const userId = await auth().currentUserId();
  if (!userId) return null;
  const database = await db();
  const [m] = await database.asUser(userId, (tx) =>
    tx.query<{ company_id: string; role: "owner" | "staff"; email: string }>(
      "select company_id, role, email from public.members where user_id = $1 order by created_at limit 1",
      [userId],
    ),
  );
  if (!m) return null;
  return { userId, companyId: m.company_id, role: m.role, email: m.email };
}

/** For pages and server actions that need a company member. Redirects to login otherwise. */
export async function requireMember(): Promise<MemberContext> {
  const member = await getMember();
  if (!member) redirect("/login");
  return member;
}
