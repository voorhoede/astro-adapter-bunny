import { context } from "@actions/github";
import { getPullZone, getPullZoneById } from "../bunny/pull-zone.ts";
import { BunnyError } from "../bunny/request.ts";
import { getStorageZoneById } from "../bunny/storage-zone.ts";
import { findDeployment } from "../github/deployments.ts";
import { branchPullZoneName } from "../github/names.ts";

/**
 * The other branch that holds the pull zone a branch maps to, if there is one.
 * A pull zone's name takes lowercase letters, digits and hyphens, so
 * `feat/a-b` and `feat/a_b`, or `Main` and `main`, map to the same pull zone:
 * a deploy of the second would replace the first's site, and its teardown
 * would delete it.
 *
 * bunny.net does not record which branch a pull zone is for, so the holder is
 * the branch of the deployment that names the release the pull zone serves
 * now. Only one branch can be that, so two branches never hold each other
 * off, and a branch that is gone holds nothing once its pull zone is. The
 * default branch holds production's pull zone also before it has a deployment.
 * A release without a deployment, such as of a deploy that stopped before
 * recording one, is nobody's.
 */
export const otherBranchOnPullZone = async (branch: string) => {
  const name = branchPullZoneName(branch);

  const production: string | undefined = context.payload.repository?.default_branch;
  if (production && production !== branch && branchPullZoneName(production) === name) {
    return production;
  }

  const release = await servedRelease({ name });
  if (!release) {
    return undefined;
  }
  const deployment = await findDeployment((other) => other.release === release);
  if (!deployment?.branch || deployment.branch === branch) {
    return undefined;
  }
  return deployment.branch;
};

/** The release a pull zone serves, which is its storage zone's name; undefined without a pull zone or its storage zone. */
const servedRelease = async ({ name }: { name: string }) => {
  const listed = await getPullZone({ name });
  if (!listed) {
    return undefined;
  }
  // Asked on its own: a list read right after a switch once still named the old storage zone.
  const pullZone = await getPullZoneById({ id: listed.Id });

  try {
    const storageZone = await getStorageZoneById({ id: pullZone.StorageZoneId });
    return storageZone.Name;
  } catch (error) {
    if (error instanceof BunnyError && error.status === 404) {
      return undefined;
    }
    throw error;
  }
};
