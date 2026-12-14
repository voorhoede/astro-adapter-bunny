import { getInput } from "@actions/core";
import { context, getOctokit } from "@actions/github";

/**
 * The repository's branches and tags, each named as `branchName` names the
 * ref of a run: a branch by its name, a tag as `refs/tags/<name>`.
 */
export const listRefNames = async () => {
  const client = getOctokit(getInput("github_token", { required: true }));
  const list = (ref: string) => client.paginate(client.rest.git.listMatchingRefs, { ...context.repo, ref, per_page: 100 });
  const [heads, tags] = await Promise.all([list("heads"), list("tags")]);

  return new Set([...heads.map(({ ref }) => ref.replace("refs/heads/", "")), ...tags.map(({ ref }) => ref)]);
};
