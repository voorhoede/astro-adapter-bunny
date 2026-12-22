import { posix } from "node:path";
import { request } from "../bunny/request.ts";
import type { EdgeRule } from "../bunny/types/edgerule.ts";
import type { PullZoneResponse } from "../bunny/types/pullzone.ts";
import { pullZoneUrl } from "../github/names.ts";

/** Every rule the actions make starts with this; a rule without it is the site owner's. */
const RULE_PREFIX = "astro-adapter-bunny: ";

/**
 * Whether a branch pull zone's b-cdn.net hostname may be in search engines.
 * Every b-cdn.net hostname stays out, except production's while it has no
 * hostname of its own: then it is the site's only address. With one, the
 * b-cdn.net hostname is a second address for the same pages.
 */
export const isIndexable = ({ pullZone, production }: { pullZone: PullZoneResponse; production: boolean }) =>
  production && !pullZone.Hostnames.some((hostname) => hostname.Value !== pullZoneUrl(pullZone.Name).hostname);

/**
 * Puts the rule that keeps a pull zone's own b-cdn.net hostname out of search
 * engines on the pull zone, or takes it off, and takes off every other rule of
 * the actions. The rule matches only that hostname, so a hostname of the
 * site's own on the same pull zone stays indexable; configurePullZone keeps
 * the cache of the two apart.
 *
 * bunny.net refuses a new rule whose `OrderIndex` another rule has, and takes
 * 0 as "no index", so the rule is numbered after the highest. A delete sent
 * next to another rule request undid it or was undone by it (measured on
 * 2026-12-14), so every request here goes one at a time.
 */
export const setNoindexRule = async ({ pullZoneId, name, noindex }: { pullZoneId: number; name: string; noindex: boolean }) => {
  const rules = posix.join("pullzone", String(pullZoneId), "edgerules");
  const { EdgeRules } = await request<PullZoneResponse>("GET", posix.join("pullzone", String(pullZoneId)));
  const url = pullZoneUrl(name);
  const description = `${RULE_PREFIX}noindex on ${url.hostname}`;

  if (noindex && !EdgeRules.some((rule) => rule.Description === description)) {
    const body: EdgeRule = {
      Description: description,
      Enabled: true,
      ActionType: 5,
      ActionParameter1: "X-Robots-Tag",
      ActionParameter2: "noindex",
      TriggerMatchingType: 0,
      Triggers: [{ Type: 0, PatternMatches: [`${url.origin}/*`], PatternMatchingType: 0 }],
      OrderIndex: Math.max(0, ...EdgeRules.map((rule) => rule.OrderIndex ?? 0)) + 1,
    };
    await request("POST", posix.join(rules, "addOrUpdate"), { body });
  }

  for (const rule of EdgeRules) {
    const wanted = noindex && rule.Description === description;
    if (rule.Description.startsWith(RULE_PREFIX) && !rule.ReadOnly && !wanted) {
      await request("DELETE", posix.join(rules, rule.Guid));
    }
  }
};
