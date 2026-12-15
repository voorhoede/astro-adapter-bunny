# Deploy specification

What a deploy tool has to do to publish a site built with this adapter. The adapter only builds; everything below happens outside the build.

## Build output

| Path | When | What it is |
| --- | --- | --- |
| `dist/client/` | always | Every file the site serves: prerendered pages, `public/` files and `/_astro/*` assets. |
| `dist/index.js` | only when the site has a server | The Edge Script, one plain ES module. A fully static site has none. |
| `dist/client/_redirects` | when the project has `redirects` or `public/_redirects` | The site's own lines first, then Astro's redirects in the `_redirects` format. |
| `dist/client/_headers` | when a prerendered page has a Content-Security-Policy or the site has `public/_headers` | The site's own lines first, then each prerendered page's Content-Security-Policy in the `_headers` format. |
| `dist/server/` | sometimes | Astro's own server build. Not deployed. |
| `.bunny/build.json` | always | The build manifest (see below), at the project root. A build output, so keep it out of version control. |

A custom `outDir` replaces `dist`.

## Build manifest

`.bunny/build.json` uses the shape bunny.net's own adapters write and its CLI reads, so a deploy tool needs to know nothing about Astro:

| Field | Meaning |
| --- | --- |
| `manifestVersion` | `1`. |
| `adapter`, `framework` | Package names and versions. |
| `kind` | `ssr` when there is a script, `static` when the build is files only. |
| `script` | Only for `ssr`: `entry` (`dist/index.js`), `type` (`middleware`) and `bytes`. |
| `assets.dir` | The folder to upload, `dist/client`. |
| `requires.pullZone` | Only for `ssr`: `disableCookies: false` and `enableSmartCache: false`. |
| `requires.env` | Only for `ssr`: every `astro:env` secret, with `secret: true`, and `optional: true` when it is optional or has a default. |
| `dev.command` | Only for `ssr`: `astro dev`. |
| `astroAdapterBunny` | Our own fields, under one key: `trailingSlash`, `base`, `buildFormat`, `assetsDir`, `redirects` (the path of `dist/client/_redirects`, when it exists), `headers` (the path of `dist/client/_headers`, when it exists). |

Paths are relative to the project root and use forward slashes. bunny.net's contract says its CLI ignores fields it does not know; whether its CLI accepts this manifest is untested.

## Resources

A release is one build of one commit, and is not changed once deployed. A rebuild of the same commit, such as for changed content, makes a release of its own:

- **A storage zone** that holds the release's `dist/client` at its root, named after the release and the site, such as `3f9a1c2e-docs-voorhoede`. The release part is eight hex characters of a hash of the workflow run's id and attempt, so a name is never used twice. The GitHub deployment records its commit.
- **A middleware Edge Script** with the release's `dist/index.js` and its variables and secrets, named like the zone, only for sites with `dist/index.js`. A script keeps the type it was created with, so it has to be created as a middleware script, not a standalone one.
- **A release pull zone**, named like the zone, with the storage zone as its origin and the script as its middleware. It points at its release for as long as the release exists, so the release's URL never changes. A rollback copies its rules to a branch pull zone.

The storage zone and the script do not refer to each other; only a pull zone links them. So the release pull zone can be made only once both exist.

Two more kinds of pull zone move between releases, pointing at one by its storage zone and its script:

- **A branch pull zone** per branch that deploys, which serves as that branch's preview and moves to its newest release.
Production is the branch pull zone of the production branch; the site's custom hostnames go on it, added once by hand. A switch sends only the fields it sets, so hostnames stay. Measured on bunny.net on 2026-11-30: a custom hostname on a branch pull zone kept its settings through a deploy and a rollback, and after the rollback served the release the branch pointed at.

Every `b-cdn.net` hostname stays out of search engines, except production's while the site has no hostname of its own: then it is the site's only address, and with one it is a second address for the same pages. So each pull zone but that one gets a rule that sets `X-Robots-Tag: noindex` on every URL of its own `b-cdn.net` hostname. The rule matches no other hostname, so a hostname of the site's own on the same pull zone is never touched, and a rollback leaves the rule out when it copies a release's rules. Whether a branch is production is the `production` input, which defaults to the default branch; whether the site has a hostname of its own is read from the pull zone's hostnames on every switch. Measured on bunny.net on 2026-12-15: the URL of a pull request's branch, of a second build of `main` with `production: false` and of every release answered with the header, and production's did not. So a deploy has to follow the adding of a hostname. After a hostname was added to production's pull zone, the header came with the next deploy, on the `b-cdn.net` hostname only, and stayed through a rollback; a request with the added hostname got none. After the hostname was removed, the next deploy removed the rule.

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
2. **Create the release's storage zone and script** at the same time, since neither needs the other. Set the storage zone's region, tier and replication regions, and its 404 page (see Static sites). Make the script only when `dist/index.js` exists.
3. **Create the release pull zone** with the storage zone as its origin and the script as its middleware, its settings and its rules (see below). While it is made:
   - **upload `dist/client`** to the root of the zone, keeping paths, and under the site's `base` when it has one (see below). A new zone can refuse uploads for a few seconds, so retry the first one;
   - **set the script's code, variables and secrets**, and publish it.
4. **Check the release pull zone.** The branch pull zone switches only when this passes.
5. **Switch the branch pull zone** to the release (see below), making it on the branch's first deploy, and check it.

A check reads `.bunny/release.json` at the root of the release's storage zone through the pull zone: it names the release and nothing else, since it is public, so it tells two builds of one commit apart without showing the commit or when it was deployed.

A rollback switches a branch pull zone to an earlier release that still exists. No file is uploaded and no hostname moves.

A release's zone starts empty, so no file of an earlier build is left behind. That matters for a site with a script: the script asks storage first for every GET and HEAD, so a leftover file would win over an on-demand route on the same path.

Measured on bunny.net on 2026-11-20: a new storage zone on the Edge tier in DE accepted its first upload after 1.3 to 4.8 s, and 30 files (116 KB) took 10 to 15 s to upload, eight at a time. On 2026-11-23, after a storage zone was deleted, creating one with the same name was refused with `storagezone.name_taken` ("currently being deleted") for the 10 minutes tried. Since every build has a name of its own, a new deploy never asks for a name that is being deleted.

## Calls that fail

A call to bunny.net's API can fail without bunny.net refusing it: the connection breaks, or it answers 429 or a 5xx. Try again, up to five times with a second more between tries, where sending the call twice cannot do harm:

- A 429, for any call: bunny.net did not carry it out.
- A call whose connection was never made, for any call: nothing was sent.
- A broken connection or a 5xx, for a GET and a DELETE only. A POST or PUT may have been carried out before its answer was lost, and sending it again could make a second pull zone or edge rule, or be refused as a name that is taken.
- A DELETE that is sent again and answers 404 counts as done: an earlier try removed it.
- An upload to a storage zone, on any failure: writing the same file twice leaves the same file.

A call that fails for good fails the deploy. Before the switch nothing changed for visitors; a switch that fails goes back to the release it had.

Measured on 2026-12-15 with a stand-in for `fetch`: thirteen sequences of failures and answers gave the calls and outcomes above. On bunny.net a deploy and a teardown passed with the change, and one deploy in about sixty earlier that day had stopped on `fetch failed`.

## Switching a pull zone

Switching a pull zone to a release is one `POST /pullzone/{id}` that sets `OriginType: 2`, `StorageZoneId` and `MiddlewareScriptId` together, sent at the same moment as the redirect and header rules of the release (see below). Then the rules the release no longer has are deleted, one at a time, and the pull zone is purged. The tool then checks the pull zone until it answers with the new release.

Measured on bunny.net on 2026-11-23, with every request reaching edge servers in DE:

- Without `OriginType: 2` in the body, the call answered 204 and kept the old storage zone, while the script changed.
- Without a purge, the edge did not follow the change predictably. Once the script changed after 33 s while the storage zone was still the old one after 12 minutes. Once neither changed in 120 s. Requests had unique query strings, so no cached file was involved.
- With all three fields in one call and a purge after it, seven switches never answered a script with another release's storage zone, polled from six threads every 100 ms (about 4,500 requests). The new pair answered 2 to 7 s after the call, and old and new pairs overlapped across edge servers for at most 0.5 s.

Untested: switching from other regions. A pull zone without a script, as a static site has, switched the same way: 30 switches on 2026-12-14, see below.

The redirect and header rules belong to the pull zone, not to the release, and bunny.net takes one rule per request and none in the pull zone's own call. So send the switch and every rule request at the same time, then purge. Measured on bunny.net on 2026-11-30, polling a page and its header every 100 ms: with the rules sent one after another, a page of the new release got the old release's header for 4.8 s in one switch of three; with everything sent at once, for 4.3 s in one switch of eight, and not at all in the other seven. The rest is how fast bunny.net spreads a change over its edge. Until it has, a prerendered page can get the Content-Security-Policy of the other release, which blocks its inline scripts and styles until the visitor reloads.

That poll used a new query string every time, so it went past the cache. bunny.net caches the header an edge rule sets together with the response: on 2026-11-30 a cached page kept the old value of a changed rule for 2 minutes, on two edge servers, while requests past the cache got the new value. A mismatched pair that lands in the cache would so stay until the next purge or the end of `s-maxage`. Measured through the cache on 2026-12-14: 30 switches between two releases of 14 rules each, five pages polled every 150 ms without a query string until 30 s after the purge, 26,503 responses from four edge servers in France and the UK. No page had a header of the other release, none lacked a header, and none was mismatched after 30 s. The new release answered 0.3 to 5.1 s after the purge. So the purge follows the switch at once, without a wait or a second purge. Not measured: other regions, and a site with a script.

A call of the switch can fail after others of it landed, such as a rule after the storage zone. Then put back the release and the rules the pull zone served before, purge, and fail. Measured on 2026-12-14: a switch with one rule bunny.net refuses ("At least one condition is required") went back to the previous storage zone and its 14 rules with their values.

## Pull zone settings

Required for every site with a script:

| Setting | Value | Why |
| --- | --- | --- |
| Smart Cache | off | It replaces every `Cache-Control` on HTML and JSON with `no-cache`. |
| Cache expiration | respect the origin (`CacheControlMaxAgeOverride: -1`) | Otherwise a fixed time overrides every header the script sets, and a rendered page that sets cookies or differs per visitor is served to everyone. A zone created through the API had 30 days. |
| Query strings | not ignored | Otherwise every query gets the first cached response. |
| Disable cookies | off | It strips every `Set-Cookie`. |
| Cache slicing ("Optimize for video") | off (`EnableCacheSlice: false`) | On by default for a storage origin. With it on, a page on a path without an extension (`/about/`, `/about`), a `.txt` and a `.png` got no `ETag`, so they could never answer 304. With it off, every URL had one (2026-11-24). |

Leave "cache error responses" off, unless the site wants errors cached.

Force SSL on the `b-cdn.net` hostname, as `bunny sites` does.

## Static sites

A site without `dist/index.js` has no script to set headers or answer 404s, so the zones take over. `bunny sites` caches everything at the edge for 30 days and purges on every release, and lets browsers revalidate:

- **Pull zone:** `CacheControlMaxAgeOverride: 2592000` and `CacheControlPublicMaxAgeOverride: 0`. Taken from `bunny sites`; untested on our zones.
- **Edge rule:** URL `*/_astro/*` sets the response header `Cache-Control: public, max-age=31536000, immutable`. When `build.assets` is not `_astro`, use that folder name. `bunny sites` instead gives browsers one day per extension (`css`, `js`, `svg`, `png`, `woff2` and more); a hashed folder can be cached for longer.
- **Storage zone 404:** `Custom404FilePath` set to `/404.html` on the release's storage zone when the build has a `404.html`, else empty; `Rewrite404To200` off. A site with a script needs it too when `404.astro` is prerendered: the script passes this page on for a path no route answers. The setting belongs to the storage zone, so it switches with the release.

Without settings, storage answered every file with `max-age=25600000`, and a missing path with bunny.net's own 404 page. Measured earlier: the `*/_astro/*` rule above, a second rule setting `public, max-age=0, must-revalidate` on every other URL, and `Custom404FilePath: /404.html` made a static site answer as a site with a script does.

A site with a script must not get the cache override or these rules: the script sets `Cache-Control` itself.

## Base

With `base: '/docs'`, Astro writes `dist/client` without the `docs` folder, but every URL the site links to starts with `/docs/`. Upload `dist/client` to `docs/` in the release's storage zone, so stored paths match the URLs; the script then strips nothing for storage, and a static site needs no rule for it. The manifest names the base in `astroAdapterBunny.base`.

- `Custom404FilePath` becomes `/docs/404.html`.
- A static site's asset rule matches `*/docs/_astro/*`.
- A path outside the base finds nothing in storage and answers the 404 page.
- `dist/client/_redirects` puts the base in front of each source. Astro answers a redirect with the target as written, without the base, and so does an edge rule made from the file.

Measured on bunny.net on 2026-11-15: a build with `base: '/docs'` uploaded under `docs/` passed 14 checks.

## Trailing slash

With `trailingSlash` set to `'always'` or `'never'`, the script redirects a path in the wrong form with 301 (308 for other methods), as Astro does for the pages it renders. It skips `/`, internal paths such as `/_astro/...`, files with an extension for `'always'`, and the files of the build.

A static site has no script. Edge rules can do part of it, measured on 2026-11-15:

- `'always'`: a URL trigger `pattern:^https?://[^/]+/.*[^/]$` together with a second trigger in "match none" mode for `pattern:^https?://.*/[^/]+%.%w+$` and the build's files without an extension, redirecting to `https://%{Url.Hostname}%{Url.Directory}%{Url.FileName}/`. It drops the query string; every path variable (`%{Path.0-}`, `%{Url.Path}`, `%{Request.Path}`) includes it.
- `'never'`: `pattern:^https?://[^/]+/.+/$` redirecting to `https://%{Url.Hostname}/%{Path.0-}` worked without a query string, but with one it redirected to the same URL, a loop. Do not use it until a rule can tell requests with a query apart.
- A duplicate trailing slash, `pattern:^https?://[^/]+/.-//+$`, collapsed to one.

## Redirects

The adapter sets `build.redirects: false`, so Astro writes no meta refresh pages, and writes Astro's `redirects` to `dist/client/_redirects`. On a site with a script, the script answers these redirects itself with a real 301 or 308, so edge rules are optional there: they answer before the script runs. A static site has no script, so without edge rules its redirects answer 404. Each line has a source, a target and a status, as Astro's own redirect answers a GET: a configured status only when the target is a route, and 301 otherwise:

```
/old /about 301
/old-blog/:slug /blog/:slug 301
/moved/* /docs/:splat 301
```

Translate each line into one edge rule with the action "Redirect to URL":

| Part | Edge rule |
| --- | --- |
| Source | A trigger on the request URL with a Lua pattern: `pattern:^https?://[^/]+` + the source + `/?$`. Escape `-`, `.`, `+`, `?`, `(`, `)`, `[`, `]`, `%`, `^` and `$` in the source with `%`. |
| `:param` in the source | `[^/]+` in the pattern. |
| `*` at the end of the source | `.*` in the pattern. |
| Target path | `https://%{Url.Hostname}` + the target. The API refuses a relative URL. |
| `:param` in the target | `%{Path.N}`, where `N` is the index of that segment in the source, counted from 0. |
| `:splat` in the target | `%{Path.N-}`, where `N` is the index of the `*` segment. |
| Target with a scheme (`https://...`) | Used as it is. |
| Status | `301` or `302`. bunny.net answers 301 for a rule set to 308 or 307, so map 308 to 301 and 307 to 302. |

Measured on bunny.net on 2026-11-15:

- A plain wildcard such as `*/old` also matched `/x/old`, and `*/old-blog/*` sent `/old-blog/a/b` to `/blog/a`. The anchored pattern matched `/exact` and `/exact/`, and not `/x/exact`, `/exactly` or `/seg/a/b`.
- Matching is case sensitive, as Astro's routes are.
- An edge rule redirect answers before the script runs, also on a path an on-demand route handles.
- A static target drops the query string, as Astro's own redirect does. A target ending in `%{Path.N}` kept it.
- A POST to a redirected path answers 301, so the browser repeats it as a GET. Astro itself answers 308 for a POST.

Limits:

- A pull zone has at most 50 edge rules by default. A static site's asset rule takes 1. bunny.net support can raise the limit.
- A parameter has to be a whole path segment. A source like `/old-:id` cannot become `%{Path.N}`.

Mark the rules the tool creates, for example by a fixed prefix in the description, and replace only those on every deploy. Leave rules the site owner added alone.

The adapter appends Astro's redirects to a site's own `public/_redirects`, so the site's lines come first. The file is uploaded with `dist/client` and is publicly readable unless the tool skips it.

## Headers

With `security.csp`, the adapter writes no `<meta>` policy into prerendered pages. It appends each page's Content-Security-Policy to `dist/client/_headers`, after the lines of a site's own `public/_headers`. Each block is a path and its indented headers:

```
/about
  Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-...'
```

Only the policy is listed: other headers Astro saw while prerendering, such as an i18n fallback's `Location`, are not. On-demand pages send their own policy.

Translate the file into edge rules with the action "Set response header", one group per header name. Every rule has the trigger "the response header is missing" (trigger "Response header", match none of `*`), which keeps a header a route sets itself:

- **The value of `/*`** goes on every URL. Its rule has no other trigger.
- **Every other value** gets a rule per wildcard path and a rule per 5 exact paths, with a URL trigger for those paths. Use the same anchored pattern as for redirects. A value only some paths have stays on those paths, however many there are.
- **A line `! Name`** under a path leaves that header off the path, as in Netlify's and Cloudflare's `_headers`. Every rule for that header gets a URL trigger that matches none of those paths. With the "missing" trigger and its own paths, a rule has room for 3 such triggers, so 15 paths.

Where two rules set the same header on one URL, the rule with the higher `OrderIndex` wins, whatever order they were made in, and the "missing" trigger looks at the response from the origin, not at a header an earlier rule set. So give the rules an `OrderIndex` from general to specific: the value of `/*`, then the other wildcard paths, shortest first, then the exact paths. A list of exceptions instead does not scale: a rule takes 5 triggers of 5 patterns, so about 20 paths with another value already break it.

Measured on bunny.net on 2026-11-27: two rules on one URL, created in both orders and with both `OrderIndex` values; and a build whose `_headers` has `/*` with a `frame-ancestors` policy and 21 pages with their own: every page got its own policy, every other file `frame-ancestors`, and an on-demand page kept its own. On a pull zone created moments before, the rules and the script answered about 20 seconds after the release file did.

bunny.net runs rules from the lowest `OrderIndex` up, takes 0 as "no index", and refuses a new rule whose index another rule has; an update is not checked ([ordering](https://bunny.net/docs/cdn/edge-rules/ordering.md)). So number the rules on the pull zone itself, in their own order, after the highest index any rule on it has, the site owner's included: no request then asks for an index that is taken, whatever order they arrive in, and the rules can go out together. Send the deletes of rules the release no longer has after those, one at a time. Measured on bunny.net on 2026-12-14:

- Numbered from 0, a deploy of 14 rules failed with "Order index must be unique", sent together and one after another.
- Numbered from 1 in place, a new rule in the middle of the list was refused, because the rule after it still had that index, and so was a new rule at the index of a rule deleted just before.
- A delete sent next to other requests undid them or was undone: rules deleted with 204 were back, and rules made with 201 were gone.
- Numbered after the highest index, with the deletes one at a time afterwards, 22 changes in a row landed as sent: rules added in the middle, removed, reordered, swapped and all replaced, with and without a rule of the site owner at index 3, up to 40 rules at once.
- 48 rules sent together never got a 429.

Measured on bunny.net on 2026-11-17 with `security.csp`: the edge rules made from the file set each prerendered page's own policy, two pages with different policies each got theirs, an on-demand page kept its own, and no prerendered page carried a `<meta>` policy.

Limits: every distinct value takes one edge rule, from the same 50 as the redirects.

## Script variables

- **Secrets** from `astro:env` (`access: 'secret'`) and anything read through `process.env` at runtime are script variables.
- A script takes 128 variables (129 breaks startup), 2 KB per value at runtime, and the API refuses values over 4,096 characters. About 242 to 254 KB of values in total answered 431.
- Variables belong to a script, and every release has its own script, so the tool sets them all on every deploy. A rollback brings back the values the earlier release had, including ones revoked since, unless it sets the current ones on that script and publishes it before switching. Measured on bunny.net on 2026-11-27: publishing an earlier release's script with a changed variable, and no new code, served the new value after the switch.

## Optional

- **Custom error page:** the pull zone setting "Show custom error pages" takes one HTML page, at most 25,000 characters, for bunny.net's own error pages, with variables such as `{{status_code}}`. Whether it also replaces a 404 or 500 that the script answers is untested. A prerendered `500.html` could go there when it fits.
- **Hostname redirect:** an edge rule from the `b-cdn.net` hostname to the site's own domain.
