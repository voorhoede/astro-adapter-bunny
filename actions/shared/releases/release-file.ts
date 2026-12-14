import type { StorageZoneResponse } from "../bunny/types/storagezone.ts";
import { uploadFile } from "../bunny/storage-zone.ts";

/**
 * Every release's storage zone holds this file at its root, outside the site's
 * base, with the release's name and nothing else: it is public, and the name
 * is already in the release's own hostname. A check reads it through a pull
 * zone to see which release answers.
 */
export const RELEASE_FILE = ".bunny/release.json";

export const uploadReleaseFile = async ({ storageZone, release }: { storageZone: StorageZoneResponse; release: string }) => {
  const body = new TextEncoder().encode(JSON.stringify({ release }));
  await uploadFile({ storageZone, path: RELEASE_FILE, body });
};
