import { getInput } from "@actions/core";

const HOST = new URL("https://api.bunny.net/");

type Method = "GET" | "POST" | "PUT" | "DELETE";

export class BunnyError extends Error {
  readonly status: number;
  readonly key: string | undefined;

  constructor(status: number, key: string | undefined, message: string) {
    super(message);
    this.name = "BunnyError";
    this.status = status;
    this.key = key;
  }
}

const RETRIES = 5;

// A GET reads and a DELETE removes, so repeating either after a failure changes nothing. A POST or PUT whose
// connection broke may have been carried out, and going again could make a second pull zone or edge rule.
const REPEATABLE: ReadonlySet<Method> = new Set(["GET", "DELETE"]);

// The connection was never made, so nothing was sent and any call can go again.
const NEVER_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

/** Whether fetch failed before it reached the server; Node puts the reason in the error's cause, one per address tried. */
export const wasNeverSent = (error: unknown) => {
  const cause = (error as { cause?: { code?: string; errors?: { code?: string }[] } }).cause;
  const codes = cause?.errors?.map((each) => each.code) ?? [cause?.code];
  return codes.every((code) => code !== undefined && NEVER_SENT.has(code));
};

/**
 * Calls bunny.net's API with the action's `bunny_api_key`. Paths have no
 * leading slash, such as `pullzone/123`.
 */
export const request = async <T = undefined>(
  method: Method,
  path: string,
  { body, search }: { body?: unknown; search?: Record<string, string> } = {},
): Promise<T> => {
  const url = new URL(path, HOST);
  for (const [name, value] of Object.entries(search ?? {})) {
    url.searchParams.set(name, value);
  }

  const send = () =>
    fetch(url, {
      method,
      headers: {
        AccessKey: getInput("bunny_api_key", { required: true }),
        Accept: "application/json",
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });

  // Tried again after a wait: a 429, which bunny.net answers when calls come quickly; a call that was never sent;
  // and for a call that can be repeated, a connection that broke or a 5xx.
  const repeatable = REPEATABLE.has(method);
  let response: Response;
  let attempt = 1;
  for (; ; attempt++) {
    let seconds = attempt;
    try {
      response = await send();
      const again = response.status === 429 || (repeatable && response.status >= 500);
      if (!again || attempt > RETRIES) {
        break;
      }
      seconds = Number(response.headers.get("retry-after")) || attempt;
      await response.body?.cancel();
    } catch (error) {
      if (attempt > RETRIES || !(repeatable || wasNeverSent(error))) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }

  // A DELETE that went out again and finds nothing: an earlier try removed it, though its answer never came.
  if (method === "DELETE" && attempt > 1 && response.status === 404) {
    await response.body?.cancel();
    return undefined as T;
  }

  // A DELETE, or adding an edge rule, answers without a body.
  const text = await response.text();
  const data = text ? parseJson(text) : undefined;

  if (!response.ok) {
    const error = data as { ErrorKey?: string; Message?: string } | undefined;
    throw new BunnyError(
      response.status,
      error?.ErrorKey,
      `${method} ${path} answered ${response.status}: ${error?.Message ?? text}`,
    );
  }

  return data as T;
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/**
 * Lists every item of a bunny.net list. Some lists answer a plain array, others
 * a page with `Items` and `HasMoreItems`, depending on the endpoint and query.
 */
export const requestList = async <T>(path: string, search: Record<string, string>): Promise<T[]> => {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const result = await request<T[] | { Items: T[]; HasMoreItems: boolean }>("GET", path, {
      search: { ...search, page: String(page), perPage: "1000" },
    });
    if (Array.isArray(result)) {
      return result;
    }
    items.push(...result.Items);
    if (!result.HasMoreItems) {
      return items;
    }
  }
};
