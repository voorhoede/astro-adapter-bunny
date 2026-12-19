/**
 * The script of a site that has no on-demand route: storage answers every
 * request, and this gives it the site's redirects, trailing slash, headers
 * and cache-control. A site with on-demand routes has script.ts, where Astro
 * does part of this.
 */
import * as BunnySDK from "@bunny.net/edgescript-sdk";
import { withRenderedCacheControl, withStoredCacheControl } from "./lib/cache-control.ts";
import { withContentType } from "./lib/content-type.ts";
import { site, siteRedirect, withSiteHeaders } from "./lib/site.ts";
import { toVisitorRequest } from "./lib/visitor-request.ts";

const { trailingSlash, base, assetsDir, files } = site.static ?? {
  trailingSlash: "ignore",
  base: "",
  assetsDir: "_astro",
  files: [],
};
const extensionless = new Set(files);

// Astro's redirect to the configured form, which a static build leaves to its host. A file keeps its path.
function trailingSlashRedirect(request: Request): Response | undefined {
  const url = new URL(request.url);
  const { pathname } = url;
  if (trailingSlash === "ignore" || pathname === "/" || /\.[^/]+$/.test(pathname) || extensionless.has(pathname)) {
    return undefined;
  }

  const wanted = trailingSlash === "always" ? `${pathname.replace(/\/+$/, "")}/` : pathname.replace(/\/+$/, "");
  if (wanted === pathname) {
    return undefined;
  }

  const status = ["GET", "HEAD"].includes(request.method) ? 301 : 308;
  return withRenderedCacheControl(new Response(null, { status, headers: { location: `${wanted}${url.search}` } }));
}

BunnySDK.net.http
  .servePullZone()
  .onOriginRequest(({ request }) => {
    const visitor = toVisitorRequest(request);
    const redirect = siteRedirect(visitor) ?? trailingSlashRedirect(visitor);
    if (redirect) {
      return Promise.resolve(withSiteHeaders(redirect, new URL(visitor.url).pathname));
    }

    return Promise.resolve(request);
  })
  .onOriginResponse(({ request, response }) => {
    const { pathname } = new URL(toVisitorRequest(request).url);
    // Storage answers a missing path with the 404 page, which has its own headers, such as its policy.
    const headersPath = response.status === 404 ? `${base}/404` : pathname;

    return Promise.resolve(
      withSiteHeaders(
        withStoredCacheControl(withContentType(response, pathname), pathname, `${base}/${assetsDir}/`),
        headersPath,
      ),
    );
  });
