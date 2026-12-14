import { RULE_PREFIX } from "../bunny/edge-rules.ts";
import type { EdgeRule } from "../bunny/types/edgerule.ts";
import { pullZoneUrl } from "../github/names.ts";

const NOINDEX = `${RULE_PREFIX}noindex on the release's own URL`;

/**
 * The rules of a release's own pull zone: those of its build, and one that
 * keeps its own URL out of search engines, also for a release of production.
 * The rule only matches that pull zone's hostname, so it does nothing should
 * it end up on another pull zone.
 */
export const releaseRules = ({ name, rules }: { name: string; rules: EdgeRule[] }): EdgeRule[] => [
  ...rules,
  {
    Description: NOINDEX,
    Enabled: true,
    ActionType: 5,
    ActionParameter1: "X-Robots-Tag",
    ActionParameter2: "noindex",
    TriggerMatchingType: 0,
    Triggers: [{ Type: 0, PatternMatches: [`${pullZoneUrl(name).origin}/*`], PatternMatchingType: 0 }],
    // After every rule of the build, so it wins over an X-Robots-Tag the site sets.
    OrderIndex: rules.length + 1,
  },
];

/** The rules of a release's build, read back from its own pull zone, without the ones only that pull zone has. */
export const buildRules = (rules: EdgeRule[]) => rules.filter((rule) => rule.Description !== NOINDEX);
