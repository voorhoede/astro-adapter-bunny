import type { AstroConfig, AstroIntegration, RouteToHeaders } from "astro";
import { adapter, serverBuildConfig } from "./lib/build/lib/adapter.ts";
import {
  type ImageServiceOption,
  resolveImageService,
} from "./lib/build/lib/image-service.ts";
import { readSite } from "./lib/build/lib/read-site.ts";
import { writeBuildManifest } from "./lib/build/lib/write-build-manifest.ts";
import { writeScript } from "./lib/build/lib/write-script.ts";

export type Options = {
  /** How images are transformed. Defaults to `compile`. */
  imageService?: ImageServiceOption;
};

export default function bunny({
  imageService = "compile",
}: Options = {}): AstroIntegration {
  let config: AstroConfig;
  let routeToHeaders: RouteToHeaders = new Map();

  return {
    name: "astro-adapter-bunny",
    hooks: {
      "astro:config:setup": ({ config: userConfig, updateConfig }) => {
        config = userConfig;

        const service = resolveImageService(
          imageService,
          userConfig.image.service,
        );
        updateConfig({
          build: { redirects: false },
          ...(service && { image: { service } }),
        });
      },
      "astro:config:done": ({ config: resolvedConfig, setAdapter }) => {
        config = resolvedConfig;

        setAdapter(adapter);
      },
      "astro:build:setup": ({ updateConfig }) => {
        updateConfig(serverBuildConfig);
      },
      "astro:build:generated": ({ routeToHeaders: generated }) => {
        routeToHeaders = generated;
      },
      "astro:build:done": async ({ logger }) => {
        const site = await readSite(config, logger, routeToHeaders);
        await writeScript(config, logger, site);
        await writeBuildManifest(config);
      },
    },
  };
}
