---
status: accepted
date: 2026-10-28, rewritten 2026-11-13, 2026-12-20 and 2026-12-21
---

# Every site builds a script

## Context and problem statement

`setAdapter()` forces `buildOutput: 'server'` unless the adapter passes another value, so a fully prerendered site gets Astro's server bundle too. Astro hands the build output the project needs to `astro:config:done`, so an adapter can pass it back and leave a static site without a script.

A site without on-demand routes still has behavior that is not in its files: the headers of its paths, such as a Content-Security-Policy per prerendered page, its redirects, its trailing slash form, `Cache-Control` and the content type of some extensions. Without a script, a pull zone can only get that from edge rules, of which it takes 50. A site with a policy per page went past that, and bunny.net's support advised an Edge Script for it (2026-12-19).

## Considered options

- **No script for a static site, and edge rules for its behavior.** No script to pay for, but the site's size is capped by the 50 rules, a static site and a site with a script behave differently, and the deploy has to know Astro's rules.
- **A small script of the adapter's own for a static site.** A script of 18 kB, but it repeats rules Astro has in its server, such as the trailing slash redirect and the redirects, and a build has two shapes to keep the same.
- **Astro's server bundle for every site.**

## Decision outcome

The third. The adapter always declares `buildOutput: 'server'`, so every build has a server entry, and bundles it into `dist/index.js`. There is one script and one code path: storage answers a prerendered page and the script gives it its headers, and Astro answers the redirects and the trailing slash, whether or not the site has on-demand routes.

### Consequences

- Good: a site behaves the same with and without on-demand routes, and no part of its behavior depends on edge rules.
- Good: a build and a deploy have one shape: files, a script and a pull zone that links them.
- Good: nothing of Astro's routing is copied into the adapter.
- Bad: every site pays for Edge Scripting. A stored response is cached, so the script runs for a cache miss and for a redirect, not for a hit.
- Bad: a site without on-demand routes carries Astro's renderer, which it never uses: 429 kB for a site of three pages.

### Confirmation

On bunny.net on 2026-12-21, a site of three prerendered pages and no on-demand route built a script of 429 kB. Through a pull zone its pages, files and 404 page answered with their headers and `Cache-Control`, from the origin and from the cache, and its redirects and trailing slash redirect answered. In two runs of five requests, one past the cache took 0.13 to 0.40 s and one from it 0.04 to 0.18 s.
