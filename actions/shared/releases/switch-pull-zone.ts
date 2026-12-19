import { info, warning } from "@actions/core";
import { configurePullZone, purgePullZone } from "../bunny/pull-zone.ts";
import type { PullZoneResponse, PullZoneUpdate } from "../bunny/types/pullzone.ts";
import { pullZoneUrl } from "../github/names.ts";
import { isIndexable } from "./release-rules.ts";
import { waitForRelease } from "./wait-for-release.ts";

/**
 * Points a branch pull zone at a release, keeps its b-cdn.net hostname out of
 * search engines unless it may be indexed, then purges it and waits until it
 * answers with the release. When a call of the switch fails or the pull zone
 * does not answer with the release, it points the pull zone back at the
 * release it served before and fails, so a branch never stays on a release
 * that was not confirmed.
 */
export const switchPullZone = async ({
  pullZone,
  release,
  storageZoneId,
  scriptId,
  settings,
  production,
}: {
  pullZone: PullZoneResponse;
  release: string;
  storageZoneId: number;
  scriptId: number;
  settings: PullZoneUpdate;
  /** Whether the branch is the site's production, which decides whether its b-cdn.net hostname may be indexed. */
  production: boolean;
}) => {
  const name = pullZone.Name;

  // What the pull zone serves now, to go back to. One made for this release serves it already, and one without a
  // script serves a release of before every site had one, which cannot come back.
  let previous: { storageZoneId: number; scriptId: number } | undefined;
  if (pullZone.StorageZoneId !== storageZoneId && pullZone.MiddlewareScriptId) {
    previous = { storageZoneId: pullZone.StorageZoneId, scriptId: pullZone.MiddlewareScriptId };
  }

  const url = pullZoneUrl(name);
  const noindex = !isIndexable({ pullZone, production });

  try {
    // A call of the switch can fail after others of it landed, so this is inside too.
    await configurePullZone({ id: pullZone.Id, name, storageZoneId, scriptId, noindex, settings });
    await purgePullZone({ id: pullZone.Id });
    await waitForRelease({ url, release });
  } catch (error) {
    if (!previous) {
      throw error;
    }
    warning(`${url.href} did not switch to the new release, so it goes back to the one it served before.`);
    await configurePullZone({ id: pullZone.Id, name, ...previous, noindex, settings });
    await purgePullZone({ id: pullZone.Id });
    info(`${name} serves its previous release again`);
    throw error;
  }

  return url;
};
