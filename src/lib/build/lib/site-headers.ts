/**
 * One block of `_headers`, as the script applies it: a path pattern, the
 * headers it sets and the ones `! Name` leaves off. Blocks are sorted from
 * general to specific, so a later block wins where two match.
 */
export type SiteHeaders = {
  pattern: string;
  set: [name: string, value: string][];
  unset: string[];
};

// `/*` first, then wildcard paths, shortest first, then exact paths.
const rank = (path: string) => {
  if (path === "/*") return 0;
  if (path.includes("*")) return path.length;
  return Number.MAX_SAFE_INTEGER;
};

// A path such as /blog/:slug or /docs/* as a regular expression, with or without a trailing slash.
const toPattern = (path: string) => {
  const source = path
    .replace(/\/$/, "")
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/(^|\/):\w+/g, "$1[^/]+")
    .replace(/\*/g, ".*");
  return `^${source}/?$`;
};

/** Reads `_headers`: a path on its own line, then its indented `Name: value` and `! Name` lines. */
export function parseSiteHeaders(file: string): SiteHeaders[] {
  const blocks: (SiteHeaders & { rank: number })[] = [];
  let current: (SiteHeaders & { rank: number }) | undefined;

  for (const raw of file.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;

    if (line.startsWith("/")) {
      current = { pattern: toPattern(line), set: [], unset: [], rank: rank(line) };
      blocks.push(current);
      continue;
    }
    if (!current) continue;

    if (line.startsWith("!")) {
      current.unset.push(line.slice(1).trim());
      continue;
    }
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    current.set.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }

  return blocks
    .map((block, index) => ({ block, index }))
    .sort((a, b) => a.block.rank - b.block.rank || a.index - b.index)
    .map(({ block: { rank: _rank, ...block } }) => block);
}
