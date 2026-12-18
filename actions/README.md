# Actions

GitHub Actions that deploy a site built with `astro-adapter-bunny` to bunny.net. Each action does one step; the workflow decides the order, the GitHub environment and when each runs.

| Action | Does |
| --- | --- |
| [`deploy`](deploy/action.yml) | Makes a release of the build, checks it on its own URL, then moves the branch's pull zone to it. |
| [`create-deployment`](create-deployment/action.yml) | Records the deploy in the repository's Deployments and marks the branch's earlier deployments inactive. |
| [`clean-up`](clean-up/action.yml) | Deletes a branch's releases beyond the newest few, and their deployments; with `commits_to_keep`, the newest release of each of the newest commits stays too. |
| [`teardown`](teardown/action.yml) | Removes a branch's pull zone, its releases and their deployments, such as after a pull request closes. |
| [`rollback`](rollback/action.yml) | Moves a branch's pull zone back to an earlier release and records it as a deployment. |
| [`clean-up-orphans`](clean-up-orphans/action.yml) | Deletes releases no deployment refers to, and the pull zone and releases of a branch that is gone, for a scheduled run. |

Use them as `voorhoede/astro-adapter-bunny/actions/<action>@<ref>`, where the ref is a tag or a commit. The adapter and the actions share their tags.

## What a deploy makes

A **release** is one build of one commit: a storage zone with the files, an Edge Script when the site has a server, and a pull zone of its own, all named `{release}-{site}-{owner}`, such as `3f9a1c2e-docs-voorhoede`. The release part is a hash of the workflow run, so a rebuild of the same commit, such as for changed content, is a release of its own and never changes one that is live. The name does not say which commit a release is; its deployment does. Its URL, `https://3f9a1c2e-docs-voorhoede.b-cdn.net/`, keeps answering with that build for as long as the release exists, with `X-Robots-Tag: noindex`, so search engines keep to the branch's URL and the site's own domain. GitHub's Deployments name the release in their description, and a rollback can go back to it by that name.

Each branch has one more pull zone, `{branch}-{site}-{owner}`, which the deploy moves to the branch's newest release. Production is the branch pull zone of the repository's default branch. A pull zone name has 5 to 60 characters, so a branch too long to fit is cut and gets a short hash of its full name. A release needs room for its hash, so the site's name with its owner may have up to 51 characters.

A pull zone's name takes lowercase letters, digits and hyphens, so two branches can come to the same one: `feat/a-b` and `feat/a_b`, or `Main` and `main`. The branch that has the name keeps it, and the other gets the name with a short hash of its own, such as `feat-a-b-1d993f-{site}-{owner}`, and keeps that one for as long as it deploys. The holder of a name is the branch whose deployment, which `create-deployment` records, names the release the pull zone serves now, and the default branch always holds production's. Use the deploy's `branch_url` output rather than a URL made from the branch's name.

`site` defaults to the repository's name, and the owner is always added, so two repositories never share a name. A repository with several sites, or a second build of the same commits such as a preview, gives each its own `site`. GitHub shows every deployment of the default branch as production, so a preview's `create-deployment` and `rollback` also set `production: false`.

A deploy makes the release, checks that the release's URL answers with it, then moves the branch's pull zone and checks that one too. When the branch does not answer with the new release, the deploy moves it back to the release it had and fails. Every deploy also applies the edge rules the build needs (headers from `_headers`, and for a site without a server its redirects, trailing slash and asset caching) and the settings from `bunny.config.ts`. [`docs/deploy.md`](../docs/deploy.md) describes each step.

## Search engines

Every `b-cdn.net` hostname answers with `X-Robots-Tag: noindex`, except production's while the site has no hostname of its own: then it is the site's only address. So a release's own URL and the URL of every other branch stay out of search engines, and so does production's `b-cdn.net` URL from the first deploy after the site got its own hostname. A hostname of the site's own on a pull zone is never touched.

A hostname is added to production's pull zone by hand, in bunny.net's dashboard. Start a deploy after adding it, such as a manual run of the workflow: the deploy sees the hostname and puts the header on the `b-cdn.net` hostname. Until then that URL has none.

Production is the repository's default branch. A second build of that branch, such as a preview, passes `production: false` to `deploy`, as it does to `create-deployment` and `rollback`.

## Workflow

The deploy reads the build, so it runs after the build in the same job, in the folder with `dist` and `.bunny/build.json`. Every workflow that runs an action with `environment` or `github_token` needs `deployments: write`; one that only runs `deploy` needs `deployments: read`.

Complete workflows are in the recipes:

- [Production only](../docs/recipes/production-only.md): deploy the default branch, roll back, and clean up orphans.
- [Pull request previews](../docs/recipes/pull-request-previews.md): a preview for every pull request, torn down when it closes.
- [Several sites](../docs/recipes/several-sites.md): several sites in one repository, and a second build of the same branch.

The inputs and outputs of each action are in its `action.yml`.

## API key

`bunny_api_key` takes the account's API key, which reaches everything in the account, or a scoped API key, which reaches only what it is given. bunny.net has scoped keys since 2026-12-03, under Account > Scoped API keys in its dashboard. The actions need these permissions, each for all resources:

| Product | Permissions |
| --- | --- |
| CDN Pull Zones | Read, Create, Update, Delete |
| Storage Zones | Read, Create, Update, Delete |
| Edge Scripts | Read, Create, Update, Delete |

Edge rules and purging fall under Update of pull zones. A site without a script needs only Read of Edge Scripts, which a clean-up and a teardown use to look for a release's script.

Such a key no longer reaches DNS, Stream, billing or the account's settings. It still reaches every pull zone, storage zone and Edge Script of the account, also another site's: every build makes new ones, and making and listing always count for a whole product, so the key cannot be limited to chosen resources. An allowlist of IP addresses does not fit GitHub's hosted runners, whose addresses are many and change.

Give the key an expiry and put a new one in the repository's secret before that date. A scoped key cannot be changed: make a new one and delete the old.

## Secrets and variables

Script secrets and variables go in as `secrets` and `variables`, one `NAME=value` per line. Every release has its own script, so each deploy sets them all. A rollback brings back the values of the release's own deploy, unless it gets `secrets` and `variables` too: then they replace those, such as a token rotated since. The deploy fails before it makes anything when the build's `astro:env` schema has a required secret that `secrets` does not set.

## `bunny.config.ts`

A site sets how its resources are made in `bunny.config.ts`, in its `working_directory`. The adapter exports `defineConfig` to type it; the build does not read the file, the `deploy` and `rollback` actions do. To keep it elsewhere, such as next to a second build's own config, pass its path to `deploy` and `rollback` as `config`, relative to `working_directory` (`config: config/mirror/bunny.config.ts`). A path given there must exist, so a moved file fails the deploy instead of falling back to the defaults.

```ts
import { defineConfig } from "astro-adapter-bunny/config";

export default defineConfig({
  storage: { region: "DE", tier: "edge", replicationRegions: ["SE", "ES", "CZ"] },
  pullZone: { regions: ["EU"], minimumTls: "1.2", anonymizeIps: true },
});
```

| Setting | Does |
| --- | --- |
| `storage.region` | The storage zone's main region. Defaults to `DE`. |
| `storage.tier` | `edge` (SSD, the default) or `standard`. |
| `storage.replicationRegions` | Regions the files are copied to. |
| `pullZone.regions` | The regions that serve visitors: `EU`, `US`, `ASIA`, `SA` and `AF`. |
| `pullZone.minimumTls` | The oldest TLS version visitors may connect with: `1.0`, `1.1` or `1.2`. |
| `pullZone.anonymizeIps` | Whether the logs drop part of every visitor's IP address. |

A storage zone's region and tier cannot change, so those apply from the next release. A pull zone setting left unset is not sent, so bunny.net's own value stays. Settings a release needs, such as Smart Cache off, always win over the file.

The file imports `astro-adapter-bunny/config`, so the deploy runs after `npm ci`.

## Running an action locally

`try/run.ts` runs an action's built bundle the way GitHub would, from this repository. bunny.net is real; GitHub's API is a stand-in on localhost that keeps its deployments in `.try/github.json` between runs, so nothing reaches a real repository.

```sh
BUNNYNET_API_KEY=... node actions/try/run.ts deploy --sha c50ccf3 --branch main site=try working_directory=path/to/site
```

`--sha` and `--branch` set the run's commit and branch, `--pull-request` runs it as a pull request, and every `name=value` is an input. Inputs left out get their default from `action.yml`.

### Rolling back without GitHub Actions

With `--github`, the runner uses GitHub's own API instead of the stand-in, so a rollback works from a checkout while GitHub Actions is down. It needs the bunny.net key, and a GitHub token that can read and write the repository's deployments:

```sh
BUNNYNET_API_KEY=... GITHUB_TOKEN=$(gh auth token) node actions/try/run.ts rollback --github \
  --repository owner/repo --branch main \
  site=docs working_directory=sites/docs environment=Production release=3f9a1c2e
```

It records the rollback as a deployment, as the action does in a workflow.

## Developing

`shared/` holds what several actions use: bunny.net's API (`bunny/`), names and deployments from GitHub's context (`github/`), and making, switching and deleting releases (`releases/`). Each action is bundled on its own into `dist/index.js`, which GitHub runs as it is, so the bundles are committed:

```sh
npm run build -w actions
```

CI fails when a fresh build changes a committed bundle.
