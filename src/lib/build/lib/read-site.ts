import type { AstroConfig, RouteToHeaders } from "astro";
import { readFile, rm } from "node:fs/promises";
import type { Site } from "../../runtime/lib/site.ts";
import { headerTable, parseHeaders, parseRedirects, policyHeaders } from "./site-files.ts";

/**
 * What the script needs to know of the site: the headers and redirects of the
 * site's own `public/_headers` and `public/_redirects`, and each prerendered
 * page's policy from Astro after the site's own lines. The two files are taken
 * out of the build: they are for the script, not for visitors.
 */
export async function readSite(config: AstroConfig, routeToHeaders: RouteToHeaders): Promise<Site> {
  const [headers, redirects] = await Promise.all([
    takeFile(new URL("_headers", config.build.client)),
    takeFile(new URL("_redirects", config.build.client)),
  ]);

  return {
    headers: headerTable([...parseHeaders(headers), ...policyHeaders(routeToHeaders, config.base)]),
    redirects: parseRedirects(redirects),
  };
}

const takeFile = async (file: URL) => {
  const content = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return "";
    }
    throw error;
  });
  await rm(file, { force: true });
  return content;
};
