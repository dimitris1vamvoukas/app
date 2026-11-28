import "server-only";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { visionProvider } from "@/lib/ai";
import { transcription } from "@/lib/services/transcription";
import { routes } from "@/lib/services/routes";
import { analyseQuote } from "./analyse-quote";
import { buildEstimate } from "./estimate";
import { env } from "@/lib/env";
import { sms } from "@/lib/services/sms";
import { email } from "@/lib/services/email";
import { notifyCompanyNewQuote } from "@/lib/server/notify";

/** Entry point used by the job runner / Inngest after a customer submits. */
export async function runQuoteAnalysis(quoteId: string) {
  const database = await db();
  await analyseQuote(
    {
      db: database,
      storage: storage(),
      provider: visionProvider(),
      transcription: transcription(),
      estimate: (id, analysis) => buildEstimate({ db: database, routes: routes() }, id, analysis),
      onReady: async (id) => {
        await notifyCompanyNewQuote({ db: database, sms: sms(), email: email(), appUrl: env().APP_URL }, id);
      },
    },
    quoteId,
  );
}
