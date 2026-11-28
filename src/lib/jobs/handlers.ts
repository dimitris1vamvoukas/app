import "server-only";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { visionProvider } from "@/lib/ai";
import { runRoomDetection } from "@/lib/analysis/room-detection";

export type JobEvent =
  | { name: "quote/room.detect"; data: { quoteId: string; roomId: string } }
  | { name: "quote/submitted"; data: { quoteId: string } };

type Handlers = { [E in JobEvent as E["name"]]: (data: E["data"]) => Promise<void> };

export const handlers: Handlers = {
  async "quote/room.detect"({ quoteId, roomId }) {
    await runRoomDetection(
      { db: await db(), storage: storage(), provider: visionProvider() },
      quoteId,
      roomId,
    );
  },
  async "quote/submitted"({ quoteId }) {
    const { runQuoteAnalysis } = await import("@/lib/analysis/quote-analysis");
    await runQuoteAnalysis(quoteId);
  },
};
