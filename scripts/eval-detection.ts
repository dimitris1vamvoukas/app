/**
 * Detection evaluation: runs each vision provider over a folder of room photos and compares the result with the
 * real inventory (truth.json).
 *
 * Usage:
 *   npm run eval:detection                                   # example case, every provider with a key + mock
 *   npm run eval:detection -- eval/my-house --providers claude,gemini
 *   npm run eval:detection -- eval/my-house --providers mock --json
 *
 * Case folder:
 *   truth.json  { "name": "...", "rooms": [{ "name": "Living room", "dir": "living-room",
 *                 "items": [{ "key": "sofa_3_seater", "quantity": 1 }, ...] }] }
 *   <dir>/*.jpg photos of each room (as the customer would take them)
 *
 * Reports per provider: matched items, missing, invented, precision/recall, m³ error vs truth (and whether the
 * truth falls inside the predicted range), cost (USD) and wall-clock time per quote.
 * Keys are read from the environment (.env.local). Providers without a key are skipped; mock always runs.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { detectRoom } from "../src/lib/ai/detect";
import { claudeProvider } from "../src/lib/ai/providers/claude";
import { geminiProvider } from "../src/lib/ai/providers/gemini";
import { mockProvider } from "../src/lib/ai/providers/mock";
import type { VisionProvider } from "../src/lib/ai/types";
import { classifyPhotos } from "../src/lib/images/quality";
import { photoMetrics, processPhoto } from "../src/lib/images/process";
import { DEFAULT_VOLUME_TABLE } from "../src/lib/volume/defaults";
import { computeVolume, type InventoryItem, type VolumeEntry } from "../src/lib/volume/calc";

const truthSchema = z.object({
  name: z.string(),
  rooms: z
    .array(
      z.object({
        name: z.string().min(1),
        dir: z.string().regex(/^[\w.-]+$/),
        items: z.array(z.object({ key: z.string(), quantity: z.number().int().min(1) })),
      }),
    )
    .min(1),
});
type Truth = z.infer<typeof truthSchema>;

const table: VolumeEntry[] = DEFAULT_VOLUME_TABLE.map((v) => ({
  key: v.key,
  label: v.label,
  volumeM3: v.volumeM3,
  variance: v.variance ?? 0.15,
  extraMinutes: v.extraMinutes ?? 0,
}));
const catalog = table.map((t) => ({ key: t.key, label: t.label }));
const labelOf = (key: string) => table.find((t) => t.key === key)?.label ?? key;

export interface RoomScore {
  room: string;
  matched: number;
  missing: { key: string; count: number }[];
  invented: { key: string; count: number }[];
  truthCount: number;
  predictedCount: number;
}

/** Count-based matching per catalog key: matched = min(predicted, truth). */
export function scoreRoom(
  room: string,
  truth: { key: string; quantity: number }[],
  predicted: { key: string; quantity: number }[],
): RoomScore {
  const t = new Map<string, number>();
  const p = new Map<string, number>();
  for (const i of truth) t.set(i.key, (t.get(i.key) ?? 0) + i.quantity);
  for (const i of predicted) p.set(i.key, (p.get(i.key) ?? 0) + i.quantity);
  let matched = 0;
  const missing: RoomScore["missing"] = [];
  const invented: RoomScore["invented"] = [];
  for (const key of new Set([...t.keys(), ...p.keys()])) {
    const tc = t.get(key) ?? 0;
    const pc = p.get(key) ?? 0;
    matched += Math.min(tc, pc);
    if (tc > pc) missing.push({ key, count: tc - pc });
    if (pc > tc) invented.push({ key, count: pc - tc });
  }
  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  return { room, matched, missing, invented, truthCount: sum(t), predictedCount: sum(p) };
}

function toInventory(
  room: string,
  items: { key: string; quantity: number }[],
  confidence: number | null,
): InventoryItem[] {
  return items.map((i) => ({
    roomName: room,
    key: i.key,
    label: labelOf(i.key),
    quantity: i.quantity,
    confidence,
    staying: false,
  }));
}

async function loadRoomImages(caseDir: string, dir: string) {
  const folder = path.join(caseDir, dir);
  const files = (await readdir(folder)).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
  const photos = [];
  for (const f of files) {
    const processed = await processPhoto(await readFile(path.join(folder, f)));
    if (!processed) {
      console.warn(`  skipped ${dir}/${f}: not a usable image`);
      continue;
    }
    const m = await photoMetrics(processed.jpeg);
    photos.push({ id: f, jpeg: processed.jpeg, blurScore: m.blurScore, phash: m.phash });
  }
  // Same quality filter as production (blurry / duplicate photos are not sent).
  const verdicts = classifyPhotos(photos);
  const dropped = verdicts.filter((v) => v.status !== "ok").map((v) => `${v.id} (${v.status})`);
  return { images: photos.filter((p) => verdicts.find((v) => v.id === p.id)?.status === "ok"), dropped };
}

export interface ProviderReport {
  provider: string;
  model: string;
  rooms: RoomScore[];
  matched: number;
  missing: number;
  invented: number;
  precision: number;
  recall: number;
  f1: number;
  truthM3: number;
  predictedM3: number;
  rangeM3: [number, number];
  m3Error: number;
  m3ErrorPct: number;
  truthInRange: boolean;
  costUsd: number;
  seconds: number;
  errors: string[];
}

async function evaluate(provider: VisionProvider, caseDir: string, truth: Truth): Promise<ProviderReport> {
  const started = Date.now();
  const rooms: RoomScore[] = [];
  const predictedInventory: InventoryItem[] = [];
  const truthInventory: InventoryItem[] = [];
  const errors: string[] = [];
  let costUsd = 0;
  for (const room of truth.rooms) {
    truthInventory.push(...toInventory(room.name, room.items, null));
    const { images, dropped } = await loadRoomImages(caseDir, room.dir);
    if (dropped.length) console.log(`  [${provider.name}] ${room.name}: filtered ${dropped.join(", ")}`);
    try {
      const res = await detectRoom(provider, { roomName: room.name, images, catalog });
      costUsd += res.calls.reduce((s, c) => s + c.costUsd, 0);
      errors.push(...res.warnings.map((w) => `${room.name}: ${w}`));
      const predicted = res.items.map((i) => ({ key: i.key, quantity: i.quantity }));
      rooms.push(scoreRoom(room.name, room.items, predicted));
      predictedInventory.push(
        ...res.items.map((i) => ({
          roomName: room.name,
          key: i.key,
          label: i.label,
          quantity: i.quantity,
          confidence: i.confidence,
          staying: false,
        })),
      );
    } catch (err) {
      errors.push(`${room.name}: ${err instanceof Error ? err.message : String(err)}`);
      rooms.push(scoreRoom(room.name, room.items, []));
    }
  }
  const tv = computeVolume({ items: truthInventory, table });
  const pv = computeVolume({ items: predictedInventory, table });
  const matched = rooms.reduce((s, r) => s + r.matched, 0);
  const truthCount = rooms.reduce((s, r) => s + r.truthCount, 0);
  const predictedCount = rooms.reduce((s, r) => s + r.predictedCount, 0);
  const precision = predictedCount ? matched / predictedCount : 0;
  const recall = truthCount ? matched / truthCount : 0;
  return {
    provider: provider.name,
    model: provider.model,
    rooms,
    matched,
    missing: truthCount - matched,
    invented: predictedCount - matched,
    precision,
    recall,
    f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
    truthM3: tv.expectedM3,
    predictedM3: pv.expectedM3,
    rangeM3: [pv.minM3, pv.maxM3],
    m3Error: Math.round((pv.expectedM3 - tv.expectedM3) * 10) / 10,
    m3ErrorPct: tv.expectedM3 ? Math.round(((pv.expectedM3 - tv.expectedM3) / tv.expectedM3) * 1000) / 10 : 0,
    truthInRange: tv.expectedM3 >= pv.minM3 && tv.expectedM3 <= pv.maxM3,
    costUsd,
    seconds: (Date.now() - started) / 1000,
    errors,
  };
}

export async function runEval(caseDir: string, providers: VisionProvider[]) {
  const truth = truthSchema.parse(JSON.parse(await readFile(path.join(caseDir, "truth.json"), "utf8")));
  const reports: ProviderReport[] = [];
  for (const p of providers) {
    console.log(`running ${p.name} (${p.model})…`);
    reports.push(await evaluate(p, caseDir, truth));
  }
  return { truth, reports };
}

function providersFrom(list: string[]): VisionProvider[] {
  const out: VisionProvider[] = [];
  for (const name of list) {
    if (name === "mock") out.push(mockProvider());
    else if (name === "claude") {
      const key = process.env.ANTHROPIC_API_KEY;
      if (key)
        out.push(claudeProvider({ apiKey: key, model: process.env.ANTHROPIC_MODEL || "claude-opus-5-5" }));
      else console.log("skipping claude: ANTHROPIC_API_KEY not set");
    } else if (name === "gemini") {
      const key = process.env.GEMINI_API_KEY;
      if (key) out.push(geminiProvider({ apiKey: key, model: process.env.GEMINI_MODEL || "gemini-2.5-pro" }));
      else console.log("skipping gemini: GEMINI_API_KEY not set");
    } else throw new Error(`unknown provider: ${name}`);
  }
  return out;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

function printReport(truth: Truth, reports: ProviderReport[]) {
  console.log(`\nCase: ${truth.name} (${truth.rooms.length} rooms)\n`);
  const header = [
    "provider",
    "model",
    "matched",
    "missing",
    "invented",
    "precision",
    "recall",
    "F1",
    "m³ pred (range)",
    "m³ truth",
    "m³ err",
    "in range",
    "cost/quote",
    "time/quote",
  ];
  const rows = reports.map((r) => [
    r.provider,
    r.model,
    String(r.matched),
    String(r.missing),
    String(r.invented),
    pct(r.precision),
    pct(r.recall),
    pct(r.f1),
    `${r.predictedM3} (${r.rangeM3[0]}–${r.rangeM3[1]})`,
    String(r.truthM3),
    `${r.m3Error >= 0 ? "+" : ""}${r.m3Error} (${r.m3ErrorPct}%)`,
    r.truthInRange ? "yes" : "NO",
    `$${r.costUsd.toFixed(4)}`,
    `${r.seconds.toFixed(1)} s`,
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i]!.length)));
  const fmt = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i]!)).join("  ");
  console.log(fmt(header));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const row of rows) console.log(fmt(row));
  for (const r of reports) {
    console.log(`\n${r.provider} details:`);
    for (const room of r.rooms) {
      const miss = room.missing.map((m) => `${m.count}× ${labelOf(m.key)}`).join(", ") || "—";
      const inv = room.invented.map((m) => `${m.count}× ${labelOf(m.key)}`).join(", ") || "—";
      console.log(
        `  ${room.room}: matched ${room.matched}/${room.truthCount} | missing: ${miss} | invented: ${inv}`,
      );
    }
    for (const e of r.errors) console.log(`  ! ${e}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const pIdx = args.indexOf("--providers");
  const positional = args.filter((a, i) => !a.startsWith("--") && !(pIdx >= 0 && i === pIdx + 1));
  const caseDir = path.resolve(positional[0] ?? "eval/example-house");
  const names = pIdx >= 0 ? (args[pIdx + 1] ?? "").split(",").filter(Boolean) : ["claude", "gemini", "mock"];
  const providers = providersFrom(names);
  if (!providers.length) throw new Error("no providers to run");
  const { truth, reports } = await runEval(caseDir, providers);
  if (args.includes("--json")) {
    console.log(JSON.stringify(reports, null, 2));
  } else {
    printReport(truth, reports);
  }
  const out = path.join(caseDir, `results-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  await writeFile(out, JSON.stringify({ case: truth.name, reports }, null, 2));
  console.log(`\nSaved ${path.relative(process.cwd(), out)}`);
}

if (process.argv[1]?.endsWith("eval-detection.ts")) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
