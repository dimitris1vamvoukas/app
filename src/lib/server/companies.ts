import type { Queryable } from "@/lib/db/types";
import { DEFAULT_VOLUME_TABLE } from "@/lib/volume/defaults";

/** Creates a company, its owner membership, default settings and a copy of the default volume table.
 *  Must run in system context (the user has no membership yet, so RLS would block it). */
export async function createCompanyWithOwner(
  tx: Queryable,
  input: { name: string; userId: string; email: string },
): Promise<string> {
  const [company] = await tx.query<{ id: string }>(
    "insert into public.companies (name) values ($1) returning id",
    [input.name],
  );
  if (!company) throw new Error("company insert failed");
  await tx.query(
    "insert into public.members (company_id, user_id, email, role) values ($1, $2, $3, 'owner')",
    [company.id, input.userId, input.email],
  );
  await tx.query(
    "insert into public.settings (company_id, contact_email, notify_email) values ($1, $2, $2)",
    [company.id, input.email],
  );
  await insertDefaultVolumeTable(tx, company.id);
  return company.id;
}

export async function insertDefaultVolumeTable(tx: Queryable, companyId: string) {
  const values: unknown[] = [];
  const tuples = DEFAULT_VOLUME_TABLE.map((v, i) => {
    const o = i * 7;
    values.push(companyId, v.key, v.label, v.category, v.volumeM3, v.variance ?? 0.15, v.extraMinutes ?? 0);
    const ph = Array.from({ length: 7 }, (_, j) => "$" + String(o + j + 1));
    return "(" + ph.join(", ") + ")";
  });
  await tx.query(
    `insert into public.volume_table (company_id, key, label, category, volume_m3, variance, extra_minutes)
     values ${tuples.join(", ")} on conflict (company_id, key) do nothing`,
    values,
  );
}
