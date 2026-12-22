import type { RouteToHeaders } from "astro";
import { posix } from "node:path";
import { type HeaderBlock, type Redirect, type Site, toHeadersPath } from "../../runtime/lib/site.ts";

const STATUSES = [301, 302, 303, 307, 308];

// Without the empty lines and the # comments; trimEnd keeps the indentation _headers needs.
const lines = (file: string) =>
  file
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() && !line.trim().startsWith("#"));

// A path such as /blog/:slug or /docs/* as a regular expression for the whole path, without a trailing slash.
// /docs/* also matches /docs itself, and :splat is what follows the slash.
const toPattern = (path: string, line = path) => {
  const source = path
    .replace(/(.)\/$/, "$1")
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/:(\w+)/g, "(?<$1>[^/]+)")
    .replace(/\/?\*/g, (star) => (star === "/*" ? "(?:/(?<splat>.*))?" : "(?<splat>.*)"));
  const pattern = `^${source}$`;

  try {
    new RegExp(pattern);
  } catch {
    throw new Error(`"${line}" uses a name twice, or more than one *.`);
  }
  return pattern;
};

const isPattern = (path: string) => /[*:]/.test(path);

// `/*` first, then the other patterns, shortest first: a longer one is narrower.
const rank = (path: string) => (path === "/*" ? 0 : path.length);

type PathHeaders = HeaderBlock & { path: string };

/**
 * Reads `_headers`: a path on its own line, then its indented `Name: value`
 * and `! Name` lines. Fails on any other line, so a header never lands on a
 * path it was not written under.
 */
export function parseHeaders(file: string): PathHeaders[] {
  const blocks: PathHeaders[] = [];
  let current: PathHeaders | undefined;

  for (const raw of lines(file)) {
    const line = raw.trim();
    const indented = /^\s/.test(raw);
    if (!indented && line.startsWith("/")) {
      current = { path: line, set: [], unset: [] };
      blocks.push(current);
      continue;
    }
    if (!indented) {
      throw new Error(`_headers: "${line}" is not a path that starts with /; a header line is indented.`);
    }
    if (!current) {
      throw new Error(`_headers: "${line}" comes before any path.`);
    }
    if (line.startsWith("!")) {
      current.unset.push(line.slice(1).trim());
      continue;
    }
    const colon = line.indexOf(":");
    if (colon < 1) {
      throw new Error(`_headers: "${line}" is not "Name: value" or "! Name".`);
    }
    current.set.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }

  return blocks;
}

/** Each prerendered page's Content-Security-Policy, which Astro leaves out of the page for the adapter to send. */
export function policyHeaders(routeToHeaders: RouteToHeaders, base: string): PathHeaders[] {
  // Only the policy belongs to the page: other headers Astro saw while prerendering, such as a fallback's Location, do not.
  return [...routeToHeaders].flatMap(([path, { headers }]) => {
    const policy = headers.get("content-security-policy");
    if (!policy) {
      return [];
    }
    // Astro names a page without the base; the script looks up the path the visitor asked for.
    return [{ path: posix.join("/", base, path), set: [["Content-Security-Policy", policy]], unset: [] }];
  });
}

const isPolicy = ([name]: [name: string, value: string]) => name.toLowerCase() === "content-security-policy";

/**
 * The site's own headers with Astro's policies after them. A page has one
 * policy, Astro's, since only that one has the hashes of the page's scripts
 * and styles; a browser would enforce both. `replaced` has the paths whose own
 * policy a page therefore does not get.
 */
export function withPolicies(own: PathHeaders[], policies: PathHeaders[]): { blocks: PathHeaders[]; replaced: string[] } {
  const pages = policies.map(({ path }) => toHeadersPath(path));
  const replaced: string[] = [];

  const blocks = own.map((block) => {
    if (!block.set.some(isPolicy)) {
      return block;
    }
    if (isPattern(block.path)) {
      // The page's own path is more specific, so its policy already wins; other paths keep this one.
      const pattern = new RegExp(toPattern(block.path));
      if (pages.some((page) => pattern.test(page))) {
        replaced.push(block.path);
      }
      return block;
    }
    if (!pages.includes(toHeadersPath(block.path))) {
      return block;
    }
    replaced.push(block.path);
    return { ...block, set: block.set.filter((header) => !isPolicy(header)) };
  });

  return { blocks: [...blocks, ...policies], replaced };
}

/** The headers per path as the script looks them up; blocks of one path are joined in the order given. */
export function headerTable(blocks: PathHeaders[]): Site["headers"] {
  const exact: Record<string, HeaderBlock> = {};
  const patterns = new Map<string, HeaderBlock & { path: string }>();

  for (const { path, set, unset } of blocks) {
    let block: HeaderBlock | undefined;
    if (isPattern(path)) {
      block = patterns.get(path);
      if (!block) {
        patterns.set(path, { path, set: [], unset: [] });
        block = patterns.get(path);
      }
    } else {
      const key = toHeadersPath(path);
      exact[key] ??= { set: [], unset: [] };
      block = exact[key];
    }
    block?.set.push(...set);
    block?.unset.push(...unset);
  }

  return {
    patterns: [...patterns.values()]
      .sort((a, b) => rank(a.path) - rank(b.path))
      .map(({ path, set, unset }) => ({ pattern: toPattern(path), set, unset })),
    exact,
  };
}

/**
 * Reads `_redirects`: `source destination [status]` per line. A source takes
 * `:name` for part of a path segment and one `*` at its end, which the
 * destination gets back as `:name` and `:splat`.
 */
export function parseRedirects(file: string): Redirect[] {
  return lines(file).map((line) => {
    const [source, destination, status, ...rest] = line.split(/\s+/);
    if (!source?.startsWith("/") || !destination || rest.length > 0) {
      throw new Error(`_redirects: "${line}" is not "source destination [status]".`);
    }
    if (source.slice(0, -1).includes("*")) {
      throw new Error(`_redirects: "${line}" has a * that is not at the end of its source.`);
    }
    if (status !== undefined && !STATUSES.includes(Number(status))) {
      throw new Error(`_redirects: "${line}" has status ${status}; a redirect is ${STATUSES.join(", ")}.`);
    }

    return {
      pattern: toPattern(source, line),
      destination,
      ...(status !== undefined && { status: Number(status) }),
    };
  });
}
