import { builtinModules } from "node:module";
import { rolldown } from "rolldown";
import type { Site } from "../../runtime/lib/site.ts";

export type ServerBundle = {
  code: string;
  /** Every module the script imports at runtime, static or dynamic. */
  imports: string[];
};

export async function bundleServer(entry: string, { site }: { site: Site }): Promise<ServerBundle> {
  const build = await rolldown({
    input: entry,
    platform: "node",
    // The script reads the site from this name; see runtime/lib/site.ts.
    transform: { define: { __ASTRO_ADAPTER_BUNNY_SITE__: JSON.stringify(site) } },
    plugins: [
      {
        name: "node-prefix",
        // bunny.net only resolves Node builtins by their `node:` name.
        resolveId(source) {
          const name = source.replace(/^node:/, "");
          return builtinModules.includes(name)
            ? { id: `node:${name}`, external: true, moduleSideEffects: false }
            : null;
        },
      },
    ],
  });
  const {
    output: [bundle],
  } = await build.generate({
    format: "esm",
    codeSplitting: false,
  });
  await build.close();

  return {
    code: bundle.code,
    imports: [...bundle.imports, ...bundle.dynamicImports],
  };
}
