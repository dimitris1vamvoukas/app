import "server-only";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { visionProvider } from "@/lib/ai";
import { transcription } from "@/lib/services/transcription";
import { analyseQuote } from "./analyse-quote";

/** Entry point used by the job runner / Inngest after a customer submits. */
export async function runQuoteAnalysis(quoteId: string) {
  await analyseQuote(
    { db: await db(), storage: storage(), provider: visionProvider(), transcription: transcription() },
    quoteId,
  );
}
