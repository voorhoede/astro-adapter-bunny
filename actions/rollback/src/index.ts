import { getInput, getMultilineInput, info, setFailed, setOutput, setSecret, warning } from "@actions/core";
import { readEdgeRules } from "../../shared/bunny/edge-rules.ts";
import { getPullZone } from "../../shared/bunny/pull-zone.ts";
import { getScript, updateScriptValues } from "../../shared/bunny/script.ts";
import { getStorageZone } from "../../shared/bunny/storage-zone.ts";
import { createDeployment, deployedReleases, isProductionDeployment } from "../../shared/github/deployments.ts";
import { branchName, siteName } from "../../shared/github/names.ts";
import { findBranchPullZone } from "../../shared/releases/branch-pull-zone.ts";
import { buildRules } from "../../shared/releases/release-rules.ts";
import { switchPullZone } from "../../shared/releases/switch-pull-zone.ts";
import { loadConfig } from "../../shared/config.ts";
import { parseLines } from "../../shared/parse-lines.ts";

try {
  // The site's folder, with its bunny.config.ts; without one, the pull zone keeps its settings.
  process.chdir(getInput("working_directory") || ".");

  const environment = getInput("environment", { required: true });
  const branch = branchName();
  const { release: name, sha } = await targetRelease({
    environment,
    branch,
    release: getInput("release"),
    commit: getInput("commit"),
  });

  const storageZone = await getStorageZone({ name });
  if (!storageZone) {
    throw new Error(`No release ${name}: it was never deployed, or a clean-up deleted it.`);
  }

  // There is no build to make edge rules from; the release's own pull zone has those of its build.
  const releasePullZone = await getPullZone({ name });
  if (!releasePullZone) {
    throw new Error(`Release ${name} has no pull zone of its own, so its edge rules are unknown.`);
  }
  const rules = buildRules(await readEdgeRules({ pullZoneId: releasePullZone.Id }));
  const script = await getScript({ name });
  const config = await loadConfig(getInput("config"));

  // The release's script has the values of its own deploy, such as a token rotated since; these replace them before it serves again.
  const secrets = parseLines(getMultilineInput("secrets"));
  const variables = parseLines(getMultilineInput("variables"));
  for (const value of Object.values(secrets)) {
    setSecret(value);
  }
  if (Object.keys(secrets).length + Object.keys(variables).length > 0) {
    if (script) {
      await updateScriptValues({ id: script.Id, variables, secrets });
      info(`Set ${Object.keys(secrets).length} secrets and ${Object.keys(variables).length} variables on ${name}`);
    } else {
      warning(`Release ${name} has no script, so its secrets and variables are not set.`);
    }
  }

  const pullZone = await findBranchPullZone(branch);
  if (!pullZone) {
    throw new Error(`${branch} has no pull zone to move back.`);
  }

  const url = await switchPullZone({
    pullZone,
    release: name,
    storageZoneId: storageZone.Id,
    scriptId: script?.Id,
    rules,
    settings: config.pullZone,
    production: isProductionDeployment(branch),
  });

  // The action records it itself, so the deployment has the release that runs, not the newest on the branch.
  await createDeployment({
    environment,
    release: name,
    sha,
    branch,
    url,
    production: isProductionDeployment(branch),
    description: "Rollback",
  });

  info(`${branch} serves ${name} again`);
  setOutput("url", url.href);
  setOutput("release", name);
  setOutput("commit", sha);
} catch (error) {
  setFailed(error instanceof Error ? error.message : String(error));
}

/**
 * The release to go back to, from the branch's deployments in the
 * environment: the one named, the newest of the given commit, or else the one
 * deployed before the current one.
 */
async function targetRelease({
  environment,
  branch,
  release,
  commit,
}: {
  environment: string;
  branch: string;
  release: string;
  commit: string;
}) {
  const releases = await deployedReleases({ environment, branch });

  if (release) {
    // The whole name, or only its hash, such as 3f9a1c2e.
    const found = releases.find((entry) => entry.release === release || entry.release === `${release}-${siteName()}`);
    if (!found) {
      throw new Error(`${branch} has no deployment of release ${release} in ${environment}.`);
    }
    return found;
  }

  if (commit) {
    // Newest first, so a commit built more than once goes back to its latest build.
    const found = releases.find((entry) => entry.sha.startsWith(commit.toLowerCase()));
    if (!found) {
      throw new Error(`${branch} has no deployment of commit ${commit} in ${environment}.`);
    }
    return found;
  }

  const [current, previous] = releases;
  if (!current || !previous) {
    throw new Error(`${branch} has no earlier deployment in ${environment} to go back to.`);
  }
  return previous;
}
