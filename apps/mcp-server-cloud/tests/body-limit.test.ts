/**
 * Request body size caps (CC-2254).
 *
 * Run:  node --import tsx --test tests/body-limit.test.ts
 *
 * Regression: POST /v1/events read and parsed the whole body before its size
 * check, so a 40 MB unauthenticated POST raised RSS to 443 MB on a 512 MB VM.
 *
 * Each test sends a body through a stream that counts the bytes the server
 * pulls from it. "Not parsed" is asserted as "not read": an oversize body with
 * Content-Length is refused with zero bytes pulled, and a chunked one is
 * abandoned once it passes the cap.
 */

import { describe, it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

// ─── Fake env BEFORE importing the app ─────────────────────────────────────
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
process.env.UPSTASH_REDIS_REST_URL = "https://test.upstash.io";
process.env.UPSTASH_REDIS_REST_TOKEN = "test-redis-token";
process.env.JWT_SECRET = "test-jwt-secret-min-32-characters-long";
process.env.NODE_ENV = "test";
process.env.PORT = "0";
process.env.METRICS_AUTH_TOKEN = "";
process.env.CCC_STRIPE_WEBHOOK_SECRET = "whsec_test_secret_for_unit_tests_only"; // cp-secret-ok: test-only fixture

const { app } = await import("../src/index.js");
const { db } = await import("../src/db/client.js");
const { createStripeWebhookApp } = await import("../src/routes/stripe-webhook.js");
const { getTelemetryCounters } = await import("../src/routes/events.js");
const { EVENTS_BODY_LIMIT_BYTES, DEFAULT_BODY_LIMIT_BYTES } = await import(
  "../src/middleware/body-limit.js"
);

const MB = 1024 * 1024;
const CHUNK_BYTES = 16 * 1024;

type Fetcher = { fetch: (request: Request) => Response | Promise<Response> };

// A body of `totalBytes` spaces that records how much of it was pulled.
// highWaterMark 0: nothing is produced until a reader actually asks for it.
function countingBody(totalBytes: number) {
  const chunk = new Uint8Array(CHUNK_BYTES).fill(0x20);
  let pulled = 0;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (pulled >= totalBytes) {
          controller.close();
          return;
        }
        pulled += chunk.length;
        controller.enqueue(chunk);
      },
    },
    { highWaterMark: 0 }
  );
  return { stream, pulled: () => pulled };
}

type PostOptions = {
  headers?: Record<string, string>;
  /** Declare the size up front. Omit for a chunked (no Content-Length) body. */
  declareLength?: boolean;
};

async function postBytes(target: Fetcher, path: string, totalBytes: number, options: PostOptions = {}) {
  const body = countingBody(totalBytes);
  const headers: Record<string, string> = { "content-type": "application/json", ...options.headers };
  if (options.declareLength) headers["content-length"] = String(totalBytes);
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers,
    body: body.stream,
    duplex: "half",
  };
  const res = await target.fetch(new Request(`http://test${path}`, init));
  return { res, pulled: body.pulled() };
}

async function assertPayloadTooLarge(res: Response, limit: number): Promise<void> {
  assert.equal(res.status, 413);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  assert.deepEqual(await res.json(), { error: `Payload exceeds ${limit} byte limit` });
}

// Real auth + rate-limit middleware against in-memory backend doubles.
function mockBackends(t: TestContext): void {
  t.mock.method(globalThis, "fetch", async (_input: string | URL | Request, init?: RequestInit) => {
    const commands = JSON.parse(String(init?.body));
    const result = (command: unknown[]) => ({
      result: String(command[0]).toLowerCase().startsWith("eval") ? [59, 60] : 1,
    });
    return Response.json(Array.isArray(commands[0]) ? commands.map(result) : result(commands));
  });
  t.mock.method(db, "from", (table: string) => {
    const query = {
      select() { return query; },
      eq() { return query; },
      update() { return query; },
      async gte() { return { count: 0, error: null }; },
      async maybeSingle() {
        return {
          error: null,
          data: table === "users"
            ? { user_id: "body-limit-user", tier: "free", license_key: "test-license" }
            : { calls_used: 0 },
        };
      },
    };
    return query;
  });
  t.mock.method(db, "rpc", async (name: string) => ({
    data: name === "get_effective_cap" ? 1000 : null,
    error: null,
  }));
}

const AUTH = { authorization: `Bearer ${jwt.sign({ sub: "body-limit-user" }, process.env.JWT_SECRET!)}` };

describe("AC-1 POST /v1/events body limit (64 KB, unauthenticated)", () => {
  it("refuses a 40 MB body by Content-Length without reading any of it", async () => {
    const before = getTelemetryCounters();
    const { res, pulled } = await postBytes(app, "/v1/events", 40 * MB, { declareLength: true });
    await assertPayloadTooLarge(res, EVENTS_BODY_LIMIT_BYTES);
    assert.equal(pulled, 0, "no body bytes may be read once Content-Length is over the cap");
    assert.deepEqual(getTelemetryCounters(), before);
  });

  it("stops reading a 40 MB chunked body once it passes the cap", async () => {
    const { res, pulled } = await postBytes(app, "/v1/events", 40 * MB);
    await assertPayloadTooLarge(res, EVENTS_BODY_LIMIT_BYTES);
    assert.ok(
      pulled <= EVENTS_BODY_LIMIT_BYTES + CHUNK_BYTES,
      `read ${pulled} bytes of a chunked body; expected at most cap + one chunk`
    );
  });

  it("caps the raw bytes: one byte over is refused, a padded valid batch under the cap is accepted", async () => {
    const batch = JSON.stringify({
      events: [{ name: "hook_fired", distinct_id: "body-limit-padding", properties: {} }],
    });
    const post = (bytes: number) =>
      app.fetch(
        new Request("http://test/v1/events", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: batch.padEnd(bytes, " "),
        })
      );

    await assertPayloadTooLarge(await post(EVENTS_BODY_LIMIT_BYTES + 1), EVENTS_BODY_LIMIT_BYTES);

    const accepted = await post(EVENTS_BODY_LIMIT_BYTES);
    assert.equal(accepted.status, 200);
    assert.equal(((await accepted.json()) as { accepted: number }).accepted, 1);
  });
});

describe("AC-2 POST /webhooks/stripe body limit (1 MB)", () => {
  function harness() {
    const seen: string[] = [];
    const webhook = createStripeWebhookApp({
      constructEvent: (payload) => {
        seen.push(payload);
        throw new Error("signature check reached");
      },
    });
    return { webhook, seen };
  }
  const SIGNED = { headers: { "stripe-signature": "t=1,v1=unused" } };

  it("refuses an oversize body by Content-Length before signature verification", async () => {
    const { webhook, seen } = harness();
    const { res, pulled } = await postBytes(webhook, "/", 40 * MB, { ...SIGNED, declareLength: true });
    await assertPayloadTooLarge(res, DEFAULT_BODY_LIMIT_BYTES);
    assert.equal(pulled, 0);
    assert.equal(seen.length, 0, "constructEvent must not run for an oversize body");
  });

  it("stops reading an oversize chunked body at the cap", async () => {
    const { webhook, seen } = harness();
    const { res, pulled } = await postBytes(webhook, "/", 40 * MB, SIGNED);
    await assertPayloadTooLarge(res, DEFAULT_BODY_LIMIT_BYTES);
    assert.ok(pulled <= DEFAULT_BODY_LIMIT_BYTES + CHUNK_BYTES, `read ${pulled} bytes`);
    assert.equal(seen.length, 0);
  });

  it("still hands a body under the cap to signature verification intact", async () => {
    const { webhook, seen } = harness();
    const { res } = await postBytes(webhook, "/", 512 * 1024, SIGNED);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: "Invalid signature" });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].length, 512 * 1024);
  });
});

for (const route of [
  { path: "/v1/call", headers: {} },
  { path: "/mcp", headers: { accept: "application/json, text/event-stream" } },
]) {
  describe(`AC-2 POST ${route.path} body limit (1 MB, after auth)`, () => {
    it("refuses an authenticated oversize body by Content-Length without reading it", async (t) => {
      mockBackends(t);
      const { res, pulled } = await postBytes(app, route.path, 40 * MB, {
        headers: { ...route.headers, ...AUTH },
        declareLength: true,
      });
      await assertPayloadTooLarge(res, DEFAULT_BODY_LIMIT_BYTES);
      assert.equal(pulled, 0);
    });

    it("stops reading an authenticated oversize chunked body at the cap", async (t) => {
      mockBackends(t);
      const { res, pulled } = await postBytes(app, route.path, 40 * MB, {
        headers: { ...route.headers, ...AUTH },
      });
      await assertPayloadTooLarge(res, DEFAULT_BODY_LIMIT_BYTES);
      assert.ok(pulled <= DEFAULT_BODY_LIMIT_BYTES + CHUNK_BYTES, `read ${pulled} bytes`);
    });

    it("answers an unauthenticated oversize request with 401 and never reads the body", async () => {
      const { res, pulled } = await postBytes(app, route.path, 40 * MB, { headers: route.headers });
      assert.equal(res.status, 401);
      assert.equal(pulled, 0);
    });
  });
}
