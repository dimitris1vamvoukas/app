import "server-only";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { visionProvider } from "@/lib/ai";
import { transcription } from "@/lib/services/transcription";
import { routes } from "@/lib/services/routes";
import { analyseQuote } from "./analyse-quote";
import { buildEstimate } from "./estimate";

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
    },
    quoteId,
  );
}
