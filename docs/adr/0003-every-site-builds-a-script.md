---
status: accepted
date: 2026-10-28, rewritten 2026-11-13 and 2026-12-20
---

# Every site builds a script

## Context and problem statement

`setAdapter()` forces `buildOutput: 'server'` unless the adapter passes another value. With that default, a fully prerendered site gets Astro's whole server bundle. Astro hands the build output the project needs to `astro:config:done`, so an adapter can pass it back.

With `buildOutput: 'static'`, Astro writes the client files to `outDir` and the server files to `outDir` too, unless the adapter sets `preserveBuildClientDir` and `preserveBuildServerDir`. Astro reports a prerendered site with a `server:defer` island as `static`, but still emits a server entry for it. `astro:build:done` does not say whether a server was built; `astro:build:ssr` only runs when Astro emits a server chunk.

Built with Astro 7.4 on 2026-11-13, with both preserve flags set:

- A site with only prerendered pages wrote `dist/client` and an empty `dist/server`, and `astro:build:ssr` did not run.
- The same site with a `server:defer` island wrote `dist/server/entry.mjs`, and `astro:build:ssr` ran.
- Without `preserveBuildServerDir`, that island site wrote `entry.mjs` straight into `dist/`.

A site without on-demand routes still has behavior that is not in its files: the headers of its paths, such as a Content-Security-Policy per prerendered page, its redirects, its trailing slash form, `Cache-Control` and the content type of some extensions. Without a script, a pull zone can only get that from edge rules, of which it takes 50. A site with a policy per page went past that, and bunny.net's support advised an Edge Script for it (2026-12-19).

## Considered options

- **No script for a static site, and edge rules for its behavior.** No script to pay for, but the site's size is capped by the 50 rules, a static site and a site with a script behave differently, and the deploy has to know Astro's rules.
- **Astro's server bundle for every site.** One script, but a static site carries a renderer it never uses.
- **A script for every site: Astro's server bundle when Astro built one, and a small script of the adapter's own when it did not.**

## Decision outcome

The third. The adapter passes Astro's `buildOutput` back with `preserveBuildClientDir` and `preserveBuildServerDir`, records when `astro:build:ssr` runs, and always writes `dist/index.js`. When Astro built a server, it is Astro's server entry in one file. When it did not, it is the adapter's static script, which has no Astro in it: storage answers every request, and the script answers the site's redirects and the trailing slash redirect, and gives each stored response its headers, `Cache-Control` and content type. What Astro knows in the other script, the static script gets from the build: the trailing slash form, the base, the assets folder and the files without an extension.

### Consequences

- Good: a site behaves the same with and without on-demand routes, and no part of its behavior depends on edge rules.
- Good: a deploy has one shape: files, a script and a pull zone that links them.
- Good: a static site with a server island still gets Astro's script.
- Bad: every site pays for Edge Scripting. A stored response is cached, so the script runs for a cache miss and for a redirect, not for a hit.
- Bad: the static script repeats rules Astro has in its own server, such as the trailing slash redirect, which have to follow Astro by hand.
- Bad: the static script does not rewrite a page's path to its file, so `build.format` `'file'` and `'preserve'` are untested on a site without on-demand routes.
- Bad: relying on `astro:build:ssr` to signal a server build follows Astro's code, not its documented contract. The official Vercel adapter (11.0) relies on it the same way.

### Confirmation

The three builds above. On bunny.net on 2026-12-20, a site without on-demand routes built a script of 18 kB, and through a pull zone its pages, files and 404 page answered with their headers and `Cache-Control`, from the origin and from the cache, its redirects answered, and a request to it took 0.09 to 0.15 s past the cache and 0.05 s from it.
