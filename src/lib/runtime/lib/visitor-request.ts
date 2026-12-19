// Building a Request from another moves its body, and the checks and renderApp each ask for the visitor's request. Built once per origin request, the body moves once; a second build left it unusable, and a POST answered 500. A WeakMap lets an entry go with its request.
const visitorRequests = new WeakMap<Request, Request>();

/**
 * Rebuilds the request the visitor made. The script sees the storage origin
 * instead, which breaks routing, `Astro.url`, absolute redirects, and the
 * origin check on form posts.
 */
export function toVisitorRequest(originRequest: Request): Request {
  let visitorRequest = visitorRequests.get(originRequest);
  if (!visitorRequest) {
    visitorRequest = buildVisitorRequest(originRequest);
    visitorRequests.set(originRequest, visitorRequest);
  }
  return visitorRequest;
}

function buildVisitorRequest(request: Request): Request {
  const url = new URL(request.url);

  const protocol = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  if (protocol) url.protocol = protocol;

  url.port = "";

  const host = request.headers.get("host");
  if (host) url.host = host;

  return new Request(url, request);
}
