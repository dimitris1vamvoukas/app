import { serve } from "inngest/next";
import { inngest } from "@/lib/jobs/inngest";
import { handlers } from "@/lib/jobs/handlers";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { purgeExpiredMedia } from "@/lib/retention/purge";

export const maxDuration = 300;

const roomDetect = inngest.createFunction(
  {
    id: "room-detect",
    retries: 3,
    triggers: [{ event: "quote/room.detect" }],
    // A newer upload for the same room supersedes a queued run.
    debounce: { key: "event.data.roomId", period: "20s" },
  },
  async ({ event, step }) => {
    const data = event.data as { quoteId: string; roomId: string };
    await step.run("detect-room", () => handlers["quote/room.detect"](data));
  },
);

const quoteSubmitted = inngest.createFunction(
  { id: "quote-analysis", retries: 3, triggers: [{ event: "quote/submitted" }] },
  async ({ event, step }) => {
    const data = event.data as { quoteId: string };
    await step.run("analyse-quote", () => handlers["quote/submitted"](data));
  },
);

const dailyPurge = inngest.createFunction(
  { id: "daily-retention-purge", retries: 2, triggers: [{ cron: "TZ=Australia/Sydney 0 3 * * *" }] },
  async ({ step }) => {
    return step.run("purge", async () => purgeExpiredMedia({ db: await db(), storage: storage() }));
  },
);

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [roomDetect, quoteSubmitted, dailyPurge],
});
