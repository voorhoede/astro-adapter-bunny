import { createApp } from "astro/app/entrypoint";
import * as BunnySDK from "@bunny.net/edgescript-sdk";
import {
  fromStorageResponse,
  isStoredNotFoundPage,
  isStoredPath,
  methodNotAllowed,
  toStorageRequest,
} from "./lib/bunny-helpers.ts";
import { renderApp } from "./lib/render-app.ts";
import { siteRedirect, withSiteHeaders } from "./lib/site.ts";
import { trailingSlashRedirect } from "./lib/trailing-slash-redirect.ts";
import { toVisitorRequest } from "./lib/visitor-request.ts";

const app = createApp();

// Every answer gets the headers the site gives its path, whoever made it.
const withHeaders = async (originRequest: Request, response: Response | Promise<Response>) =>
  withSiteHeaders(await response, new URL(toVisitorRequest(originRequest).url).pathname);

BunnySDK.net.http
  .servePullZone()
  .onOriginRequest(({ request }) => {
    // The site's own redirects first: one wins over a file and over a route on the same path.
    const redirect = siteRedirect(toVisitorRequest(request));
    if (redirect) {
      return withHeaders(request, redirect);
    }

    if (!["GET", "HEAD"].includes(request.method)) {
      if (isStoredPath(request, app)) {
        return withHeaders(request, methodNotAllowed());
      }

      return withHeaders(request, renderApp(request, app));
    }

    const trailingSlash = trailingSlashRedirect(request, app);
    if (trailingSlash) {
      return withHeaders(request, trailingSlash);
    }

    return toStorageRequest(request, app);
  })
  .onOriginResponse(async ({ request, response }) => {
    if (response.status === 404 && !isStoredNotFoundPage(request, app)) {
      return withHeaders(request, renderApp(request, app));
    }

    const stored = await fromStorageResponse(request, response, app);
    // Storage answers a missing path with the 404 page, which has its own headers, such as its policy.
    if (response.status === 404) {
      return withSiteHeaders(stored, `${app.manifest.base.replace(/\/$/, "")}/404`);
    }

    return withHeaders(request, stored);
  });
