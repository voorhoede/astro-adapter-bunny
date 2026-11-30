import { createApp } from "astro/app/entrypoint";
import * as BunnySDK from "@bunny.net/edgescript-sdk";
import {
  fromStorageResponse,
  isStoredNotFoundPage,
  isStoredPath,
  methodNotAllowed,
  toStorageRequest,
  toVisitorRequest,
} from "./lib/bunny-helpers.ts";
import { renderApp } from "./lib/render-app.ts";
import { withSiteHeaders } from "./lib/site-headers.ts";
import { trailingSlashRedirect } from "./lib/trailing-slash-redirect.ts";

const app = createApp();

// Every response the script answers with gets the headers of the site's `_headers`.
const respond = async (originRequest: Request, response: Promise<Response>): Promise<Response> =>
  withSiteHeaders(await response, new URL(toVisitorRequest(originRequest).url).pathname);

BunnySDK.net.http
  .servePullZone()
  .onOriginRequest(({ request }) => {
    if (!["GET", "HEAD"].includes(request.method)) {
      if (isStoredPath(request, app)) {
        return respond(request, methodNotAllowed());
      }

      return respond(request, renderApp(request, app));
    }

    const redirect = trailingSlashRedirect(request, app);
    if (redirect) {
      return respond(request, Promise.resolve(redirect));
    }

    return toStorageRequest(request, app);
  })
  .onOriginResponse(({ request, response }) => {
    if (response.status === 404 && !isStoredNotFoundPage(request, app)) {
      return respond(request, renderApp(request, app));
    }

    return respond(request, fromStorageResponse(request, response, app));
  });
