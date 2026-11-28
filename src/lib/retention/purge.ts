import type { Database } from "@/lib/db/database";
import type { StorageProvider } from "@/lib/storage";
import { effectivePlan, PLAN_FEATURES, type PlanId } from "@/lib/billing/plans";

export interface PurgeResult {
  photosDeleted: number;
  audioDeleted: number;
  quotesExpired: number;
}

const BATCH = 500;

/**
 * Daily retention job:
 *  - deletes photo files (and voice notes) older than the company's plan allows (Basic/trial/no plan 30 days,
 *    Pro 1 year, Enterprise 3 years), counted from submission (or creation if never submitted). Photo rows are kept
 *    with status 'deleted' so the quote history stays consistent; the image itself is gone;
 *  - marks unanswered photo links past their expiry as 'expired'.
 */
export async function purgeExpiredMedia(
  deps: { db: Database; storage: Pick<StorageProvider, "remove"> },
  now = new Date(),
): Promise<PurgeResult> {
  const result: PurgeResult = { photosDeleted: 0, audioDeleted: 0, quotesExpired: 0 };
  const companies = await deps.db.asSystem((tx) =>
    tx.query<{ id: string; plan: PlanId; subscription_status: string; trial_ends_at: Date }>(
      "select id, plan, subscription_status, trial_ends_at from public.companies",
    ),
  );
  for (const c of companies) {
    const plan = effectivePlan(
      { plan: c.plan, subscriptionStatus: c.subscription_status, trialEndsAt: c.trial_ends_at },
      now,
    );
    const days = PLAN_FEATURES[plan].photoRetentionDays;
    const cutoff = new Date(now.getTime() - days * 86400_000);

    for (;;) {
      const photos = await deps.db.asSystem((tx) =>
        tx.query<{ id: string; storage_path: string }>(
          `select p.id, p.storage_path from public.photos p join public.quotes q on q.id = p.quote_id
            where p.company_id = $1 and p.status <> 'deleted' and coalesce(q.submitted_at, q.created_at) < $2
            limit ${BATCH}`,
          [c.id, cutoff],
        ),
      );
      if (!photos.length) break;
      await deps.storage.remove(photos.map((p) => p.storage_path));
      await deps.db.asSystem((tx) =>
        tx.query("update public.photos set status = 'deleted' where id = any($1::uuid[])", [
          photos.map((p) => p.id),
        ]),
      );
      result.photosDeleted += photos.length;
      if (photos.length < BATCH) break;
    }

    const audio = await deps.db.asSystem((tx) =>
      tx.query<{ id: string; storage_path: string }>(
        `select a.id, a.storage_path from public.audio_notes a join public.quotes q on q.id = a.quote_id
          where a.company_id = $1 and coalesce(q.submitted_at, q.created_at) < $2`,
        [c.id, cutoff],
      ),
    );
    if (audio.length) {
      await deps.storage.remove(audio.map((a) => a.storage_path));
      // The transcript is kept (it's part of the quote record); only the recording is deleted.
      await deps.db.asSystem((tx) =>
        tx.query("delete from public.audio_notes where id = any($1::uuid[])", [audio.map((a) => a.id)]),
      );
      result.audioDeleted += audio.length;
    }
  }

  const expired = await deps.db.asSystem((tx) =>
    tx.query(
      "update public.quotes set status = 'expired' where status = 'awaiting_customer' and token_expires_at < $1 returning id",
      [now],
    ),
  );
  result.quotesExpired = expired.length;
  return result;
}
