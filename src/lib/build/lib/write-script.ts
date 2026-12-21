import type { AstroConfig, AstroIntegrationLogger } from "astro";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Site } from "../../runtime/lib/site.ts";
import { bundleServer } from "./bundle-server.ts";
import { checkScript } from "./check-script.ts";

/**
 * Bundles Astro's server build into `dist/index.js`, the Edge Script, with the
 * site's headers and redirects in it. Fails the build, without writing it,
 * when bunny.net could not run it.
 */
export async function writeScript(config: AstroConfig, logger: AstroIntegrationLogger, site: Site): Promise<void> {
  const entry = join(fileURLToPath(config.build.server), config.build.serverEntry);
  const script = await bundleServer(entry, { site });

  const { errors, warnings } = checkScript(script);
  for (const warning of warnings) logger.warn(warning);
  if (errors.length) throw new Error(errors.join("\n"));

  await writeFile(join(fileURLToPath(config.outDir), "index.js"), script.code);
}
