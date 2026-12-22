# Deploy specification

What a deploy tool has to do to publish a site built with this adapter. The adapter only builds; everything below happens outside the build.

## Build output

| Path | When | What it is |
| --- | --- | --- |
| `dist/client/` | always | Every file the site serves: prerendered pages, `public/` files and `/_astro/*` assets. |
| `dist/index.js` | always | The Edge Script, one plain ES module: Astro's server with the site's headers and redirects in it. A site without on-demand routes gets it too. |
| `dist/server/` | sometimes | Astro's own server build. Not deployed. |
| `.bunny/build.json` | always | The build manifest (see below), at the project root. A build output, so keep it out of version control. |

A custom `outDir` replaces `dist`. A site's own `public/_headers` and `public/_redirects` are read by the build and are not in `dist/client` (see Headers and Redirects).

## Build manifest

`.bunny/build.json` uses the shape bunny.net's own adapters write and its CLI reads, so a deploy tool needs to know nothing about Astro:

| Field | Meaning |
| --- | --- |
| `manifestVersion` | `1`. |
| `adapter`, `framework` | Package names and versions. |
| `kind` | `ssr`. Every site has a script. |
| `script` | `entry` (`dist/index.js`), `type` (`middleware`) and `bytes`. |
| `assets.dir` | The folder to upload, `dist/client`. |
| `requires.pullZone` | `disableCookies: false` and `enableSmartCache: false`. |
| `requires.env` | Every `astro:env` secret, with `secret: true`, and `optional: true` when it is optional or has a default. |
| `dev.command` | `astro dev`. |
| `astroAdapterBunny` | Our own fields, under one key: `base`, the folder in the storage zone to upload to. |

Paths are relative to the project root and use forward slashes. bunny.net's contract says its CLI ignores fields it does not know; whether its CLI accepts this manifest is untested.

## Resources

A release is one build of one commit, and is not changed once deployed. A rebuild of the same commit, such as for changed content, makes a release of its own:

- **A storage zone** that holds the release's `dist/client` at its root, named after the release and the site, such as `3f9a1c2e-docs-voorhoede`. The release part is eight hex characters of a hash of the workflow run's id and attempt, so a name is never used twice. The GitHub deployment records its commit.
- **A middleware Edge Script** with the release's `dist/index.js` and its variables and secrets, named like the zone. A script keeps the type it was created with, so it has to be created as a middleware script, not a standalone one.
- **A release pull zone**, named like the zone, with the storage zone as its origin and the script as its middleware. It points at its release for as long as the release exists, so the release's URL never changes.

The storage zone and the script do not refer to each other; only a pull zone links them. So the release pull zone can be made only once both exist.

One more kind of pull zone moves between releases, pointing at one by its storage zone and its script: **a branch pull zone** per branch that deploys, which serves as that branch's preview and moves to its newest release.

Production is the branch pull zone of the production branch; the site's custom hostnames go on it, added once by hand. A switch sends only the fields it sets, so hostnames stay. Measured on bunny.net on 2026-11-30: a custom hostname on a branch pull zone kept its settings through a deploy and a rollback, and after the rollback served the release the branch pointed at.

Every `b-cdn.net` hostname stays out of search engines, except production's while the site has no hostname of its own: then it is the site's only address, and with one it is a second address for the same pages. So each pull zone but that one gets an edge rule that sets `X-Robots-Tag: noindex` on every URL of its own `b-cdn.net` hostname. It is the only edge rule a deploy makes, since it is the one thing about a response the script cannot know: which pull zone serves it. The rule matches no other hostname, so a hostname of the site's own on the same pull zone is never touched. Whether a branch is production is the `production` input, which defaults to the default branch; whether the site has a hostname of its own is read from the pull zone's hostnames on every switch, so a deploy has to follow the adding of a hostname. Measured on bunny.net on 2026-12-15: the URL of a pull request's branch, of a second build of `main` with `production: false` and of every release answered with the header, and production's did not. After a hostname was added to production's pull zone, the header came with the next deploy, on the `b-cdn.net` hostname only, and stayed through a rollback. After the hostname was removed, the next deploy removed the rule.

bunny.net caches the header an edge rule sets together with the response, and by default shares that cache between the hostnames of a pull zone. Measured on 2026-12-19: a page first asked through the `b-cdn.net` hostname was served from the cache to the site's own hostname with `noindex`. So every pull zone keeps its cache apart per hostname (`EnableHostnameVary`). Measured on 2026-12-20 and 2026-12-21 with that setting: asked first through either hostname, a page and a file answered with `noindex` on the `b-cdn.net` hostname and without it on the site's own, from the origin and from the cache.

Every rule a deploy makes has a description that starts with `astro-adapter-bunny: `, and a deploy removes the ones with that prefix it no longer wants, such as the `noindex` rule after the site's own hostname is removed from production. A rule without the prefix is the site owner's and stays. bunny.net runs rules from the lowest `OrderIndex` up, takes 0 as "no index", and refuses a new rule whose index another rule has, so a new rule is numbered after the highest index on the pull zone. A delete sent next to other rule requests undid them or was undone (measured on 2026-12-14), so the rule requests go one at a time. They go before the pull zone points at the release, so no response of the release is cached without the rule.

Two branches can come to one branch pull zone name, since a name takes only lowercase letters, digits and hyphens: `feat/a-b` and `feat/a_b`, or `Main` and `main`. The branch that has the name keeps it and the other gets the name with a short hash of its full name, so neither replaces the other's site or deletes its pull zone, and nobody has to rename a branch. Which pull zone is a branch's, in this order:

1. The one with its hash, when that exists. A branch that once got it keeps it, also after the other branch is gone, so its URL never moves.
2. None yet, when its name is another branch's. bunny.net does not record which branch a pull zone is for, so the holder is the branch of the deployment that names the release the pull zone serves now, and the default branch for production's pull zone, also before it has a deployment. Only one branch can be that, and the deployments a branch left behind hold nothing once its pull zone is gone.
3. The one with its name.

A deploy of a branch without one makes it: with its name when that is free, and with its hash when the name is another branch's or bunny.net refuses it as taken. bunny.net takes a name once, so of two branches that make the same name at the same moment one is refused and takes its hash. A rollback and a teardown only use the pull zone that is the branch's. Not covered: a release without a deployment, such as of a deploy that stopped after the switch and before recording one, is nobody's, so another branch with that name takes the pull zone.

Measured on bunny.net on 2026-12-14, with GitHub as the stand-in of `actions/try`:

- A name that is taken was refused with 400 and the key `pullzone.name_taken`, also one of another account. Of two creates of one name at the same moment exactly one passed, five times out of five. A name was free again at once after its pull zone was deleted.
- With `feat/a-b` on its name, `feat/a_b` got `feat-a-b-1d993f-{site}`, and `Main` got `main-eb814b-{site}` without any deployment of `main`. Both kept their URLs on a second deploy.
- The teardown of `feat/a-b` removed only its own pull zone, `feat/a_b` kept its hash on the next deploy, and `feat/a.b` then got the name, now free.
- Two branches that claimed the same name at the same moment each got a pull zone, one with the name and one with its hash, five times out of five.

A branch pull zone outlives its branch when the teardown does not run or fails, and its releases stay too, since a pull zone serves one and deployments name the others. The scheduled clean-up removes the pull zone no branch or tag of the repository maps to, by its name or by its name with the hash, and counts a deployment of a branch that is gone as none. It only takes a pull zone that serves a release of its own site, since another site's name can end in this one's, and it stops when GitHub's list lacks the default branch. Measured on bunny.net on 2026-12-14, with GitHub as the stand-in of `actions/try`: with `feat/gone` no longer among the branches, its pull zone and its release were deleted; the pull zones of `main` and `feat/alive` stayed, as did a release of `feat/alive` without a deployment that its pull zone served, and the pull zone `main-x-{site}` of a second site named `x-{site}`. A list without `main` deleted nothing.

Several pull zones can point at the same release. Measured on bunny.net on 2026-11-23: one middleware script served two pull zones at once, each from its own storage zone, and the script's `LinkedPullZones` listed both.

## API key

The tool calls bunny.net's API for pull zones, storage zones and Edge Scripts, and nothing else of the account, so a scoped API key with Read, Create, Update and Delete on those three products is enough. It cannot be limited to chosen resources, since every release is made of new ones, and a scoped key that makes or lists resources counts for the whole product.

Measured on bunny.net on 2026-12-14, with a scoped key that had those twelve permissions for all resources: a deploy of a site with a script, a second deploy, a rollback that set a secret, a clean-up, the clean-up of orphans and a teardown all passed and left nothing. That covers the calls bunny.net's documentation names no permission for: reading one pull zone, Force SSL, and a script's code. The storage zone's password came back as for the account key, so the upload worked. The key was refused on DNS zones, billing, video libraries and statistics with 403, and on the scoped keys themselves with 401. A key without the Edge Script permissions deployed a site without a script, and failed in the teardown on listing scripts with 403, after the pull zones were deleted. A deleted key was refused at once with 401.

## Release steps

1. **Build** the site.
2. **Create the release's storage zone and script** at the same time, since neither needs the other. Set the storage zone's region, tier and replication regions, and its 404 page (see 404 page).
3. **Create the release pull zone** with the storage zone as its origin and the script as its middleware, its settings (see Pull zone settings) and its `noindex` rule (see Resources). While it is made:
   - **upload `dist/client`** to the root of the zone, keeping paths, and under the site's `base` when it has one (see below). A new zone can refuse uploads for a few seconds, so retry the first one;
   - **set the script's code, variables and secrets**, and publish it.
4. **Check the release pull zone.** The branch pull zone switches only when this passes.
5. **Switch the branch pull zone** to the release (see below), making it on the branch's first deploy, and check it.

A check reads `.bunny/release.json` at the root of the release's storage zone through the pull zone: it names the release and nothing else, since it is public, so it tells two builds of one commit apart without showing the commit or when it was deployed.

A rollback switches a branch pull zone to an earlier release that still exists. No file is uploaded and no hostname moves.

A release's zone starts empty, so no file of an earlier build is left behind. That matters for a site with on-demand routes: the script asks storage first for every GET and HEAD, so a leftover file would win over an on-demand route on the same path.

Measured on bunny.net on 2026-11-20: a new storage zone on the Edge tier in DE accepted its first upload after 1.3 to 4.8 s, and 30 files (116 KB) took 10 to 15 s to upload, eight at a time. On 2026-11-23, after a storage zone was deleted, creating one with the same name was refused with `storagezone.name_taken` ("currently being deleted") for the 10 minutes tried. Since every build has a name of its own, a new deploy never asks for a name that is being deleted.

## Calls that fail

A call to bunny.net's API can fail without bunny.net refusing it: the connection breaks, or it answers 429 or a 5xx. Try again, up to five times with a second more between tries, where sending the call twice cannot do harm:

- A 429, for any call: bunny.net did not carry it out.
- A call whose connection was never made, for any call: nothing was sent.
- A broken connection or a 5xx, for a GET and a DELETE only. A POST or PUT may have been carried out before its answer was lost, and sending it again could make a second pull zone, or be refused as a name that is taken.
- A DELETE that is sent again and answers 404 counts as done: an earlier try removed it.
- An upload to a storage zone, on any failure: writing the same file twice leaves the same file.

A call that fails for good fails the deploy. Before the switch nothing changed for visitors; a switch that fails goes back to the release it had.

Measured on 2026-12-15 with a stand-in for `fetch`: thirteen sequences of failures and answers gave the calls and outcomes above. On bunny.net a deploy and a teardown passed with the change, and one deploy in about sixty earlier that day had stopped on `fetch failed`.

## Switching a pull zone

Switching a pull zone to a release is one `POST /pullzone/{id}` that sets `OriginType: 2`, `StorageZoneId` and `MiddlewareScriptId` together. The script holds the release's headers and redirects, so they switch in that call too. The pull zone is then purged, and the tool checks it until it answers with the new release.

Measured on bunny.net on 2026-11-23, with every request reaching edge servers in DE:

- Without `OriginType: 2` in the body, the call answered 204 and kept the old storage zone, while the script changed.
- Without a purge, the edge did not follow the change predictably. Once the script changed after 33 s while the storage zone was still the old one after 12 minutes. Once neither changed in 120 s. Requests had unique query strings, so no cached file was involved.
- With all three fields in one call and a purge after it, seven switches never answered a script with another release's storage zone, polled from six threads every 100 ms (about 4,500 requests). The new pair answered 2 to 7 s after the call, and old and new pairs overlapped across edge servers for at most 0.5 s.

Untested: switching from other regions.

The purge follows the switch at once, without a wait or a second purge. Measured through the cache on 2026-12-14: 30 switches between two releases, five pages polled every 150 ms without a query string until 30 s after the purge, 26,503 responses from four edge servers in France and the UK. No page had a header of the other release, none lacked a header, and none was mismatched after 30 s. The new release answered 0.3 to 5.1 s after the purge. That site's headers came from edge rules then; with the headers in the script it is not measured again.

A call of the switch can fail after others of it landed. Then put back the release the pull zone served before, purge, and fail.

## Pull zone settings

Required for every site:

| Setting | Value | Why |
| --- | --- | --- |
| Smart Cache | off | It replaces every `Cache-Control` on HTML and JSON with `no-cache`. |
| Cache expiration | respect the origin (`CacheControlMaxAgeOverride: -1`) | Otherwise a fixed time overrides every header the script sets, and a rendered page that sets cookies or differs per visitor is served to everyone. A zone created through the API had 30 days. |
| Query strings | not ignored | Otherwise every query gets the first cached response. |
| Disable cookies | off | It strips every `Set-Cookie`. |
| Cache per hostname | on (`EnableHostnameVary: true`) | Otherwise the site's own hostname gets a page cached with the `noindex` of the `b-cdn.net` hostname (see Resources). |
| Cache slicing ("Optimize for video") | off (`EnableCacheSlice: false`) | On by default for a storage origin. With it on, a page on a path without an extension (`/about/`, `/about`), a `.txt` and a `.png` got no `ETag`, so they could never answer 304. With it off, every URL had one (2026-11-24). |

Leave "cache error responses" off, unless the site wants errors cached.

Force SSL on the `b-cdn.net` hostname, as `bunny sites` does.

## 404 page

Set `Custom404FilePath` to `/404.html` on the release's storage zone when the build has a `404.html`, else leave it empty; `Rewrite404To200` off. Storage then answers a missing path with that page and status 404, and the script passes it on, with the headers of `/404`. The setting belongs to the storage zone, so it switches with the release. Without it, a missing path got bunny.net's own 404 page.

A site without on-demand routes needs no other setting: it has the same script.

## Base

With `base: '/docs'`, Astro writes `dist/client` without the `docs` folder, but every URL the site links to starts with `/docs/`. Upload `dist/client` to `docs/` in the release's storage zone, so stored paths match the URLs and the script strips nothing for storage. The manifest names the base in `astroAdapterBunny.base`.

- `Custom404FilePath` becomes `/docs/404.html`.
- A path outside the base finds nothing in storage and answers the 404 page.
- A path in `_headers` and `_redirects` is the path a visitor asks for, so it starts with the base. Astro answers one of its own redirects with the target as written, without the base.

Measured on bunny.net on 2026-11-15: a build with `base: '/docs'` uploaded under `docs/` passed 14 checks. On 2026-12-21 a site without on-demand routes with that base answered its pages, files, 404 page, headers, redirects and trailing slash redirect under `/docs/`.

## Trailing slash

With `trailingSlash` set to `'always'` or `'never'`, the script redirects a path in the wrong form with 301 (308 for other methods), as Astro does for the pages it renders. It skips `/`, files with an extension, and the build's files without one, such as `/CNAME`. The query string goes along. A deploy has nothing to do for it.

## Redirects

The script answers the site's redirects; a deploy has nothing to do for them. The adapter sets `build.redirects: false`, so Astro writes no meta refresh pages.

A site lists its own in `public/_redirects`, one per line:

```
# source destination [status]
/old-page /new-page
/blog/:slug /articles/:slug 302
/docs/* https://docs.example.com/:splat
```

- A source takes `:name` for part of a path segment and one `*` at its end. The destination gets them back as `:name` and `:splat`. `/docs/*` also matches `/docs`, with an empty `:splat`.
- A source matches with and without a trailing slash, and is written as it reads: `/café` matches a request for `/caf%C3%A9`.
- The first line that matches answers, before a file or a route on the same path.
- The status is 301, 302, 303, 307 or 308. Without one it is 301 for a GET or HEAD and 308 for any other method, as in Astro.
- The query string goes along, unless the destination has its own.
- A status that rewrites, such as 200 or 404, and conditions are not supported. The build fails on a line it cannot read.

Astro's own `redirects` come after the site's lines: Astro answers them in the script.

A redirect answers `Cache-Control: private, no-store`, so the script runs for every request to one.

Measured on bunny.net on 2026-12-21: a splat, a param, a line with and without a status, and one of Astro's redirects answered 302, 307, 301 and, to a POST, 308, with the splat, the param and the query string filled in, and the site's own line won over Astro's for the same path. On 2026-12-22: `/go/*` answered `/go` with an empty `:splat`, `/café` matched a request for `/caf%C3%A9` and redirected to it as `/caf%C3%A9`, and a page got both `Link` values of its `_headers`.

## Headers

The script sets the site's headers; a deploy has nothing to do for them.

A site lists its own in `public/_headers`. Each block is a path and its indented headers:

```
/*
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin

/embed/*
  ! X-Frame-Options

/about
  X-Robots-Tag: noindex
```

- A path takes `*` and `:name`. Any other path is exact, and matches a page with and without its trailing slash and as its `.html` file. A path is written as it reads, as in `_redirects`.
- A response gets the headers of every path that matches, from general to specific: `/*`, then the other patterns, shortest first, then the exact path. Where two set the same header, the more specific one wins. A header a path names more than once, such as `Link`, is sent with every value.
- A line `! Name` under a path leaves that header off the path, as in Netlify's and Cloudflare's `_headers`.
- A header the response already has stays, so a route that sets its own keeps it. `Cache-Control` and `Content-Type` are set before these, so a line for them does nothing on a stored file.
- The 404 page storage answers for a missing path gets the headers of `/404`.
- The build fails on a line that is neither a path starting with `/` nor an indented header line, such as a full URL or a header without a colon.

With `security.csp`, the adapter writes no `<meta>` policy into prerendered pages. Astro hands it each page's Content-Security-Policy, which the build puts under that page's path. It replaces a policy of the site's own in `_headers`, on that path or through a pattern, since a browser enforces every policy it gets and only Astro's has the hashes of the page's scripts and styles. The build warns when that happens; extra directives go in `security.csp`. An on-demand page sends its own policy. Every page has its own entry, looked up in one step, so the number of pages is limited only by the size of the script (see Build output).

A header is set before the response is cached, so it is cached with it. The table is part of the script, so it switches with the release.

Measured on bunny.net on 2026-12-21, on a site without on-demand routes with `security.csp`: every page answered with its own policy and the headers of `/*`, from the origin and from the cache; a path with `! Name` lacked that header; a file got the headers of `/*` only; a missing path got the 404 page with the policy of `/404`; and `/_headers` and `/_redirects` answered 404. On a site with on-demand routes, a stored page, a file, a redirect and a rendered 404 got the headers of `/*`.

Not measured: a site with hundreds of pages, where the table adds about the size of the policies to the script.

## Script variables

- **Secrets** from `astro:env` (`access: 'secret'`) and anything read through `process.env` at runtime are script variables.
- A script takes 128 variables (129 breaks startup), 2 KB per value at runtime, and the API refuses values over 4,096 characters. About 242 to 254 KB of values in total answered 431.
- Variables belong to a script, and every release has its own script, so the tool sets them all on every deploy. A rollback brings back the values the earlier release had, including ones revoked since, unless it sets the current ones on that script and publishes it before switching. Measured on bunny.net on 2026-11-27: publishing an earlier release's script with a changed variable, and no new code, served the new value after the switch.

## Optional

- **Custom error page:** the pull zone setting "Show custom error pages" takes one HTML page, at most 25,000 characters, for bunny.net's own error pages, with variables such as `{{status_code}}`. Whether it also replaces a 404 or 500 that the script answers is untested. A prerendered `500.html` could go there when it fits.
- **Hostname redirect:** an edge rule from the `b-cdn.net` hostname to the site's own domain, made by hand.
