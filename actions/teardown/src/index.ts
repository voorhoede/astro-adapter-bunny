import { getInput, info, setFailed } from "@actions/core";
import { deletePullZone, getPullZone } from "../../shared/bunny/pull-zone.ts";
import { deployedReleases, isProductionBranch } from "../../shared/github/deployments.ts";
import { branchName, branchPullZoneName } from "../../shared/github/names.ts";
import { otherBranchOnPullZone } from "../../shared/releases/pull-zone-holder.ts";
import { deleteReleases } from "../../shared/releases/delete-releases.ts";

try {
  const environment = getInput("environment", { required: true });
  const branch = branchName();
  if (isProductionBranch(branch)) {
    throw new Error(`${branch} is the production branch, which a teardown never removes.`);
  }

  // The branch's pull zone first, so nothing serves its releases any more.
  const name = branchPullZoneName(branch);
  const holder = await otherBranchOnPullZone(branch);
  if (holder) {
    // The deploy of this branch was refused, so the pull zone is not its own.
    info(`Left pull zone ${name}: branch ${holder} holds it`);
  } else {
    const pullZone = await getPullZone({ name });
    if (pullZone) {
      await deletePullZone({ id: pullZone.Id });
      info(`Deleted pull zone ${pullZone.Name}`);
    }
  }

  // A teardown is a clean-up that keeps nothing.
  const releases = await deployedReleases({ environment, branch });
  const deleted = await deleteReleases({ releases });
  info(`Deleted ${deleted.length} releases`);
} catch (error) {
  setFailed(error instanceof Error ? error.message : String(error));
}
