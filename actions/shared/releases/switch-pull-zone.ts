import { info, warning } from "@actions/core";
import { readEdgeRules } from "../bunny/edge-rules.ts";
import { configurePullZone, purgePullZone } from "../bunny/pull-zone.ts";
import type { EdgeRule } from "../bunny/types/edgerule.ts";
import type { PullZoneResponse, PullZoneUpdate } from "../bunny/types/pullzone.ts";
import { pullZoneUrl } from "../github/names.ts";
import { isIndexable, withNoindex } from "./release-rules.ts";
import { waitForRelease } from "./wait-for-release.ts";

/**
 * Points a branch pull zone at a release, with the release's rules and, unless
 * its b-cdn.net hostname may be indexed, the rule that keeps it out of search
 * engines, then purges it and waits until it answers with the release. When a
 * call of the switch fails or the pull zone does not answer with the release,
 * it points the pull zone back at the release and rules it served before and
 * fails, so a branch never stays on a release that was not confirmed.
 */
export const switchPullZone = async ({
  pullZone,
  release,
  storageZoneId,
  scriptId,
  rules,
  settings,
  production,
}: {
  pullZone: PullZoneResponse;
  release: string;
  storageZoneId: number;
  scriptId?: number;
  rules: EdgeRule[];
  settings: PullZoneUpdate;
  /** Whether the branch is the site's production, which decides whether its b-cdn.net hostname may be indexed. */
  production: boolean;
}) => {
  const name = pullZone.Name;

  // What the pull zone serves now, to go back to. One made for this release serves it already.
  let previous: { storageZoneId: number; scriptId?: number; rules: EdgeRule[] } | undefined;
  if (pullZone.StorageZoneId !== storageZoneId) {
    previous = {
      storageZoneId: pullZone.StorageZoneId,
      scriptId: pullZone.MiddlewareScriptId ?? undefined,
      rules: await readEdgeRules({ pullZoneId: pullZone.Id }),
    };
  }

  const url = pullZoneUrl(name);
  let ownRules = rules;
  if (!isIndexable({ pullZone, production })) {
    ownRules = withNoindex({ name, rules });
  }

  try {
    // A call of the switch can fail after others of it landed, such as a rule after the storage zone, so this is inside too.
    await configurePullZone({ id: pullZone.Id, name, storageZoneId, scriptId, rules: ownRules, settings });
    await purgePullZone({ id: pullZone.Id });
    await waitForRelease({ url, release });
  } catch (error) {
    if (!previous) {
      throw error;
    }
    warning(`${url.href} did not switch to the new release, so it goes back to the one it served before.`);
    await configurePullZone({ id: pullZone.Id, name, ...previous, settings });
    await purgePullZone({ id: pullZone.Id });
    info(`${name} serves its previous release again`);
    throw error;
  }

  return url;
};
