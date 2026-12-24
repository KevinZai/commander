/**
 * The site's creator routes (site/app/api/creator/click and signup). Neither stores anything yet, so click must not
 * read or log the visitor and signup must stay closed. Loads the real route files, like site-checkout.test.ts.
 */

import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { inspect } from "node:util";

const session = { asked: 0 };
(globalThis as Record<string, unknown>).__creatorTest = session;
const STUBS: Record<string, string> = {
  "next/server": "exports.NextResponse = Response; exports.NextRequest = Request;",
  "@/auth": "exports.auth = async () => { globalThis.__creatorTest.asked++; return null; };",
};
registerHooks({
  resolve: (specifier, context, next) =>
    specifier in STUBS ? { url: `creator-stub:${specifier}`, format: "commonjs", shortCircuit: true } : next(specifier, context),
  load: (url, context, next) =>
    url.startsWith("creator-stub:")
      ? { format: "commonjs", source: STUBS[url.slice("creator-stub:".length)]!, shortCircuit: true }
      : next(url, context),
});

type Route = { POST: (req: Request) => Promise<Response> };
const load = async (name: string) =>
  (await import(new URL(`../../../site/app/api/creator/${name}/route.ts`, import.meta.url).href)) as Route;
const click = await load("click");
const signup = await load("signup");

describe("creator click", () => {
  const VISITOR = { "x-forwarded-for": "203.0.113.7", "x-real-ip": "203.0.113.8", "user-agent": "VisitorBrowser/1", referer: "https://from.test/page" };
  const post = (body: string) =>
    click.POST(new Request("http://site.test/api/creator/click", { method: "POST", headers: VISITOR, body }));

  it("records nothing, says so, and writes nothing about the visitor", async (t) => {
    const written: string[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      t.mock.method(console, method, (...args: unknown[]) => void written.push(inspect(args, { depth: 6 })));
    }
    for (const stream of [process.stdout, process.stderr]) {
      const real = stream.write.bind(stream) as (...args: unknown[]) => boolean;
      t.mock.method(stream, "write", (...args: unknown[]) => {
        written.push(String(args[0]));
        return real(...args);
      });
    }
    const res = await post(JSON.stringify({ slug: "kzic" }));
    await new Promise((resolve) => setTimeout(resolve, 20)); // a log written after the response
    t.mock.restoreAll();
    assert.deepEqual(await res.json(), { ok: true, recorded: false });
    for (const value of Object.values(VISITOR)) {
      assert.ok(!written.join("\n").includes(value), `wrote ${value}`);
    }
  });

  it("answers 400 without a slug, whatever the body is", async () => {
    for (const body of ["null", "[]", "{}", "not json", '{"slug":7}']) assert.equal((await post(body)).status, 400, body);
  });
});

describe("creator signup", () => {
  afterEach(() => {
    delete process.env.CREATOR_PROGRAM_ENABLED;
    session.asked = 0;
  });
  const post = () => signup.POST(new Request("http://site.test/api/creator/signup", { method: "POST" }));

  it("is closed unless CREATOR_PROGRAM_ENABLED is exactly 1, before it asks for the session", async () => {
    for (const value of [undefined, "", "0", "true"]) {
      if (value !== undefined) process.env.CREATOR_PROGRAM_ENABLED = value;
      assert.equal((await post()).status, 503);
    }
    assert.equal(session.asked, 0);
  });

  it("asks for a session once it is open", async () => {
    process.env.CREATOR_PROGRAM_ENABLED = "1";
    assert.equal((await post()).status, 401);
    assert.equal(session.asked, 1);
  });
});
