import { withRenderedCacheControl } from "./cache-control.ts";

/** The headers of one path of the site: the ones to set and the ones `! Name` leaves off. */
export type HeaderBlock = {
  set: [name: string, value: string][];
  unset: string[];
};

export type Redirect = {
  /** A regular expression for the whole path, with a named group per `:name` and `splat` for a `*`. */
  pattern: string;
  /** The path or URL to go to, with `:name` and `:splat` to fill in. */
  destination: string;
  status?: number;
};

/**
 * What the build read from the site's `_headers` and `_redirects` and from
 * Astro, written into the script. The script has no file system, and a
 * release's script and files switch together, so a page never gets the
 * headers of another release.
 */
export type Site = {
  headers: {
    /** Paths with `*` or `:name`, from general to specific. */
    patterns: (HeaderBlock & { pattern: string })[];
    /** Every other path, without a trailing slash, for one lookup per request. */
    exact: Record<string, HeaderBlock>;
  };
  /** In the order they apply: the first that matches answers. */
  redirects: Redirect[];
  /** What Astro itself knows in a site with on-demand routes, for the script of a site without. */
  static?: {
    trailingSlash: "always" | "never" | "ignore";
    /** Without a trailing slash, so empty for a site at the root. */
    base: string;
    assetsDir: string;
    /** The files without an extension, such as /CNAME, which are not pages. */
    files: string[];
  };
};

// The build puts the site in place of this name when it bundles the script.
declare const __ASTRO_ADAPTER_BUNNY_SITE__: Site | undefined;

export const site: Site =
  typeof __ASTRO_ADAPTER_BUNNY_SITE__ === "undefined"
    ? { headers: { patterns: [], exact: {} }, redirects: [] }
    : __ASTRO_ADAPTER_BUNNY_SITE__;

const headerPatterns = site.headers.patterns.map((block) => ({
  ...block,
  regexp: new RegExp(block.pattern),
}));
const redirects = site.redirects.map((redirect) => ({
  ...redirect,
  regexp: new RegExp(redirect.pattern),
}));

const withoutTrailingSlash = (pathname: string) => pathname.replace(/(.)\/$/, "$1");

/** The path headers are kept under: a page answers with and without a trailing slash, and on its file. */
export const toHeadersPath = (pathname: string) =>
  withoutTrailingSlash(pathname.replace(/\/index\.html$/, "/").replace(/\.html$/, ""));

/**
 * Adds the headers the site and Astro give a path to a response that has none
 * of its own, so a route's own header stays. A more specific path wins over a
 * general one, and `! Name` leaves a header off its path.
 */
export function withSiteHeaders(response: Response, pathname: string): Response {
  const path = toHeadersPath(pathname);
  const wanted = new Map<string, [name: string, value: string]>();

  const blocks = [
    ...headerPatterns.filter(({ regexp }) => regexp.test(path)),
    site.headers.exact[path],
  ];
  for (const block of blocks) {
    if (!block) {
      continue;
    }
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

/**
 * The site's redirect for a request, if it has one. Without a status it is
 * 301 for a GET and 308 for any other method, as Astro's own redirects are.
 * The query string goes along unless the destination has its own.
 */
export function siteRedirect(request: Request): Response | undefined {
  const url = new URL(request.url);
  const path = withoutTrailingSlash(url.pathname);

  for (const { regexp, destination, status } of redirects) {
    const match = regexp.exec(path);
    if (!match) {
      continue;
    }

    let location = destination.replace(/:(\w+)/g, (name, key: string) => match.groups?.[key] ?? name);
    if (url.search && !location.includes("?")) {
      location += url.search;
    }

    let code = status;
    if (!code) {
      code = ["GET", "HEAD"].includes(request.method) ? 301 : 308;
    }
    return withRenderedCacheControl(new Response(null, { status: code, headers: { location } }));
  }

  return undefined;
}
