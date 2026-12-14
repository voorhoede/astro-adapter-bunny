import { context } from "@actions/github";
import { listDeployments } from "./deployments.ts";
import { branchPullZoneName } from "./names.ts";

/**
 * The other branch that holds the pull zone a branch maps to, if there is one.
 * A pull zone's name takes lowercase letters, digits and hyphens, so
 * `feat/a-b` and `feat/a_b`, or `Main` and `main`, map to the same pull zone:
 * a deploy of the second would replace the first's site, and its teardown
 * would delete it. bunny.net does not record which branch a pull zone is for;
 * the repository's deployments do, in every environment. The default branch
 * holds production's pull zone also before it has a deployment.
 */
export const otherBranchOnPullZone = async (branch: string) => {
  const name = branchPullZoneName(branch);
  const production: string | undefined = context.payload.repository?.default_branch;
  const branches = [production, ...(await listDeployments()).map((deployment) => deployment.branch)];

  return branches.find((other) => other !== undefined && other !== branch && branchPullZoneName(other) === name);
};
