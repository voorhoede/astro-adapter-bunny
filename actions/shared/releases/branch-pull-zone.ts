import { context } from "@actions/github";
import { createPullZone, getPullZone, getPullZoneById } from "../bunny/pull-zone.ts";
import { BunnyError } from "../bunny/request.ts";
import { getStorageZoneById } from "../bunny/storage-zone.ts";
import { findDeployment } from "../github/deployments.ts";
import { branchPullZoneName, uniqueBranchPullZoneName } from "../github/names.ts";

/**
 * A branch's pull zone. Its name comes from the branch's, but two branches
 * can come to the same name, since a pull zone's takes only lowercase letters,
 * digits and hyphens: `feat/a-b` and `feat/a_b`, or `Main` and `main`. The
 * branch that has the name keeps it, and the other gets a name with a hash of
 * its own, so neither replaces the other's site or deletes its pull zone.
 *
 * A branch that once got the name with the hash keeps that one, also after the
 * other branch is gone, so its URL never moves: that pull zone is looked for
 * first.
 */
export const findBranchPullZone = async (branch: string) => (await ownPullZone(branch)).pullZone;

/**
 * The branch's pull zone, made when it has none. bunny.net takes a name once,
 * so of two branches that make the same name at the same moment one is
 * refused, and takes the name with the hash.
 */
export const claimBranchPullZone = async ({ branch, storageZoneId }: { branch: string; storageZoneId: number }) => {
  const { pullZone, nameIsFree } = await ownPullZone(branch);
  if (pullZone) {
    return pullZone;
  }

  if (nameIsFree) {
    try {
      return await createPullZone({ name: branchPullZoneName(branch), storageZoneId });
    } catch (error) {
      // Taken since it was looked for, or by another bunny.net account, whose names count too.
      if (!(error instanceof BunnyError && error.key === "pullzone.name_taken")) {
        throw error;
      }
    }
  }
  return createPullZone({ name: uniqueBranchPullZoneName(branch), storageZoneId });
};

const ownPullZone = async (branch: string) => {
  const unique = await getPullZone({ name: uniqueBranchPullZoneName(branch) });
  if (unique) {
    return { pullZone: unique, nameIsFree: false };
  }
  if (await otherBranchOnName(branch)) {
    return { pullZone: undefined, nameIsFree: false };
  }
  const pullZone = await getPullZone({ name: branchPullZoneName(branch) });
  return { pullZone, nameIsFree: !pullZone };
};

/**
 * The other branch that holds the pull zone with this branch's name, if there
 * is one. bunny.net does not record which branch a pull zone is for, so the
 * holder is the branch of the deployment that names the release the pull zone
 * serves now. Only one branch can be that, and a branch that is gone holds
 * nothing once its pull zone is. The default branch holds production's pull
 * zone also before it has a deployment. A release without a deployment, such
 * as of a deploy that stopped before recording one, is nobody's.
 */
const otherBranchOnName = async (branch: string) => {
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
