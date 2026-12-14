import { getInput, info, setFailed } from "@actions/core";
import { deployedReleases } from "../../shared/github/deployments.ts";
import { branchName } from "../../shared/github/names.ts";
import { deleteReleases } from "../../shared/releases/delete-releases.ts";

const wholeNumber = (input: string) => {
  const value = Number(getInput(input));
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${input} has to be a whole number of 0 or more, got "${getInput(input)}".`);
  }
  return value;
};

try {
  const environment = getInput("environment", { required: true });
  const releasesToKeep = wholeNumber("releases_to_keep");
  const commitsToKeep = wholeNumber("commits_to_keep");

  // Newest first. Each build is a release of its own, also a rebuild of the same commit.
  const releases = await deployedReleases({ environment, branch: branchName() });

  // The newest releases, and the newest release of each of the newest commits, so rebuilds for content never push the code before them out.
  const kept = new Set(releases.slice(0, releasesToKeep));
  const commits = new Set<string>();
  for (const release of releases) {
    if (commits.size >= commitsToKeep) {
      break;
    }
    if (!commits.has(release.sha)) {
      commits.add(release.sha);
      kept.add(release);
    }
  }
  const older = releases.filter((release) => !kept.has(release));

  const deleted = await deleteReleases({ releases: older });
  info(`Kept ${releases.length - older.length} releases, deleted ${deleted.length}`);
} catch (error) {
  setFailed(error instanceof Error ? error.message : String(error));
}
