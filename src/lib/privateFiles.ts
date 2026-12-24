import crypto from "crypto";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import type { StoredFile } from "@/types";
import { accountsSpace } from "./accountsDb";
import { keyedHash } from "./serverKeys";
import { getSupabaseAdminClient } from "./workspaceDb";

/**
 * Files that squads hand in. They live in a private bucket that nobody can open directly.
 * A link is made for one person at a time and stops working after two minutes.
 */

const BUCKET = "squad-files";
export const LINK_SECONDS = 120;
/** Vercel accepts requests of up to 4.5 MB. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_FILES_PER_TEAM = 10;

/** Looks at the bytes. The name and the type that the browser sends prove nothing. */
export function realFileType(bytes: Uint8Array): StoredFile["type"] | null {
  const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  return null;
}

/** The stored name comes from us, so a crafted name can never reach the storage. */
const placeOf = (file: Pick<StoredFile, "id" | "eventId">) =>
  `${accountsSpace()}/${crypto.createHash("sha256").update(file.eventId).digest("hex").slice(0, 16)}/${file.id}`;

const localPlace = (file: Pick<StoredFile, "id" | "eventId">) =>
  path.join(os.tmpdir(), "eventkit-files", placeOf(file));

let isBucketReady = false;

export async function saveFile(file: StoredFile, bytes: Uint8Array): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) {
    await fs.mkdir(path.dirname(localPlace(file)), { recursive: true });
    await fs.writeFile(localPlace(file), bytes);
    return;
  }
  if (!isBucketReady) {
    const { data } = await client.storage.getBucket(BUCKET);
    if (data?.public) throw new Error("The file storage must be private.");
    if (!data) {
      const { error } = await client.storage.createBucket(BUCKET, {
        public: false,
        fileSizeLimit: MAX_FILE_BYTES,
        allowedMimeTypes: ["application/pdf", "image/png", "image/jpeg"],
      });
      if (error && !/exist/i.test(error.message)) throw new Error(error.message);
    }
    isBucketReady = true;
  }
  const { error } = await client.storage.from(BUCKET).upload(placeOf(file), bytes, { contentType: file.type });
  if (error) throw new Error(error.message);
}

export async function deleteFiles(files: StoredFile[]): Promise<void> {
  if (files.length === 0) return;
  const client = getSupabaseAdminClient();
  if (!client) await Promise.all(files.map((f) => fs.rm(localPlace(f), { force: true })));
  else {
    const { error } = await client.storage.from(BUCKET).remove(files.map(placeOf));
    if (error) throw new Error(error.message);
  }
}

const signLocal = (id: string, until: number) => keyedHash("files", `${id}|${until}`);

/** A link that opens the file for two minutes. */
export async function linkTo(file: StoredFile, now = Date.now()): Promise<string> {
  const client = getSupabaseAdminClient();
  if (!client) {
    const until = Math.floor(now / 1000) + LINK_SECONDS;
    return `/api/files?id=${encodeURIComponent(file.id)}&until=${until}&key=${signLocal(file.id, until)}`;
  }
  const { data, error } = await client.storage
    .from(BUCKET)
    .createSignedUrl(placeOf(file), LINK_SECONDS, { download: file.name });
  if (error || !data) throw new Error(error?.message || "No link");
  return data.signedUrl;
}

/** Without Supabase, this app hands out the file itself. */
export async function readLocalFile(file: StoredFile, until: number, key: string): Promise<Uint8Array | null> {
  const wanted = Buffer.from(signLocal(file.id, until));
  const given = Buffer.from(key);
  if (until * 1000 < Date.now() || wanted.length !== given.length || !crypto.timingSafeEqual(wanted, given)) return null;
  return fs.readFile(localPlace(file)).catch(() => null);
}
