import { RULE_PREFIX } from "../bunny/edge-rules.ts";
import type { EdgeRule } from "../bunny/types/edgerule.ts";
import type { PullZoneResponse } from "../bunny/types/pullzone.ts";
import { pullZoneUrl } from "../github/names.ts";

/**
 * Whether a branch pull zone's b-cdn.net hostname may be in search engines.
 * Every b-cdn.net hostname stays out, except production's while it has no
 * hostname of its own: then it is the site's only address. With one, the
 * b-cdn.net hostname is a second address for the same pages.
 */
export const isIndexable = ({ pullZone, production }: { pullZone: PullZoneResponse; production: boolean }) =>
  production && !pullZone.Hostnames.some((hostname) => hostname.Value !== pullZoneUrl(pullZone.Name).hostname);

/**
 * The rule that keeps a pull zone's own b-cdn.net hostname out of search
 * engines. It is the one thing about a response the deploy decides and the
 * site's script cannot: the script does not know which pull zone serves it.
 * The rule matches only that hostname, so a hostname of the site's own on the
 * same pull zone stays indexable; configurePullZone keeps the cache of the two
 * apart.
 */
export const noindexRule = (name: string): EdgeRule => {
  const url = pullZoneUrl(name);

  return {
    Description: `${RULE_PREFIX}noindex on ${url.hostname}`,
    Enabled: true,
    ActionType: 5,
    ActionParameter1: "X-Robots-Tag",
    ActionParameter2: "noindex",
    TriggerMatchingType: 0,
    Triggers: [{ Type: 0, PatternMatches: [`${url.origin}/*`], PatternMatchingType: 0 }],
    OrderIndex: 1,
  };
};
