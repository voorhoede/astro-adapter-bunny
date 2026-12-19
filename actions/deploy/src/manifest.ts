import { readFileSync } from "node:fs";

/** The part of `.bunny/build.json` the deploy reads; astro-adapter-bunny writes it. */
export type BuildManifest = {
  script: { entry: string };
  assets: { dir: string };
  requires?: { env?: { name: string; secret: boolean; optional?: boolean }[] };
  astroAdapterBunny: { base: string };
};

export const readManifest = (): BuildManifest => {
  let manifest: BuildManifest;
  try {
    manifest = JSON.parse(readFileSync(".bunny/build.json", "utf8"));
  } catch {
    throw new Error("No .bunny/build.json: build the site with astro-adapter-bunny before deploying it.");
  }
  if (!manifest.script) {
    throw new Error("The build has no script: build the site with this version of astro-adapter-bunny.");
  }
  return manifest;
};
