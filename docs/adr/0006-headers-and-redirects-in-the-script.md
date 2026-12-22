---
status: accepted
date: 2026-10-28, rewritten 2026-11-15, 2026-11-17, 2026-11-25, 2026-12-20 and 2026-12-21
---

# Headers and redirects are set by the script

## Context and problem statement

Cloudflare and Netlify read `public/_headers` and `public/_redirects` to add headers to stored files and redirect paths without code. bunny.net's documentation does not mention either file (searched on 2026-10-28), so a pull zone serves them as ordinary files.

By default Astro writes a redirect from its `redirects` config to a prerendered page as an HTML page with a meta refresh, which answers 200. The official Node, Vercel and Cloudflare adapters set `build.redirects: false` and answer a real 301 or 308. `build.redirects: false` only drops redirect routes; i18n fallbacks still get their meta refresh page. Astro's own redirect keeps a configured status only when the target is a route, and answers 301, or 308 for other methods, otherwise. It fills the source's params into a string target, leaves an object's `destination` as written, and adds a trailing slash to a route target for `trailingSlash: 'always'` (read in Astro 7.4's `resolveRedirectTarget` and `computeRedirectStatus`, which it does not export).

With `security.csp`, Astro puts each prerendered page's policy in a `<meta>` tag, unless the adapter declares `staticHeaders`; then Astro leaves the tag out and hands the adapter each page's headers in `routeToHeaders`. The CSP specification ignores some directives in a `<meta>` tag, such as `frame-ancestors`. The official adapters differ: Cloudflare's does not declare `staticHeaders`, Netlify's writes an entry per route into its deploy config, and Node's keeps the policies in a file its server reads and looks a page up by its route.

bunny.net has edge rules that redirect and set response headers. A pull zone takes 50 of them, 5 triggers per rule and 5 URL patterns per trigger. Every distinct policy needs a rule of its own, and Astro gives every page with its own inline scripts or styles its own policy, so the rules grow with the site. A rule set to 307 or 308 answered 301, a parameter held only a whole path segment, and rules belong to a pull zone, so they could not switch in the same call as a release: a page of a new release got the old release's header for seconds (measured on 2026-11-15 and 2026-11-30). Asked how to set a header per path on stored files, bunny.net's support advised an Edge Script (2026-12-19).

A middleware script's origin hooks run before a response is cached, so a header the script sets is cached with the response.

## Considered options

- **Keep the policy in a `<meta>` tag and Astro's meta refresh pages.** Nothing to build, but `frame-ancestors` is lost, a redirect answers 200, and a site's own headers have no place.
- **Files a deploy tool turns into edge rules.** No script needed for a static site, but capped at 50 rules, apart from the release, and with the limits above.
- **The build reads the headers and redirects and writes them into the script.**

## Decision outcome

The third. The site's own `public/_headers` and `public/_redirects` stay the input, since both are a convention people know from other hosts. At build the adapter reads them from the client build, removes them from it so they are not served, adds each prerendered page's Content-Security-Policy from `routeToHeaders` under the page's path, and writes the result into `dist/index.js` as a table. A script has no file system, and a table in the script switches with the release.

**Headers.** `_headers` has a path on its own line and its indented `Name: value` lines. A path takes `*` and `:name`. A response gets the headers of every path that matches, from general to specific: `/*`, then the other patterns, shortest first, then the exact path, which is looked up in one step however many pages there are. A header a path names more than once is sent with every value. `! Name` leaves a header off its path. The build fails on any other line. A header the response already has stays, so a route's own header wins. Astro's policy for a page replaces one of the site's own, and the build warns about it: a browser enforces both, and only Astro's has the hashes of the page. Other headers Astro saw while prerendering, such as an i18n fallback's `Location`, are left out. The 404 page storage answers for a missing path gets the headers of `/404`.

**Redirects.** `_redirects` has `source destination [status]` per line and `#` for a comment. A source takes `:name` for part of a path segment and one `*` at its end, which the destination gets back as `:name` and `:splat`. The first line that matches answers, before a file or a route on the same path. The status is 301, 302, 303, 307 or 308 as written; without one it is 301 for a GET or HEAD and 308 for any other method, as in Astro. The query string goes along unless the destination has its own. Statuses that rewrite, such as 200 and 404, and conditions are not supported; the build fails on a line it cannot read. Astro's `redirects` are answered by Astro in the script, after the site's own lines.

### Consequences

- Good: no limit of 50, and a page's policy, the site's headers and its redirects switch with the release, in the same call.
- Good: a prerendered page gets its policy as a header, so `frame-ancestors` is not lost.
- Good: redirects answer the status they were given, also 307 and 308, and 308 for a POST.
- Good: a site moving from Cloudflare or Netlify keeps its files.
- Good: the deploy knows nothing of headers or redirects.
- Bad: a parser and a matcher of our own, for a part of the syntax other hosts take.
- Bad: every site needs a script, and the table grows the script with the number of pages.
- Bad: a redirect is not cached, so the script runs for every request to one.

### Confirmation

On bunny.net on 2026-12-21, a site without on-demand routes with `security.csp`, a `_headers` with `/*` and an exact path with `! Name`, and a `_redirects` with a splat, a param, a status and no status: every page answered with its own policy and the site's headers, from the origin and from the cache; the path with `! Name` lacked that header; a file got the headers of `/*` only; a missing path got the 404 page with the policy of `/404`; the redirects answered 302, 307 and 301, and 308 to a POST, with the splat, the param and the query string filled in; the site's own line won over Astro's redirect for the same path; and `/_headers` and `/_redirects` answered 404. The same with `base: '/docs'`. A site with on-demand routes answered its `_headers` on a stored page, a file, a redirect and a rendered 404. After a rollback, a page answered with the headers and redirects of the earlier release, past the cache and from it.
