import type { SiteHeaders } from "../../build/lib/site-headers.ts";

declare global {
  // Written in front of the script by the build, from the site's `_headers`.
  var __astroAdapterBunnyHeaders: SiteHeaders[] | undefined;
}

const blocks = () =>
  (globalThis.__astroAdapterBunnyHeaders ?? []).map((block) => ({
    ...block,
    regexp: new RegExp(block.pattern),
  }));

let compiled: ReturnType<typeof blocks> | undefined;

/**
 * Adds the headers `_headers` gives a path to a response that has none of
 * its own, the way the edge rules of a static site do. The script and the
 * storage zone of a release switch together, so a page never gets the
 * headers of another release, as edge rules on the pull zone briefly can.
 */
export function withSiteHeaders(response: Response, pathname: string): Response {
  compiled ??= blocks();
  const wanted = new Map<string, [string, string]>();

  for (const block of compiled) {
    if (!block.regexp.test(pathname)) continue;
    for (const [name, value] of block.set) {
      wanted.set(name.toLowerCase(), [name, value]);
    }
    for (const name of block.unset) {
      wanted.delete(name.toLowerCase());
    }
  }

  const missing = [...wanted.values()].filter(([name]) => !response.headers.has(name));
  if (missing.length === 0) {
    return response;
  }

  // A copy, because Response.redirect() has immutable headers and setting one throws.
  const copy = new Response(response.body, response);
  for (const [name, value] of missing) {
    copy.headers.set(name, value);
  }
  return copy;
}
