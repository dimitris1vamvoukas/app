import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  BLUR_THRESHOLD,
  classifyPhotos,
  hammingDistance,
  laplacianVariance,
  perceptualHash,
} from "@/lib/images/quality";
import { photoMetrics, processPhoto } from "@/lib/images/process";

const fixture = (name: string) => readFile(`tests/fixtures/photos/${name}`);

describe("laplacian variance", () => {
  it("is zero for a flat image and high for a checkerboard", () => {
    const flat = new Uint8Array(100).fill(128);
    expect(laplacianVariance(flat, 10, 10)).toBe(0);
    const checker = Uint8Array.from({ length: 100 }, (_, i) =>
      ((i % 10) + Math.floor(i / 10)) % 2 ? 255 : 0,
    );
    expect(laplacianVariance(checker, 10, 10)).toBeGreaterThan(10000);
  });

  it("flags the blurred fixture and passes the sharp ones", async () => {
    const sharpScore = (await photoMetrics(await fixture("room-1.jpg"))).blurScore;
    const blurScore = (await photoMetrics(await fixture("blurry.jpg"))).blurScore;
    expect(sharpScore).toBeGreaterThan(BLUR_THRESHOLD);
    expect(blurScore).toBeLessThan(BLUR_THRESHOLD);
  });
});

describe("perceptual hash", () => {
  it("near-duplicates are close, different scenes are far", async () => {
    const a = (await photoMetrics(await fixture("room-1.jpg"))).phash;
    const dup = (await photoMetrics(await fixture("duplicate-of-1.jpg"))).phash;
    const other = (await photoMetrics(await fixture("room-2.jpg"))).phash;
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(hammingDistance(a, dup)).toBeLessThanOrEqual(6);
    expect(hammingDistance(a, other)).toBeGreaterThan(12);
  });

  it("rejects a buffer of the wrong size", () => {
    expect(() => perceptualHash(new Uint8Array(10))).toThrow();
  });
});

describe("classifyPhotos", () => {
  it("drops blurry photos and duplicates, keeping the sharpest of a duplicate pair", () => {
    const v = classifyPhotos([
      { id: "a", blurScore: 200, phash: "ffff0000ffff0000" },
      { id: "b", blurScore: 300, phash: "ffff0000ffff0001" }, // duplicate of a, sharper
      { id: "c", blurScore: 5, phash: "0000ffff0000ffff" }, // blurry
      { id: "d", blurScore: 150, phash: "0f0f0f0f0f0f0f0f" },
    ]);
    expect(v).toEqual([
      { id: "a", status: "duplicate", duplicateOf: "b" },
      { id: "b", status: "ok" },
      { id: "c", status: "blurry" },
      { id: "d", status: "ok" },
    ]);
  });

  it("keeps the sharpest photo when every photo is blurry", () => {
    const v = classifyPhotos([
      { id: "a", blurScore: 3, phash: "ffff0000ffff0000" },
      { id: "b", blurScore: 9, phash: "0000ffff0000ffff" },
    ]);
    expect(v.find((x) => x.id === "b")?.status).toBe("ok");
    expect(v.find((x) => x.id === "a")?.status).toBe("blurry");
  });
});

describe("processPhoto", () => {
  it("re-encodes to JPEG, strips metadata and caps size", async () => {
    const big = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: "#888" } })
      .withMetadata({ exif: { IFD0: { Copyright: "secret-gps-owner" } } })
      .png()
      .toBuffer();
    const out = await processPhoto(big);
    expect(out).not.toBeNull();
    const meta = await sharp(out!.jpeg).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width!, meta.height!)).toBe(2048);
    expect(meta.exif).toBeUndefined();
  });

  it("rejects non-images and unsupported formats", async () => {
    expect(await processPhoto(await fixture("not-an-image.jpg"))).toBeNull();
    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#000" } })
      .gif()
      .toBuffer();
    expect(await processPhoto(gif)).toBeNull();
    expect(await processPhoto(Buffer.alloc(0))).toBeNull();
  });
});
