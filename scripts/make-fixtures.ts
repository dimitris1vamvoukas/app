/**
 * Generates synthetic test photos (sharp "room-like" scenes, a blurred copy and a near-duplicate) used by unit
 * and e2e tests. Deterministic. Usage: npx tsx scripts/make-fixtures.ts
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Rectangles and lines on a gradient: lots of edges, like furniture in a room. */
export async function scene(seed: number, width = 1200, height = 900): Promise<Buffer> {
  const r = rng(seed);
  const shapes: string[] = [];
  for (let i = 0; i < 40; i++) {
    const x = Math.floor(r() * width);
    const y = Math.floor(r() * height);
    const w = 40 + Math.floor(r() * 300);
    const h = 40 + Math.floor(r() * 250);
    const c = `rgb(${Math.floor(r() * 255)},${Math.floor(r() * 255)},${Math.floor(r() * 255)})`;
    shapes.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" stroke="#222" stroke-width="3"/>`,
    );
  }
  for (let i = 0; i < 60; i++) {
    shapes.push(
      `<line x1="${r() * width}" y1="${r() * height}" x2="${r() * width}" y2="${r() * height}" stroke="#111" stroke-width="2"/>`,
    );
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8e2d6"/><stop offset="1" stop-color="#9c8f7a"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>${shapes.join("")}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer();
}

async function main() {
  const dir = path.resolve("tests/fixtures/photos");
  await mkdir(dir, { recursive: true });
  for (let i = 1; i <= 6; i++) await writeFile(path.join(dir, `room-${i}.jpg`), await scene(i));
  const base = await scene(1);
  await writeFile(path.join(dir, "blurry.jpg"), await sharp(base).blur(12).jpeg().toBuffer());
  // A blurry shot of a scene that isn't in any other photo (tests blur detection on its own).
  await writeFile(
    path.join(dir, "blurry-unique.jpg"),
    await sharp(await scene(7))
      .blur(12)
      .jpeg()
      .toBuffer(),
  );
  await writeFile(
    path.join(dir, "duplicate-of-1.jpg"),
    await sharp(base).resize(1100).modulate({ brightness: 1.05 }).jpeg({ quality: 70 }).toBuffer(),
  );
  await writeFile(path.join(dir, "not-an-image.jpg"), Buffer.from("<html><script>alert(1)</script></html>"));
  console.log("fixtures written to", dir);
}

if (process.argv[1]?.endsWith("make-fixtures.ts")) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
