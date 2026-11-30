import { warning } from "@actions/core";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { RULE_PREFIX } from "../../shared/bunny/edge-rules.ts";
import type { EdgeRule, Trigger } from "../../shared/bunny/types/edgerule.ts";
import type { BuildManifest } from "./manifest.ts";

/**
 * The edge rules a build needs, as docs/deploy.md describes them: for a
 * static site, header rules from `_headers`, asset caching, the trailing slash
 * and the redirects from `_redirects`. A site with
 * a script answers those itself, and answers a POST with 308 where a rule
 * answers 301.
 */
export const buildEdgeRules = ({ manifest, files }: { manifest: BuildManifest; files: string[] }) => {
  const { redirects, headers, base, assetsDir, trailingSlash } = manifest.astroAdapterBunny;
  const rules: EdgeRule[] = [];

  // A site with a script sets the headers of `_headers` itself, so they switch with its release; rules on the pull zone switch a moment later.
  if (!manifest.script) {
    rules.push(...headerRules(read(headers)));
    rules.push(assetCacheRule(posix.join(base, assetsDir)));
    // Only 'always': a rule for 'never' redirected a URL with a query string to itself, a loop.
    if (trailingSlash === "always") {
      rules.push(trailingSlashRule({ base, files }));
    }
    rules.push(...redirectRules(read(redirects)));
  }

  // The order decides which header rule wins where two match; see headerRules.
  return rules.map((rule, index): EdgeRule => ({ ...rule, OrderIndex: index }));
};

const read = (path?: string) => {
  if (!path || !existsSync(path)) {
    return "";
  }
  return readFileSync(path, "utf8");
};

const lines = (file: string) =>
  file
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));

const urlTrigger = (patterns: string[], matching: 0 | 2): Trigger => ({
  Type: 0,
  PatternMatches: patterns,
  PatternMatchingType: matching,
});

// A rule takes at most 5 triggers.
const MAX_TRIGGERS = 5;

// A trigger takes at most 5 patterns.
const chunks = (items: string[]) => {
  const result: string[][] = [];
  for (let i = 0; i < items.length; i += 5) {
    result.push(items.slice(i, i + 5));
  }
  return result;
};

// A Lua pattern for exactly this path, with or without a trailing slash. A plain *\/old also matched /x/old.
const anchored = (path: string) => {
  const pattern = path
    .replace(/\/$/, "")
    .replace(/[-.+?()[\]%^$]/g, "%$&")
    .replace(/(^|\/):\w+/g, "$1[^/]+")
    .replace(/\*/g, ".*");
  return `pattern:^https?://[^/]+${pattern}/?$`;
};

const assetCacheRule = (folder: string): EdgeRule => ({
  Description: `${RULE_PREFIX}cache ${folder}`,
  Enabled: true,
  ActionType: 5,
  ActionParameter1: "Cache-Control",
  ActionParameter2: "public, max-age=31536000, immutable",
  TriggerMatchingType: 0,
  Triggers: [urlTrigger([`*${folder}/*`], 0)],
});

const trailingSlashRule = ({ base, files }: { base: string; files: string[] }): EdgeRule => {
  // A path that ends in a file with an extension, such as /favicon.svg, keeps its form.
  const skip = ["pattern:^https?://.*/[^/]+%.%w+$"];
  // So does a stored file without one, such as /CNAME, which would otherwise redirect to a path that does not exist.
  for (const file of files) {
    if (!/\.[^/]+$/.test(file) && file !== "_redirects" && file !== "_headers") {
      skip.push(anchored(posix.join(base, file)));
    }
  }

  return {
    Description: `${RULE_PREFIX}trailing slash`,
    Enabled: true,
    ActionType: 1,
    // The query string is lost: every path variable bunny.net has already contains it.
    ActionParameter1: "https://%{Url.Hostname}%{Url.Directory}%{Url.FileName}/",
    ActionParameter2: "301",
    TriggerMatchingType: 1,
    Triggers: [
      urlTrigger(["pattern:^https?://[^/]+/.*[^/]$"], 0),
      ...chunks(skip).map((patterns) => urlTrigger(patterns, 2)),
    ],
  };
};

const redirectRules = (file: string) => {
  const rules: EdgeRule[] = [];

  for (const line of lines(file)) {
    const [source, target, status = "301"] = line.split(/\s+/);
    if (!source || !target) {
      continue;
    }

    const segments = source.split("/").filter(Boolean);
    // %{Path.N} fills in a whole segment, so /old-:id cannot become an edge rule.
    if (segments.some((segment) => /.:|^:.*\W/.test(segment))) {
      warning(`Redirect "${line}" has a parameter that is not a whole path segment, so it gets no edge rule.`);
      continue;
    }

    rules.push({
      Description: `${RULE_PREFIX}redirect ${source}`,
      Enabled: true,
      ActionType: 1,
      ActionParameter1: redirectTarget(segments, target),
      // bunny.net answers 301 for a rule set to 308, and 302 for 307.
      ActionParameter2: { "308": "301", "307": "302" }[status] ?? status,
      TriggerMatchingType: 0,
      Triggers: [urlTrigger([anchored(source)], 0)],
    });
  }

  return rules;
};

// :param becomes %{Path.N} and :splat becomes %{Path.N-}, N being that segment's index in the source.
const redirectTarget = (segments: string[], target: string) => {
  if (/^https?:\/\//.test(target)) {
    return target;
  }

  const path = target
    .replace(/:splat\b/g, () => `%{Path.${segments.indexOf("*")}-}`)
    .replace(/:(\w+)/g, (match, name: string) => {
      const index = segments.indexOf(`:${name}`);
      if (index === -1) {
        return match;
      }
      return `%{Path.${index}}`;
    });

  return `https://%{Url.Hostname}${path}`;
};

/**
 * Per header: a rule per value and kind of path, setting the header where the
 * response from the origin has none, so a route's own header stays. Only the
 * value of `/*` goes on every URL; a value for some paths stays on those.
 *
 * Where two rules match one URL, the one with the higher OrderIndex wins
 * (measured on 2026-11-27), so the rules go from general to specific: `/*`,
 * then other wildcard paths, shortest first, then exact paths.
 *
 * A line `! Name` under a path leaves that header off the path, as Netlify's
 * and Cloudflare's `_headers` do: every rule for the header gets a trigger
 * that matches none of those paths.
 */
const headerRules = (file: string) => {
  const byHeader = new Map<string, Map<string, string[]>>();
  const detached = new Map<string, string[]>();
  let path: string | undefined;

  for (const line of lines(file)) {
    if (line.startsWith("/")) {
      path = line;
      continue;
    }
    if (!path) {
      continue;
    }
    if (line.startsWith("!")) {
      const name = line.slice(1).trim();
      detached.set(name, [...(detached.get(name) ?? []), path]);
      continue;
    }
    const colon = line.indexOf(":");
    if (colon === -1) {
      continue;
    }
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    const values = byHeader.get(name) ?? new Map<string, string[]>();
    values.set(value, [...(values.get(value) ?? []), path]);
    byHeader.set(name, values);
  }

  const ranked: { rule: EdgeRule; rank: number }[] = [];

  for (const [name, values] of byHeader) {
    const missing: Trigger = { Type: 2, Parameter1: name, PatternMatches: ["*"], PatternMatchingType: 2 };
    const without = chunks((detached.get(name) ?? []).map(anchored)).map((patterns) => urlTrigger(patterns, 2));

    const rule = (description: string, value: string, triggers: Trigger[]): EdgeRule => {
      const all = [missing, ...triggers, ...without];
      if (all.length > MAX_TRIGGERS) {
        throw new Error(
          `The ${name} header leaves out more paths with ! than an edge rule can hold: ${all.length} triggers, ${MAX_TRIGGERS} at most.`,
        );
      }
      return {
        Description: `${RULE_PREFIX}header ${description}`,
        Enabled: true,
        ActionType: 5,
        ActionParameter1: name,
        ActionParameter2: value,
        TriggerMatchingType: 1,
        Triggers: all,
      };
    };

    [...values].forEach(([value, paths], index) => {
      if (paths.includes("/*")) {
        ranked.push({ rule: rule(name, value, []), rank: 0 });
        return;
      }
      const wildcards = paths.filter((path) => path.includes("*"));
      const exact = paths.filter((path) => !path.includes("*"));
      // A longer wildcard is narrower, so it ranks after a shorter one; exact paths rank after every wildcard.
      const groups = [
        ...wildcards.map((path) => ({ paths: [path], rank: path.length })),
        ...chunks(exact).map((group) => ({ paths: group, rank: Infinity })),
      ];
      groups.forEach((group, part) => {
        ranked.push({
          rule: rule(`${name} ${index + 1}.${part + 1}`, value, [urlTrigger(group.paths.map(anchored), 0)]),
          rank: group.rank,
        });
      });
    });
  }

  return ranked.sort((a, b) => a.rank - b.rank).map(({ rule }) => rule);
};
