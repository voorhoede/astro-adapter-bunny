import type { AstroConfig, IntegrationResolvedRoute, RouteToHeaders } from "astro";
import { readdir, readFile, rm } from "node:fs/promises";
import { posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Site } from "../../runtime/lib/site.ts";
import { printRedirects } from "./print-redirects.ts";
import { headerTable, parseHeaders, parseRedirects, policyHeaders } from "./site-files.ts";

/**
 * What the script needs to know of the site: the headers and redirects of the
 * site's own `public/_headers` and `public/_redirects`, with Astro's after
 * them, so the site's own lines win. The two files are taken out of the build:
 * they are for the script, not for visitors.
 */
export async function readSite(
  config: AstroConfig,
  {
    routes,
    routeToHeaders,
    hasServer,
  }: { routes: IntegrationResolvedRoute[]; routeToHeaders: RouteToHeaders; hasServer: boolean },
): Promise<Site> {
  const clientDir = fileURLToPath(config.build.client);
  const [headers, redirects] = await Promise.all([
    takeFile(new URL("_headers", config.build.client)),
    takeFile(new URL("_redirects", config.build.client)),
  ]);

  const site: Site = {
    headers: headerTable([...parseHeaders(headers), ...policyHeaders(routeToHeaders, config.base)]),
    redirects: parseRedirects(redirects),
  };
  if (hasServer) {
    return site;
  }

  // A site with on-demand routes has Astro in its script, which answers these and knows this itself.
  const files = await readdir(clientDir, { recursive: true, withFileTypes: true });
  return {
    ...site,
    redirects: [...site.redirects, ...parseRedirects(printRedirects(routes, config))],
    static: {
      trailingSlash: config.trailingSlash,
      base: config.base.replace(/\/$/, ""),
      assetsDir: config.build.assets,
      files: files
        .filter((entry) => entry.isFile() && !entry.name.includes("."))
        .map((entry) => posix.join("/", config.base, relative(clientDir, `${entry.parentPath}${sep}${entry.name}`).split(sep).join("/"))),
    },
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
