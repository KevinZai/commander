// Request body size caps (CC-2254).
//
// Every route that reads a body mounts one of these BEFORE the handler parses
// it. A request with Content-Length over the cap is refused without reading a
// byte; a chunked request is read up to the cap and no further.

import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";

/** POST /v1/events: unauthenticated telemetry batches. */
export const EVENTS_BODY_LIMIT_BYTES = 64 * 1024;
/** /v1/call, /mcp and /webhooks/stripe. */
export const DEFAULT_BODY_LIMIT_BYTES = 1024 * 1024;

export function jsonBodyLimit(maxSize: number): MiddlewareHandler {
  return bodyLimit({
    maxSize,
    // Return the 413 here: bodyLimit's default handler throws, and the app's
    // global onError would turn that into a 500.
    onError: (c) => c.json({ error: `Payload exceeds ${maxSize} byte limit` }, 413),
  });
}
