import "server-only";
import sharp from "sharp";

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);

/** Validates by decoding (not by the client-declared MIME type) and re-encodes to a clean 512px PNG. */
export async function processLogo(input: Buffer): Promise<Buffer | null> {
  if (input.length === 0 || input.length > LOGO_MAX_BYTES) return null;
  try {
    const meta = await sharp(input, { limitInputPixels: 40_000_000 }).metadata();
    if (!meta.format || !ALLOWED_FORMATS.has(meta.format)) return null;
    return await sharp(input, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(512, 512, { fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}
