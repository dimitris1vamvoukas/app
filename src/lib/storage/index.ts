import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { appSecret, env, isSupabaseConfigured } from "@/lib/env";
import { hmac, safeEqual } from "@/lib/tokens";

/** Private object storage. Files are never public: they are served through short-lived signed URLs. */
export interface StorageProvider {
  readonly kind: "supabase" | "local";
  put(objectPath: string, data: Buffer, contentType: string): Promise<void>;
  get(objectPath: string): Promise<Buffer | null>;
  signedUrl(objectPath: string, expiresInSeconds?: number): Promise<string>;
  remove(objectPaths: string[]): Promise<void>;
}

export const DEFAULT_URL_TTL_SECONDS = 15 * 60;
const SAFE_PATH = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,250}$/;

export function assertSafePath(p: string) {
  if (!SAFE_PATH.test(p) || p.includes("..") || p.includes("//")) throw new Error("unsafe storage path");
}

// ---- Local disk (tests / dev without keys) ----------------------------------------------------------------
function localRoot() {
  return path.resolve(/* turbopackIgnore: true */ env().LOCAL_STORAGE_DIR ?? ".data/storage");
}

export function signLocalPath(objectPath: string, exp: number) {
  return hmac(appSecret(), `file:${objectPath}:${exp}`);
}

export function verifyLocalSignature(objectPath: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  return safeEqual(signLocalPath(objectPath, exp), sig);
}

const localStorage: StorageProvider = {
  kind: "local",
  async put(objectPath, data) {
    assertSafePath(objectPath);
    const file = path.join(localRoot(), objectPath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
  },
  async get(objectPath) {
    assertSafePath(objectPath);
    try {
      return await readFile(path.join(localRoot(), objectPath));
    } catch {
      return null;
    }
  },
  async signedUrl(objectPath, expiresIn = DEFAULT_URL_TTL_SECONDS) {
    assertSafePath(objectPath);
    const exp = Math.floor(Date.now() / 1000) + expiresIn;
    const sig = signLocalPath(objectPath, exp);
    return `/api/files/${objectPath}?exp=${exp}&sig=${sig}`;
  },
  async remove(objectPaths) {
    for (const p of objectPaths) {
      assertSafePath(p);
      await rm(path.join(localRoot(), p), { force: true });
    }
  },
};

// ---- Supabase Storage (private bucket) -------------------------------------------------------------------
function supabaseAdmin() {
  const e = env();
  return createClient(e.NEXT_PUBLIC_SUPABASE_URL!, e.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const supabaseStorage: StorageProvider = {
  kind: "supabase",
  async put(objectPath, data, contentType) {
    assertSafePath(objectPath);
    const { error } = await supabaseAdmin()
      .storage.from(env().SUPABASE_STORAGE_BUCKET)
      .upload(objectPath, data, { contentType, upsert: true });
    if (error) throw new Error(`storage upload failed: ${error.message}`);
  },
  async get(objectPath) {
    assertSafePath(objectPath);
    const { data, error } = await supabaseAdmin()
      .storage.from(env().SUPABASE_STORAGE_BUCKET)
      .download(objectPath);
    if (error || !data) return null;
    return Buffer.from(await data.arrayBuffer());
  },
  async signedUrl(objectPath, expiresIn = DEFAULT_URL_TTL_SECONDS) {
    assertSafePath(objectPath);
    const { data, error } = await supabaseAdmin()
      .storage.from(env().SUPABASE_STORAGE_BUCKET)
      .createSignedUrl(objectPath, expiresIn);
    if (error || !data) throw new Error("could not sign url");
    return data.signedUrl;
  },
  async remove(objectPaths) {
    if (!objectPaths.length) return;
    objectPaths.forEach(assertSafePath);
    const { error } = await supabaseAdmin().storage.from(env().SUPABASE_STORAGE_BUCKET).remove(objectPaths);
    if (error) throw new Error(`storage remove failed: ${error.message}`);
  },
};

export function storage(): StorageProvider {
  if (isSupabaseConfigured()) return supabaseStorage;
  if (process.env.VERCEL)
    throw new Error("Supabase Storage keys are required on Vercel (local disk is not persistent)");
  return localStorage;
}
