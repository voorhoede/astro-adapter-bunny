import { posix } from "node:path";
import { request } from "./request.ts";
import type { EdgeRule, EdgeRuleResponse } from "./types/edgerule.ts";
import type { PullZoneResponse } from "./types/pullzone.ts";

/** Every rule an action makes starts with this, so it replaces only its own rules. */
export const RULE_PREFIX = "astro-adapter-bunny: ";

const rulesPath = (pullZoneId: number) => posix.join("pullzone", String(pullZoneId), "edgerules");

/**
 * The requests that make the actions' rules on a pull zone match `rules`, read
 * from the pull zone now and sent later, so a switch can send them together
 * with its own call. A rule with the same description is updated in place, so
 * a header never goes missing in between; the actions' rules the build no
 * longer has are deleted. A rule without the prefix belongs to the site owner,
 * and a read-only rule cannot change. bunny.net takes one rule per request.
 *
 * bunny.net runs rules from the lowest `OrderIndex` up, takes 0 as "no index",
 * and refuses a new rule whose index another rule has, also one deleted
 * seconds before. So the rules are numbered here, in the order of the index
 * they came with, after the highest index on the pull zone: no request can
 * then ask for an index that is taken, in whatever order they arrive.
 *
 * The deletes are apart, to send one at a time after `updates`: a delete that
 * ran next to another request undid it or was undone by it (measured on
 * 2026-12-14: rules deleted with 204 were back, and new rules were gone).
 */
export const edgeRuleChanges = async ({ pullZoneId, rules }: { pullZoneId: number; rules: EdgeRule[] }) => {
  const pullZone = await request<PullZoneResponse>("GET", posix.join("pullzone", String(pullZoneId)));
  const ours = new Map<string, EdgeRuleResponse>();
  for (const rule of pullZone.EdgeRules) {
    if (rule.Description.startsWith(RULE_PREFIX) && !rule.ReadOnly) {
      ours.set(rule.Description, rule);
    }
  }
  const highest = Math.max(0, ...pullZone.EdgeRules.map((rule) => rule.OrderIndex ?? 0));
  const wanted = new Set(rules.map((rule) => rule.Description));

  return {
    updates: rules
      .toSorted((a, b) => (a.OrderIndex ?? 0) - (b.OrderIndex ?? 0))
      .map((rule, index) => async () => {
        const body: EdgeRule = { ...rule, OrderIndex: highest + index + 1, Guid: ours.get(rule.Description)?.Guid };
        await request("POST", posix.join(rulesPath(pullZoneId), "addOrUpdate"), { body });
      }),
    deletes: [...ours.values()]
      .filter((rule) => !wanted.has(rule.Description))
      .map((rule) => async () => {
        await request("DELETE", posix.join(rulesPath(pullZoneId), rule.Guid));
      }),
  };
};

/**
 * The actions' rules on a pull zone, without the fields bunny.net adds, so a
 * rollback can give a pull zone the rules of a release's own build.
 */
export const readEdgeRules = async ({ pullZoneId }: { pullZoneId: number }) => {
  const pullZone = await request<PullZoneResponse>("GET", posix.join("pullzone", String(pullZoneId)));

  const rules: EdgeRule[] = [];
  for (const rule of pullZone.EdgeRules) {
    if (!rule.Description.startsWith(RULE_PREFIX)) {
      continue;
    }
    rules.push({
      Description: rule.Description,
      Enabled: rule.Enabled,
      OrderIndex: rule.OrderIndex,
      ActionType: rule.ActionType,
      ActionParameter1: rule.ActionParameter1,
      ActionParameter2: rule.ActionParameter2,
      TriggerMatchingType: rule.TriggerMatchingType,
      Triggers: rule.Triggers.map((trigger) => ({
        Type: trigger.Type,
        Parameter1: trigger.Parameter1,
        PatternMatches: trigger.PatternMatches,
        PatternMatchingType: trigger.PatternMatchingType,
      })),
    });
  }
  return rules;
};
