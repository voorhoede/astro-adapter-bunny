import type { AstroConfig, AstroIntegrationLogger } from "astro";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Site } from "../../runtime/lib/site.ts";
import { bundleServer } from "./bundle-server.ts";
import { checkScript } from "./check-script.ts";

// The script of a site without on-demand routes, built with this package.
const STATIC_SCRIPT = fileURLToPath(new URL("static-script.js", import.meta.url));

/**
 * Bundles the Edge Script into `dist/index.js`, with the site's headers and
 * redirects in it: Astro's server build for a site with on-demand routes, and
 * this package's own script for a site without. Fails the build, without
 * writing it, when bunny.net could not run it.
 */
export async function writeScript(
  config: AstroConfig,
  logger: AstroIntegrationLogger,
  { site, hasServer }: { site: Site; hasServer: boolean },
): Promise<void> {
  let entry = STATIC_SCRIPT;
  if (hasServer) {
    entry = join(fileURLToPath(config.build.server), config.build.serverEntry);
  }
  const script = await bundleServer(entry, { site });

  const { errors, warnings } = checkScript(script);
  for (const warning of warnings) logger.warn(warning);
  if (errors.length) throw new Error(errors.join("\n"));

  await writeFile(join(fileURLToPath(config.outDir), "index.js"), script.code);
}
