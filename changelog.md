# Changelog
All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- **Breaking:** the Edge Script sets the site's headers and answers its redirects, instead of edge rules the deploy made. bunny.net takes 50 edge rules per pull zone, and a site with a Content-Security-Policy per prerendered page went past that. The build reads `public/_headers`, `public/_redirects`, each prerendered page's policy and Astro's `redirects`, and writes them into `dist/index.js`. They now switch with the release in one call, also on a rollback.
- **Breaking:** every site builds a script, also one without on-demand routes: the adapter always builds Astro's server. Storage still answers its pages; the script sets their headers and answers the redirects and the trailing slash redirect. Before, such a site had no script and got this from edge rules and pull zone settings.
- **Breaking:** `_headers` and `_redirects` are no longer in `dist/client`, so they are not uploaded or served. `.bunny/build.json` always has `script` and `kind: "ssr"`, and `astroAdapterBunny` holds only `base`.
- **Breaking:** `deploy` needs a build of this version. A release deployed by an earlier version cannot be rolled back to: its headers and redirects were edge rules, which are no longer copied, and one without a script is reported as no release.
- `_redirects` takes `source destination [status]` with `:name`, a `*` at the end of the source and `:splat`. A redirect answers 301, 302, 303, 307 or 308 as written, where an edge rule answered 301 for 307 and 308. Without a status it is 301, and 308 for a method other than GET and HEAD. The build fails on a line it cannot read, in `_redirects` and in `_headers`. A header a path names more than once, such as `Link`, is sent with every value, and paths in both files are written as they read, such as `/café`.
- The only edge rule a deploy makes is the one that keeps a `b-cdn.net` hostname out of search engines. A deploy removes the rules an earlier version made.
- `astro preview` runs the script for every site.

### Fixed
- A page cached through the `b-cdn.net` hostname was served to the site's own hostname with `X-Robots-Tag: noindex`. Every pull zone now keeps its cache apart per hostname.
- With `security.csp`, the 404 page for a missing path gets the policy of `/404`. It had none.
- With `security.csp`, the build warns when `public/_headers` has a Content-Security-Policy for a prerendered page. The page gets Astro's.
- With a `base`, a prerendered page's policy is set on the page's path under the base.
- A file with a literal `%` in its name, such as `a%20b.txt`, is uploaded under that name. It was written as `a b.txt`, over a file of that name, and a name such as `50%.txt` was not a valid address.
- `create-deployment` and `rollback` mark every earlier deployment of the branch in the environment inactive. They looked at the newest 20 of all branches, so an older one could stay active.

## [0.5.0] - 2026-12-18

### Added
- `deploy` and `rollback` take `config`: the path of the site's `bunny.config.ts`, relative to `working_directory`, for a site that keeps it elsewhere. A path given there must exist; without it, `bunny.config.ts` in the working directory is read when it exists, as before.

## [0.4.0] - 2026-12-15

### Changed
- Every `b-cdn.net` hostname answers with `X-Robots-Tag: noindex`, except production's while the site has no hostname of its own. Before, only a release's own URL did, so the URL of a pull request's branch could be indexed unless the site set the header itself. `deploy` takes `production`, which a second build of the default branch, such as a preview, sets to false.

### Fixed
- A call to bunny.net that fails on the network is tried again where that is safe: a read or a delete always, and any call whose connection was never made. A broken connection or a 5xx failed the whole deploy before. A call that makes or changes something is not sent twice, since the first may have been carried out. An upload is tried again too.

## [0.3.0] - 2026-12-14

### Added
- `! Name` under a path in `_headers` leaves that header off the path.
- A release's own URL answers with `X-Robots-Tag: noindex`; the branch's URL does not.
- `clean-up` takes `commits_to_keep`: the newest release of each of the newest commits stays too, so rebuilds for content do not push out the code before them.
- `clean-up-orphans` also deletes the pull zone and the releases of a branch that is gone, such as when its pull request's teardown never ran or failed. It needs `contents: read` to list the branches and tags.
- The runner in `actions/try` runs an action against GitHub itself with `--github`, such as a rollback while GitHub Actions is down.

### Changed
- **Breaking:** a header set for some paths in `_headers` stays on those paths; only the value of `/*` goes on every URL. Before, the most common value went on every URL.
- `.bunny/release.json` holds only the release's name, no commit or time.
- A switch sends the pull zone's own call and every edge rule at the same time, instead of one after another.
- **Breaking:** `deploy` reads the repository's deployments, so it takes `github_token` and its workflow needs `deployments: read`. A workflow that records deployments already has `deployments: write`.

### Fixed
- A branch whose name comes to the pull zone of another branch, such as `feat/a_b` next to `feat/a-b` or `Main` next to `main`, no longer replaces that branch's site and no longer deletes its pull zone on teardown. It gets a pull zone with a short hash of its own name, and keeps it.
- Edge rules are numbered from 1, after the highest index on the pull zone. bunny.net refuses a new rule whose index another rule has, and takes 0 as no index, which failed every deploy with more than one rule with "Order index must be unique".
- Rules a release no longer has are deleted one at a time after the switch. Deleted next to the other requests, they came back or took new rules with them.
- A switch of which a call fails, such as one edge rule, goes back to the release and rules the pull zone served before. Only a pull zone that did not answer with the new release did.

## [0.2.0] - 2026-11-27

### Changed
- **Breaking:** every build is a release of its own, named `{release}-{site}-{owner}` with a hash of the workflow run, so a rebuild of the same commit, such as for changed content, no longer changes the release that is live. The name no longer contains the commit; the deployment and the release file do.
- **Breaking:** `deploy` outputs `release` and `release_url` instead of `commit_url`, and `create-deployment` takes the deploy's `release` as a required input.
- `clean-up`, `teardown` and `clean-up-orphans` count and delete releases instead of commits, and a deployment names its release.
- `rollback` takes a `release` to go back to; with a `commit`, it goes back to that commit's newest release.

### Added
- `rollback` takes `secrets` and `variables`, which replace those of the release it goes back to, such as a token rotated since.

### Fixed
- The recipes no longer record two deployments per deploy: a job uses its environment with `deployment: false`.

## [0.1.0] - 2026-11-27

The first release on npm.

### Added
- An Astro adapter that builds a site for bunny.net: an Edge Script for its on-demand routes, the files for a storage zone, and a build manifest a deploy tool reads.
- `defineConfig` from `astro-adapter-bunny/config` types a site's `bunny.config.ts`, which the actions read.
- GitHub Actions in `actions/` that deploy a build to bunny.net, record it in GitHub's Deployments, clean up, tear down a branch and roll back. They share this package's version tags.
- `astro preview` runs the built script under Deno, with `dist/client` standing in for the storage zone. It needs Deno installed.

### Changed
- The package ships JavaScript built into `dist/`, with type declarations, instead of its TypeScript sources. Installing it needs no registry besides npmjs.org.

[Unreleased]: https://github.com/voorhoede/astro-adapter-bunny/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/voorhoede/astro-adapter-bunny/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/voorhoede/astro-adapter-bunny/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/voorhoede/astro-adapter-bunny/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/voorhoede/astro-adapter-bunny/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/voorhoede/astro-adapter-bunny/releases/tag/v0.1.0
