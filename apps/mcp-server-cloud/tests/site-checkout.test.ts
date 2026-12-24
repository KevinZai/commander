/**
 * CC-2202: the site's checkout route (site/app/api/stripe/checkout/route.ts).
 *
 * The site has no test runner in the gate, so its route is tested here. The real route file is loaded; only its
 * imports (next/server, the session, Stripe and the account lookup) are replaced, through node's module hooks.
 *
 * Run:  node --import tsx --test tests/site-checkout.test.ts
 */

import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";

type State = { session: unknown; userId: string | null; created: Array<Record<string, unknown>>; fail: boolean };
const state: State = { session: null, userId: null, created: [], fail: false };
(globalThis as Record<string, unknown>).__checkoutTest = state;

const STUBS: Record<string, string> = {
  "next/server": "exports.NextResponse = Response; exports.NextRequest = Request;",
  "@/auth": "exports.auth = async () => globalThis.__checkoutTest.session;",
  "@/lib/billing-user": "exports.billingUserIdFromSession = async () => globalThis.__checkoutTest.userId;",
  "@/lib/stripe": `
    exports.PRICE_IDS = { proMonthly: "price_month", proYearly: "", teamMonthly: "price_team", teamYearly: "price_team_y" };
    exports.getStripe = () => ({ checkout: { sessions: { create: async (args) => {
      const state = globalThis.__checkoutTest;
      if (state.fail) throw new Error("No such customer: cus_secret");
      state.created.push(args);
      return { url: "https://checkout.stripe.test/s" };
    } } } });`,
};
registerHooks({
  resolve: (specifier, context, next) =>
    specifier in STUBS ? { url: `stub:${specifier}`, format: "commonjs", shortCircuit: true } : next(specifier, context),
  load: (url, context, next) =>
    url.startsWith("stub:") ? { format: "commonjs", source: STUBS[url.slice(5)]!, shortCircuit: true } : next(url, context),
});

const route = (await import(new URL("../../../site/app/api/stripe/checkout/route.ts", import.meta.url).href)) as {
  POST: (req: Request) => Promise<Response>;
};
const post = (body: unknown) =>
  route.POST(new Request("http://site.test/api/stripe/checkout", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  process.env.CCC_CHECKOUT_ENABLED = "1";
  Object.assign(state, { session: { user: { name: "dev" } }, userId: "user-1", created: [], fail: false });
});

describe("CC-2202 checkout route", () => {
  it("is off unless CCC_CHECKOUT_ENABLED is exactly 1", async () => {
    for (const value of [undefined, "", "0", "true"]) {
      if (value === undefined) delete process.env.CCC_CHECKOUT_ENABLED;
      else process.env.CCC_CHECKOUT_ENABLED = value;
      assert.equal((await post({ plan: "pro-monthly" })).status, 503);
    }
    assert.equal(state.created.length, 0);
  });

  it("refuses an anonymous caller", async () => {
    state.session = null;
    assert.equal((await post({ plan: "pro-monthly" })).status, 401);
    assert.equal(state.created.length, 0);
  });

  it("refuses a signed-in caller with no CC Commander account", async () => {
    state.userId = null;
    assert.equal((await post({ plan: "pro-monthly" })).status, 503);
    assert.equal(state.created.length, 0);
  });

  it("refuses a caller-supplied price, an unknown plan and a malformed body", async () => {
    for (const body of [{ priceId: "price_cheap" }, { plan: "team-monthly" }, { plan: "toString" }, { plan: ["pro-monthly"] }, null]) {
      assert.equal((await post(body)).status, 400, JSON.stringify(body));
    }
    assert.equal(state.created.length, 0);
  });

  it("refuses a plan whose price is not configured", async () => {
    assert.equal((await post({ plan: "pro-yearly" })).status, 503);
    assert.equal(state.created.length, 0);
  });

  it("binds the checkout and the subscription to the user, at the server's price", async () => {
    const res = await post({ plan: "pro-monthly", priceId: "price_cheap", userId: "someone-else" });
    assert.equal(res.status, 200);
    const [args] = state.created;
    assert.deepEqual(args!.line_items, [{ price: "price_month", quantity: 1 }]);
    assert.equal(args!.client_reference_id, "user-1");
    assert.deepEqual(args!.subscription_data, { metadata: { ccc_user_id: "user-1" } });
  });

  it("returns to a page that exists", async () => {
    await post({ plan: "pro-monthly" });
    const { pathname } = new URL(String(state.created[0]!.success_url));
    assert.ok(existsSync(new URL(`../../../site/app${pathname}/page.tsx`, import.meta.url)), pathname);
  });

  it("does not leak Stripe error text", async (t) => {
    t.mock.method(console, "error", () => undefined);
    state.fail = true;
    const res = await post({ plan: "pro-monthly" });
    assert.equal(res.status, 502);
    assert.doesNotMatch(await res.text(), /cus_secret/);
  });
});
