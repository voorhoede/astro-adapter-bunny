import { posix } from "node:path";
import { request, requestList } from "./request.ts";
import type { EdgeRule } from "./types/edgerule.ts";
import type { ForceSSL, PullZone, PullZoneResponse, PullZoneUpdate } from "./types/pullzone.ts";
import { edgeRuleChanges } from "./edge-rules.ts";
import { noindexRule } from "../releases/release-rules.ts";

export const getPullZone = async ({ name }: { name: string }) => {
  const pullZones = await listPullZones({ search: name });
  return pullZones.find((pullZone) => pullZone.Name === name);
};

export const getPullZoneById = ({ id }: { id: number }) =>
  request<PullZoneResponse>("GET", posix.join("pullzone", String(id)));

export const listPullZones = ({ search }: { search: string }) =>
  requestList<PullZoneResponse>("pullzone", { search });

// bunny.net refuses a pull zone without an origin, so it is made with the release's storage zone.
export const createPullZone = ({ name, storageZoneId }: { name: string; storageZoneId: number }) =>
  request<PullZoneResponse>("POST", "pullzone", {
    body: { Name: name, OriginType: 2, StorageZoneId: storageZoneId } satisfies PullZone,
  });

export const deletePullZone = ({ id }: { id: number }) =>
  request("DELETE", posix.join("pullzone", String(id)));

// Without a purge after a switch, the edge kept the old storage zone for minutes.
export const purgePullZone = ({ id }: { id: number }) =>
  request("POST", posix.join("pullzone", String(id), "purgeCache"));

/**
 * Points a pull zone at a release, with the settings of docs/deploy.md.
 * Running it again is safe, so it also repairs a pull zone an earlier run left
 * halfway.
 */
export const configurePullZone = async ({
  id,
  name,
  storageZoneId,
  scriptId,
  noindex,
  settings,
}: {
  id: number;
  name: string;
  storageZoneId: number;
  scriptId: number;
  /** Whether the pull zone's b-cdn.net hostname stays out of search engines. */
  noindex: boolean;
  /** The settings the site chose in bunny.config.ts. */
  settings: PullZoneUpdate;
}) => {
  const rules: EdgeRule[] = [];
  if (noindex) {
    rules.push(noindexRule(name));
  }

  const ruleChanges = await edgeRuleChanges({ pullZoneId: id, rules });

  const hostname = new URL("https://b-cdn.net");
  hostname.hostname = `${name}.b-cdn.net`;

  // bunny.net takes no rules in the pull zone's own call.
  await Promise.all([
    // Origin type, storage zone and script in one call: without OriginType, bunny.net kept the old storage zone.
    request("POST", posix.join("pullzone", String(id)), {
    body: {
      // The site's own choices first, so the settings below that a release needs always win.
      ...settings,
      OriginType: 2,
      StorageZoneId: storageZoneId,
      MiddlewareScriptId: scriptId,
      EnableSmartCache: false,
      IgnoreQueryStrings: false,
      DisableCookies: false,
      EnableCacheSlice: false,
      // The script sets Cache-Control on every response, so the pull zone respects it.
      CacheControlMaxAgeOverride: -1,
      // A response is cached with the headers of the hostname that asked first. Apart per hostname, the site's own
      // hostname never gets a page with the noindex of the b-cdn.net one (measured on 2026-12-19).
      EnableHostnameVary: true,
    } satisfies PullZoneUpdate,
    }),
    request("POST", posix.join("pullzone", String(id), "setForceSSL"), {
      body: { Hostname: hostname.hostname, ForceSSL: true } satisfies ForceSSL,
    }),
    ...ruleChanges.updates.map((update) => update()),
  ]);

  // Rules that are no longer wanted, one at a time: see edgeRuleChanges.
  for (const remove of ruleChanges.deletes) {
    await remove();
  }
};
