import { RULE_PREFIX } from "../bunny/edge-rules.ts";
import type { EdgeRule } from "../bunny/types/edgerule.ts";
import type { PullZoneResponse } from "../bunny/types/pullzone.ts";
import { pullZoneUrl } from "../github/names.ts";

// Every such rule starts with this, also the one an earlier version made on a release's pull zone.
const NOINDEX = `${RULE_PREFIX}noindex on `;

/**
 * Whether a branch pull zone's b-cdn.net hostname may be in search engines.
 * Every b-cdn.net hostname stays out, except production's while it has no
 * hostname of its own: then it is the site's only address. With one, the
 * b-cdn.net hostname is a second address for the same pages.
 */
export const isIndexable = ({ pullZone, production }: { pullZone: PullZoneResponse; production: boolean }) =>
  production && !pullZone.Hostnames.some((hostname) => hostname.Value !== pullZoneUrl(pullZone.Name).hostname);

/**
 * The rules of a build, and one that keeps the pull zone's own b-cdn.net
 * hostname out of search engines. The rule matches only that hostname, so a
 * hostname of the site's own on the same pull zone stays indexable, and it
 * does nothing should it end up on another pull zone.
 */
export const withNoindex = ({ name, rules }: { name: string; rules: EdgeRule[] }): EdgeRule[] => {
  const url = pullZoneUrl(name);

  return [
    ...rules,
    {
      Description: `${NOINDEX}${url.hostname}`,
      Enabled: true,
      ActionType: 5,
      ActionParameter1: "X-Robots-Tag",
      ActionParameter2: "noindex",
      TriggerMatchingType: 0,
      Triggers: [{ Type: 0, PatternMatches: [`${url.origin}/*`], PatternMatchingType: 0 }],
      // After every rule of the build, so it wins over an X-Robots-Tag the site sets.
      OrderIndex: rules.length + 1,
    },
  ];
};

/** The rules of a release's build, read back from its own pull zone, without the one for that pull zone's hostname. */
export const buildRules = (rules: EdgeRule[]) => rules.filter((rule) => !rule.Description.startsWith(NOINDEX));
