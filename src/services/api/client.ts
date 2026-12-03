import { env } from "@/config/env";
import { ApiError, type ApiErrorCode } from "@/lib/errors";

export interface RequestOptions {
  headers?: Record<string, string>;
  query?: Record<string, string | undefined>;
  body?: unknown;
  signal?: AbortSignal;
}

const KNOWN_CODES: ReadonlySet<string> = new Set<ApiErrorCode>([
  "validation_error",
  "invalid_json",
  "unauthorized",
  "forbidden",
  "not_found",
  "conflict",
  "upstream_error",
  "internal_error",
]);

/** Thin fetch wrapper that turns api-protocol's `{ error: { code, message, details } }` into `ApiError`. */
export async function apiRequest<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  opts: RequestOptions = {},
): Promise<T> {
  const url = new URL(`${env.apiUrl}${path}`, window.location.origin);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, v);

  const hasBody = opts.body !== undefined;
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: { ...(hasBody ? { "content-type": "application/json" } : {}), ...opts.headers },
      body: hasBody ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiError(0, "network_error", "Can't reach the API. Is it running?");
  }

  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }

  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
    const code = err?.code && KNOWN_CODES.has(err.code) ? (err.code as ApiErrorCode) : "unknown";
    throw new ApiError(res.status, code, err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return json as T;
}
