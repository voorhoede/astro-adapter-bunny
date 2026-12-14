import { getBooleanInput, getInput, info, setFailed } from "@actions/core";
import { context } from "@actions/github";
import { deletePullZone, listPullZones } from "../../shared/bunny/pull-zone.ts";
import { listStorageZones } from "../../shared/bunny/storage-zone.ts";
import { listDeployments } from "../../shared/github/deployments.ts";
import { branchPullZoneName, isReleaseName, isSiteResource, siteName, uniqueBranchPullZoneName } from "../../shared/github/names.ts";
import { listRefNames } from "../../shared/github/refs.ts";
import { deleteRelease } from "../../shared/releases/delete-release.ts";

try {
  const minAgeHours = Number(getInput("min_age_hours"));
  if (!Number.isFinite(minAgeHours) || minAgeHours < 0) {
    throw new Error(`min_age_hours has to be a number of 0 or more, got "${getInput("min_age_hours")}".`);
  }
  const dryRun = getBooleanInput("dry_run");

  const [zones, pullZones, deployments, refs] = await Promise.all([
    listStorageZones({ search: siteName() }),
    listPullZones({ search: siteName() }),
    listDeployments(),
    listRefNames(),
  ]);

  // Deleting cannot be undone, and a list without the default branch would make production's pull zone an orphan.
  const production: string | undefined = context.payload.repository?.default_branch;
  if (!production || !refs.has(production)) {
    throw new Error("GitHub's list of branches does not have the default branch, so nothing was deleted.");
  }

  // Search also finds other names that contain the site's; only a release of this site counts.
  const releases = zones.filter((zone) => isReleaseName(zone.Name));

  // 1. The pull zone of a branch that is gone, such as when its pull request's teardown never ran or failed.
  // A branch's pull zone has its name, or the one with the hash when another branch had the name.
  const held = new Set([...refs].flatMap((ref) => [branchPullZoneName(ref), uniqueBranchPullZoneName(ref)]));
  const releaseIds = new Set(releases.map((zone) => zone.Id));
  for (const pullZone of pullZones) {
    if (!isSiteResource(pullZone.Name) || isReleaseName(pullZone.Name) || held.has(pullZone.Name)) {
      continue;
    }
    // Another site's name can end in this site's, so only a pull zone that serves a release of this site is its own.
    if (!releaseIds.has(pullZone.StorageZoneId)) {
      continue;
    }
    if (dryRun) {
      info(`Would delete pull zone ${pullZone.Name}: no branch or tag maps to it`);
      continue;
    }
    await deletePullZone({ id: pullZone.Id });
    info(`Deleted pull zone ${pullZone.Name}: no branch or tag maps to it`);
  }

  // 2. Every release no deployment refers to, in any environment. A deployment of a branch that is gone does not count.
  const deployed = new Set(
    deployments.filter((deployment) => !deployment.branch || refs.has(deployment.branch)).map((deployment) => deployment.release),
  );
  const cutoff = Date.now() - minAgeHours * 60 * 60 * 1000;

  for (const zone of releases) {
    if (deployed.has(zone.Name)) {
      continue;
    }
    // A deploy that runs now has made its release but not yet its deployment.
    // bunny.net gives the time in UTC without saying so; read bare, it would be local time, and off by hours.
    const modified = new Date(/Z|[+-]\d\d:\d\d$/.test(zone.DateModified) ? zone.DateModified : `${zone.DateModified}Z`);
    // A date that does not parse keeps the release: deleting is the step that cannot be undone.
    if (Number.isNaN(modified.getTime()) || modified.getTime() > cutoff) {
      continue;
    }

    if (dryRun) {
      info(`Would delete orphaned release ${zone.Name}`);
      continue;
    }

    const result = await deleteRelease({ name: zone.Name });
    if (result === "served") {
      info(`Kept orphaned release ${zone.Name}: a branch pull zone serves it`);
      continue;
    }
    info(`Deleted orphaned release ${zone.Name}`);
  }
} catch (error) {
  setFailed(error instanceof Error ? error.message : String(error));
}
