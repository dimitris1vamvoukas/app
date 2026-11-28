export const AUDIO_MAX_BYTES = 6 * 1024 * 1024;
export const AUDIO_MAX_SECONDS = 120;

/** Identifies supported audio containers by magic bytes (never trust the client's MIME type). */
export function sniffAudio(buf: Buffer): { contentType: string; ext: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3)
    return { contentType: "audio/webm", ext: "webm" };
  if (buf.subarray(0, 4).toString("latin1") === "OggS") return { contentType: "audio/ogg", ext: "ogg" };
  if (buf.subarray(4, 8).toString("latin1") === "ftyp") return { contentType: "audio/mp4", ext: "m4a" };
  return null;
}
