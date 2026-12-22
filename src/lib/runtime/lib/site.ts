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
};

// The build puts the site in place of this name when it bundles the script.
declare const __ASTRO_ADAPTER_BUNNY_SITE__: Site | undefined;

const site: Site =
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

// The site's files and Astro write paths as they read, such as /café; a request has /caf%C3%A9.
const decoded = (pathname: string) => {
  try {
    return decodeURI(pathname);
  } catch {
    return pathname;
  }
};

/** The path headers are kept under: a page answers with and without a trailing slash, and on its file. */
export const toHeadersPath = (pathname: string) =>
  withoutTrailingSlash(pathname.replace(/\/index\.html$/, "/").replace(/\.html$/, ""));

/**
 * Adds the headers the site and Astro give a path to a response that has none
 * of its own, so a route's own header stays. A more specific path wins over a
 * general one, and `! Name` leaves a header off its path.
 */
export function withSiteHeaders(response: Response, pathname: string): Response {
  const path = toHeadersPath(decoded(pathname));
  const wanted = new Map<string, [name: string, value: string][]>();

  const blocks = [
    ...headerPatterns.filter(({ regexp }) => regexp.test(path)),
    site.headers.exact[path],
  ];
  for (const block of blocks) {
    if (!block) {
      continue;
    }
    // A header a block names more than once, such as Link, keeps every value; a more specific block replaces them all.
    const own = new Map<string, [name: string, value: string][]>();
    for (const [name, value] of block.set) {
      own.set(name.toLowerCase(), [...(own.get(name.toLowerCase()) ?? []), [name, value]]);
    }
    for (const [key, values] of own) {
      wanted.set(key, values);
    }
    for (const name of block.unset) {
      wanted.delete(name.toLowerCase());
    }
  }

  const missing = [...wanted].filter(([key]) => !response.headers.has(key)).flatMap(([, values]) => values);
  if (missing.length === 0) {
    return response;
  }

  // A copy, because Response.redirect() has immutable headers and setting one throws.
  const copy = new Response(response.body, response);
  for (const [name, value] of missing) {
    copy.headers.append(name, value);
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
  const path = withoutTrailingSlash(decoded(url.pathname));

  for (const { regexp, destination, status } of redirects) {
    const match = regexp.exec(path);
    if (!match) {
      continue;
    }

    // A /* that matched nothing, as /docs/* on /docs, gives an empty :splat; a name the source lacks stays as written.
    const groups = match.groups ?? {};
    let location = destination
      .replace(/:(\w+)/g, (name, key: string) => (key in groups ? (groups[key] ?? "") : name))
      // A header takes ASCII only: /café goes out as /caf%C3%A9, and an escape already there stays.
      .replace(/[^\x21-\x7E]+/gu, encodeURI);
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
