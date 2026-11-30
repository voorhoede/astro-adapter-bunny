import type { AstroConfig, AstroIntegrationLogger } from "astro";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleServer } from "./bundle-server.ts";
import { checkScript } from "./check-script.ts";
import { parseSiteHeaders } from "./site-headers.ts";

/**
 * Bundles Astro's server build into `dist/index.js`, the Edge Script. Fails the
 * build, without writing it, when bunny.net could not run it.
 */
export async function writeScript(
  config: AstroConfig,
  logger: AstroIntegrationLogger,
): Promise<void> {
  const bundle = await bundleServer(
    fileURLToPath(config.build.server),
    config.build.serverEntry,
  );

  // The headers of `_headers` go in the script, so they switch with its release.
  const headersFile = await readFile(
    join(fileURLToPath(config.build.client), "_headers"),
    "utf8",
  ).catch(() => "");
  const script = {
    ...bundle,
    code: `globalThis.__astroAdapterBunnyHeaders = ${JSON.stringify(parseSiteHeaders(headersFile))};\n${bundle.code}`,
  };

  const { errors, warnings } = checkScript(script);
  for (const warning of warnings) logger.warn(warning);
  if (errors.length) throw new Error(errors.join("\n"));

  await writeFile(join(fileURLToPath(config.outDir), "index.js"), script.code);
}
