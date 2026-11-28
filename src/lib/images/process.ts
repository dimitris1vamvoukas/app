import "server-only";
import sharp from "sharp";
import { laplacianVariance, perceptualHash } from "./quality";

export const PHOTO_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const PHOTO_MAX_EDGE = 2048;
export const PHOTOS_PER_ROOM = 15;
export const PHOTOS_PER_QUOTE = 150;
const ALLOWED = new Set(["jpeg", "png", "webp"]);
const PIXEL_LIMIT = 60_000_000;

export interface ProcessedPhoto {
  jpeg: Buffer;
  width: number;
  height: number;
  blurScore: number;
  phash: string;
}

/**
 * Decodes (rejecting anything that isn't a real JPEG/PNG/WebP), applies EXIF rotation, strips ALL metadata
 * (GPS etc.), resizes to ≤ 2048px and re-encodes as JPEG. Also computes blur score and perceptual hash.
 */
export async function processPhoto(input: Buffer): Promise<ProcessedPhoto | null> {
  if (input.length === 0 || input.length > PHOTO_MAX_UPLOAD_BYTES) return null;
  try {
    const meta = await sharp(input, { limitInputPixels: PIXEL_LIMIT }).metadata();
    if (!meta.format || !ALLOWED.has(meta.format)) return null;
    const { data: jpeg, info } = await sharp(input, { limitInputPixels: PIXEL_LIMIT })
      .rotate()
      .resize(PHOTO_MAX_EDGE, PHOTO_MAX_EDGE, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const metrics = await photoMetrics(jpeg);
    return { jpeg, width: info.width, height: info.height, ...metrics };
  } catch {
    return null;
  }
}

export async function photoMetrics(image: Buffer): Promise<{ blurScore: number; phash: string }> {
  const { data, info } = await sharp(image)
    .resize(512, 512, { fit: "inside" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const blurScore = laplacianVariance(data, info.width, info.height);
  const small = await sharp(image).resize(32, 32, { fit: "fill" }).grayscale().raw().toBuffer();
  return { blurScore, phash: perceptualHash(small) };
}
