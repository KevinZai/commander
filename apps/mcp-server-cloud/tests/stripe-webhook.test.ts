/**
 * Stripe webhook tests — signature validation + tier-flip event handling.
 *
 * Run:  node --import tsx --test tests/stripe-webhook.test.ts
 *
 * Signatures are generated with the real `stripe` package
 * (generateTestHeaderString), so the valid-signature path exercises the
 * SDK's actual constructEvent verification — no mocked crypto.
 * The database is an in-memory fake installed at `db.from` (tests/helpers/fake-db.ts), so the real queries run.
 */

import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";

// ─── Fake env BEFORE importing app modules ─────────────────────────────────
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
process.env.UPSTASH_REDIS_REST_URL = "https://test.upstash.io";
process.env.UPSTASH_REDIS_REST_TOKEN = "test-redis-token";
process.env.JWT_SECRET = "test-jwt-secret-min-32-characters-long";
process.env.NODE_ENV = "test";

const WEBHOOK_SECRET = "whsec_test_secret_for_unit_tests_only";
const PRICE_PRO_MONTHLY = "price_test_pro_monthly";
const PRICE_PRO_YEARLY = "price_test_pro_yearly";
const PRICE_FOUNDERS = "price_test_founders_onetime";

process.env.CCC_STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
process.env.CCC_STRIPE_PRICE_PRO_MONTHLY = PRICE_PRO_MONTHLY;
process.env.CCC_STRIPE_PRICE_PRO_YEARLY = PRICE_PRO_YEARLY;
process.env.CCC_STRIPE_PRICE_FOUNDERS = PRICE_FOUNDERS;

const { createStripeWebhookApp } = await import("../src/routes/stripe-webhook.js");
const { db } = await import("../src/db/client.js");
const { logger } = await import("../src/lib/logger.js");
const { fakeDb, subscriptionsTable, usersTable } = await import("./helpers/fake-db.js");
import type { FakeDb, Row } from "./helpers/fake-db.js";

// Signature helper backed by the real SDK (verification also uses the SDK).
const stripe = new Stripe("sk_test_placeholder_signing_only");
function signedHeaders(payload: string): Record<string, string> {
  return {
    "stripe-signature": stripe.webhooks.generateTestHeaderString({
      payload,
      secret: WEBHOOK_SECRET,
    }),
    "content-type": "application/json",
  };
}

const USER = "8a68e2f2-0000-4000-8000-000000000001";
const OTHER_USER = "8a68e2f2-0000-4000-8000-000000000002";
const T0 = 1_790_000_000;

function post(app: ReturnType<typeof createStripeWebhookApp>, body: string, headers: Record<string, string>) {
  return app.fetch(new Request("http://test/", { method: "POST", headers, body }));
}

let nextEvent = 1;
function eventPayload(type: string, object: Record<string, unknown>, created = T0): string {
  return JSON.stringify({
    id: `evt_test_${nextEvent++}`,
    object: "event",
    api_version: "2025-01-01",
    created,
    type,
    data: { object },
    livemode: false,
    pending_webhooks: 0,
    request: { id: null, idempotency_key: null },
  });
}

let fake: FakeDb;
let app: ReturnType<typeof createStripeWebhookApp>;

/** Install a fresh database. `migrated: false` is the production schema on main, without migration 003. */
function useDb(users: Row[], { migrated = true } = {}) {
  fake = fakeDb({ users: usersTable(users), ...(migrated ? { stripe_subscriptions: subscriptionsTable() } : {}) });
  (db as unknown as { from: unknown }).from = fake.from;
}
const user = (id = USER) => fake.tables.users!.rows.find((row) => row.user_id === id)!;
const tier = (id = USER) => user(id).tier;

async function deliver(payload: string): Promise<number> {
  return (await post(app, payload, signedHeaders(payload))).status;
}
function subscription(event: "created" | "updated" | "deleted", fields: Row = {}, created = T0): string {
  return eventPayload(`customer.subscription.${event}`, {
    id: "sub_1",
    object: "subscription",
    customer: "cus_1",
    status: event === "deleted" ? "canceled" : "active",
    metadata: { ccc_user_id: USER },
    items: { data: [{ price: { id: PRICE_PRO_MONTHLY } }] },
    ...fields,
  }, created);
}
function foundersCheckout(fields: Row = {}, type = "checkout.session.completed"): string {
  return eventPayload(type, {
    id: "cs_1",
    object: "checkout.session",
    mode: "payment",
    payment_status: "paid",
    customer: "cus_1",
    client_reference_id: USER,
    metadata: { ccc_price_id: PRICE_FOUNDERS },
    ...fields,
  });
}
function subscriptionCheckout(fields: Row = {}): string {
  return eventPayload("checkout.session.completed", {
    id: "cs_2",
    object: "checkout.session",
    mode: "subscription",
    payment_status: "paid",
    customer: "cus_1",
    subscription: "sub_1",
    client_reference_id: USER,
    ...fields,
  });
}

beforeEach(() => {
  process.env.CCC_STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.CCC_STRIPE_PRICE_FOUNDERS = PRICE_FOUNDERS;
  delete process.env.CCC_STRIPE_PRICE_PRO_RETIRED;
  useDb([{ user_id: USER, stripe_customer_id: "cus_1" }, { user_id: OTHER_USER }]);
  app = createStripeWebhookApp();
});

// ─── Signature validation ──────────────────────────────────────────────────
describe("stripe webhook signature validation", () => {
  it("rejects a missing stripe-signature header with 400", async () => {
    const res = await post(app, eventPayload("customer.subscription.created", {}), {
      "content-type": "application/json",
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /signature/i);
    assert.equal(fake.writes.length, 0);
  });

  it("rejects an invalid signature with 400", async () => {
    const res = await post(app, eventPayload("customer.subscription.created", {}), {
      "stripe-signature": "t=123,v1=deadbeef",
      "content-type": "application/json",
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: string };
    assert.equal(body.error, "Invalid signature");
    assert.equal(fake.writes.length, 0);
  });

  it("rejects a signature computed with the WRONG secret", async () => {
    const payload = eventPayload("customer.subscription.created", {});
    const wrongSig = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: "whsec_completely_different_secret",
    });
    const res = await post(app, payload, {
      "stripe-signature": wrongSig,
      "content-type": "application/json",
    });
    assert.equal(res.status, 400);
    assert.equal(fake.writes.length, 0);
  });

  it("rejects a validly-signed but tampered payload", async () => {
    const payload = eventPayload("customer.subscription.created", {});
    const headers = signedHeaders(payload);
    const tampered = payload.replace("evt_test_", "evt_evil_");
    const res = await post(app, tampered, headers);
    assert.equal(res.status, 400);
    assert.equal(fake.writes.length, 0);
  });

  it("returns 503 when CCC_STRIPE_WEBHOOK_SECRET is unset (dark/unconfigured)", async () => {
    delete process.env.CCC_STRIPE_WEBHOOK_SECRET;
    const res = await post(app, "{}", { "content-type": "application/json" });
    assert.equal(res.status, 503);
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /not configured/i);
  });
});

// ─── Tier flips ────────────────────────────────────────────────────────────
describe("stripe webhook tier flips", () => {
  for (const [name, price] of [["monthly", PRICE_PRO_MONTHLY], ["yearly", PRICE_PRO_YEARLY]] as const) {
    it(`subscription.created with the pro ${name} price flips tier to pro`, async () => {
      assert.equal(await deliver(subscription("created", { items: { data: [{ price: { id: price } }] } })), 200);
      assert.equal(tier(), "pro");
      assert.equal(tier(OTHER_USER), "free");
    });
  }

  it("subscription.created with an UNKNOWN price does NOT flip the tier", async () => {
    const items = { data: [{ price: { id: "price_other" } }] };
    assert.equal(await deliver(subscription("created", { items })), 200);
    assert.equal(tier(), "free");
    assert.deepEqual(fake.writes.filter(({ table }) => table === "users"), []);
  });

  it("a subscription with an UNKNOWN price that names no known user is ignored", async () => {
    const items = { data: [{ price: { id: "price_other" } }] };
    for (const metadata of [{}, { ccc_user_id: "8a68e2f2-0000-4000-8000-00000000dead" }]) {
      assert.equal(await deliver(subscription("created", { items, metadata })), 200);
    }
    assert.equal(fake.writes.length, 0);
  });

  it("subscription.deleted flips a pro customer back to free", async () => {
    await deliver(subscription("created"));
    assert.equal(await deliver(subscription("deleted", {}, T0 + 60)), 200);
    assert.equal(tier(), "free");
  });

  it("checkout.session.completed in subscription mode links the customer but leaves the flip to the subscription event", async () => {
    useDb([{ user_id: USER }]);
    assert.equal(await deliver(subscriptionCheckout()), 200);
    assert.equal(user().stripe_customer_id, "cus_1");
    assert.equal(tier(), "free");
    assert.equal(await deliver(subscription("created", { metadata: {} })), 200);
    assert.equal(tier(), "pro");
  });

  it("unhandled event types are acknowledged with 200 and no DB writes", async () => {
    const payload = eventPayload("invoice.paid", { id: "in_1", object: "invoice" });
    const res = await post(app, payload, signedHeaders(payload));
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as { received: boolean }).received, true);
    assert.equal(fake.writes.length, 0);
  });
});

// ─── CC-2200: acknowledge only after fulfilment ─────────────────────────────
describe("CC-2200 acknowledgement", () => {
  it("does not acknowledge a subscription when the database update fails", async () => {
    fake.intercept = ({ table, op }) => (table === "users" && op === "update" ? { code: "57014", message: "timeout" } : undefined);
    const payload = subscription("created");
    assert.equal(await deliver(payload), 500);
    fake.intercept = () => undefined;
    assert.equal(await deliver(payload), 200, "the redelivery finishes the job");
    assert.equal(tier(), "pro");
  });

  it("does not acknowledge a failed downgrade, and the redelivery applies it", async () => {
    await deliver(subscription("created"));
    fake.intercept = ({ table, op }) => (table === "users" && op === "update" ? { code: "57014", message: "timeout" } : undefined);
    const payload = subscription("deleted", {}, T0 + 60);
    assert.equal(await deliver(payload), 500);
    fake.intercept = () => undefined;
    assert.equal(await deliver(payload), 200);
    assert.equal(tier(), "free");
  });

  it("does not acknowledge a subscription, or a paid Founders checkout, that matches no user", async () => {
    useDb([{ user_id: OTHER_USER }]);
    assert.equal(await deliver(subscription("created")), 500);
    assert.equal(await deliver(foundersCheckout()), 500);
    assert.equal(tier(OTHER_USER), "free");
  });

  it("subscription before checkout: refused, then applied on redelivery", async () => {
    useDb([{ user_id: USER }]);
    const created = subscription("created", { metadata: {} });
    assert.equal(await deliver(created), 500);
    assert.equal(await deliver(subscriptionCheckout()), 200);
    assert.equal(await deliver(created), 200);
    assert.equal(tier(), "pro");
  });

  it("does not acknowledge a subscription while no Pro price is configured", async (t) => {
    t.after(() => {
      process.env.CCC_STRIPE_PRICE_PRO_MONTHLY = PRICE_PRO_MONTHLY;
      process.env.CCC_STRIPE_PRICE_PRO_YEARLY = PRICE_PRO_YEARLY;
    });
    delete process.env.CCC_STRIPE_PRICE_PRO_MONTHLY;
    delete process.env.CCC_STRIPE_PRICE_PRO_YEARLY;
    assert.equal(await deliver(subscription("created")), 500);
    assert.equal(fake.writes.length, 0);
  });

  it("two users sharing a Stripe customer: only the user the checkout names gets pro", async () => {
    const created = subscription("created", { metadata: {} });
    assert.equal(await deliver(created), 500, "the customer alone does not say who bought");
    assert.equal(tier(), "free");
    assert.equal(await deliver(subscriptionCheckout({ client_reference_id: OTHER_USER })), 200);
    assert.equal(await deliver(created), 200);
    assert.equal(tier(OTHER_USER), "pro");
    assert.equal(tier(), "free");
  });

  it("a reference that names nobody does not fall back to the customer's user", async () => {
    const nobody = "8a68e2f2-0000-4000-8000-00000000dead";
    assert.equal(await deliver(subscriptionCheckout({ client_reference_id: nobody })), 500);
    assert.equal(await deliver(foundersCheckout({ client_reference_id: nobody })), 500);
    assert.equal(await deliver(subscription("created", { metadata: { ccc_user_id: nobody } })), 500);
    assert.equal(fake.writes.length, 0);
  });

  it("never matches a user by the checkout email", async () => {
    useDb([{ user_id: USER, email: "buyer@example.com" }]);
    const byEmail = { client_reference_id: null, customer_details: { email: "buyer@example.com" } };
    assert.equal(await deliver(foundersCheckout(byEmail)), 500);
    assert.equal(await deliver(subscriptionCheckout(byEmail)), 200, "nothing to apply; the subscription event is refused");
    assert.equal(tier(), "free");
    assert.equal(user().stripe_customer_id, null);
  });

  it("fails closed on the schema without migration 003: subscription events write nothing", async () => {
    useDb([{ user_id: USER, stripe_customer_id: "cus_1" }], { migrated: false });
    for (const payload of [subscription("created"), subscription("deleted"), subscriptionCheckout()]) {
      assert.equal(await deliver(payload), 500);
    }
    assert.equal(fake.writes.length, 0);
  });
});

// ─── CC-2200: replays and ordering ──────────────────────────────────────────
describe("CC-2200 idempotency and ordering", () => {
  it("a replayed event changes nothing", async () => {
    const payload = subscription("created");
    assert.equal(await deliver(payload), 200);
    const writes = fake.writes.length;
    assert.equal(await deliver(payload), 200);
    assert.equal(fake.writes.length, writes);
  });

  it("a late or replayed `created` does not revive a cancelled subscription", async () => {
    const created = subscription("created");
    assert.equal(await deliver(subscription("deleted", {}, T0 + 60)), 200);
    assert.equal(await deliver(created), 200);
    assert.equal(tier(), "free");
    assert.equal(await deliver(subscription("updated", {}, T0 + 90)), 200);
    assert.equal(tier(), "free", "a cancelled subscription is final");
  });

  it("grants on activation, not on an incomplete subscription", async () => {
    assert.equal(await deliver(subscription("created", { status: "incomplete" })), 200);
    assert.equal(tier(), "free");
    assert.equal(await deliver(subscription("updated", {}, T0)), 200);
    assert.equal(tier(), "pro");
    assert.equal(await deliver(subscription("created", { status: "incomplete" })), 200);
    assert.equal(tier(), "pro", "a same-second `incomplete` does not undo `active`");
  });

  it("an older update does not override a newer one", async () => {
    await deliver(subscription("created"));
    await deliver(subscription("updated", { status: "unpaid" }, T0 + 60));
    assert.equal(tier(), "free");
    assert.equal(await deliver(subscription("updated", { status: "active" }, T0 + 30)), 200);
    assert.equal(tier(), "free");
    await deliver(subscription("updated", { status: "active" }, T0 + 90));
    assert.equal(tier(), "pro");
  });

  it("cancelling one of two active subscriptions keeps pro until the last one ends", async () => {
    await deliver(subscription("created"));
    await deliver(subscription("created", { id: "sub_2" }, T0 + 10));
    await deliver(subscription("deleted", { id: "sub_2" }, T0 + 20));
    assert.equal(tier(), "pro");
    await deliver(subscription("deleted", {}, T0 + 30));
    assert.equal(tier(), "free");
  });

  it("a returning buyer with a new Stripe customer id is matched through their checkout", async () => {
    user().stripe_customer_id = "cus_old";
    await deliver(subscriptionCheckout({ customer: "cus_new" }));
    assert.equal(await deliver(subscription("created", { customer: "cus_new", metadata: {} })), 200);
    assert.equal(tier(), "pro");
    assert.equal(user().stripe_customer_id, "cus_old");
  });

  it("a subscription that never became active does not remove a manually granted pro", async () => {
    user().tier = "pro";
    await deliver(subscription("created", { status: "incomplete" }));
    assert.equal(await deliver(subscription("updated", { status: "incomplete_expired" }, T0 + 60)), 200);
    assert.equal(tier(), "pro");
  });

  it("an unrecognised price keeps current access, and cancelling still ends it", async () => {
    await deliver(subscription("created"));
    const items = { data: [{ price: { id: "price_other" } }] };
    assert.equal(await deliver(subscription("updated", { items }, T0 + 60)), 200);
    assert.equal(tier(), "pro");
    assert.equal(await deliver(subscription("deleted", { items }, T0 + 90)), 200);
    assert.equal(tier(), "free");
  });

  it("a late older event does not remove pro after a newer event with an unrecognised price", async () => {
    await deliver(subscription("created"));
    await deliver(subscription("updated", { items: { data: [{ price: { id: "price_other" } }] } }, T0 + 60));
    assert.equal(await deliver(subscription("updated", { status: "unpaid" }, T0 + 30)), 200);
    assert.equal(tier(), "pro");
    await deliver(subscription("updated", { status: "unpaid" }, T0 + 90));
    assert.equal(tier(), "free");
  });

  it("an unrecognised price on a subscription that has not started does not swallow the late activation", async () => {
    await deliver(subscriptionCheckout());
    await deliver(subscription("updated", { items: { data: [{ price: { id: "price_other" } }] } }, T0 + 60));
    assert.equal(tier(), "free");
    assert.equal(await deliver(subscription("created")), 200);
    assert.equal(tier(), "pro");
  });

  it("cancelling a subscription that never became active does not remove a manually granted pro", async () => {
    user().tier = "pro";
    await deliver(subscription("created", { status: "incomplete" }));
    assert.equal(await deliver(subscription("deleted", {}, T0 + 60)), 200);
    assert.equal(tier(), "pro");
  });

  it("re-reads and converges when another delivery changes the subscription mid-flight", async () => {
    await deliver(subscription("created"));
    let raced = false;
    fake.intercept = ({ table, op }) => {
      if (raced || table !== "stripe_subscriptions" || op !== "update") return;
      raced = true;
      Object.assign(fake.tables.stripe_subscriptions!.rows[0]!, { state: "ended", event_created: T0 + 90 });
    };
    assert.equal(await deliver(subscription("updated", { status: "past_due" }, T0 + 60)), 200);
    assert.ok(raced);
    assert.equal(tier(), "free");
  });

  it("refuses a checkout that names a different user than the subscription is bound to", async () => {
    await deliver(subscription("created"));
    assert.equal(await deliver(subscriptionCheckout({ client_reference_id: OTHER_USER })), 500);
    assert.equal(tier(OTHER_USER), "free");
  });
});

// ─── CC-2200: the outcome does not depend on delivery order ─────────────────
describe("CC-2200 delivery order", () => {
  const OTHER_PRICE = { items: { data: [{ price: { id: "price_other" } }] } };
  type Step = Parameters<typeof subscription>;
  const permutations = <T>(list: T[]): T[][] =>
    list.length < 2 ? [list] : list.flatMap((item, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [item, ...rest]));

  const cases: Array<{ name: string; steps: Step[]; from?: string; expected: string }> = [
    { name: "ended at an unknown price", steps: [["created"], ["deleted", OTHER_PRICE, T0 + 60]], expected: "free" },
    { name: "moved to an unknown price", steps: [["created"], ["updated", OTHER_PRICE, T0 + 60]], expected: "pro" },
    { name: "unpaid, then paid again at an unknown price",
      steps: [["created"], ["updated", { status: "unpaid", ...OTHER_PRICE }, T0 + 30], ["updated", OTHER_PRICE, T0 + 60]], expected: "pro" },
    { name: "moved to an unknown price, then unpaid",
      steps: [["created"], ["updated", OTHER_PRICE, T0 + 30], ["updated", { status: "unpaid", ...OTHER_PRICE }, T0 + 60]], expected: "free" },
    { name: "never active at a Pro price", steps: [["created", { status: "incomplete" }], ["updated", OTHER_PRICE, T0 + 60]], expected: "free" },
    { name: "active, then cancelled, over a manual pro", from: "pro", steps: [["created"], ["deleted", {}, T0 + 60]], expected: "free" },
    { name: "never active, then cancelled, over a manual pro", from: "pro",
      steps: [["created", { status: "incomplete" }], ["deleted", {}, T0 + 60]], expected: "pro" },
    { name: "founders", from: "founders", steps: [["created"], ["updated", OTHER_PRICE, T0 + 30], ["deleted", {}, T0 + 60]], expected: "founders" },
  ];
  for (const { name, steps, from = "free", expected } of cases) {
    it(`${name}: ${expected} in every order, also when each event is repeated`, async () => {
      for (const order of permutations(steps)) {
        useDb([{ user_id: USER, tier: from }]);
        for (const pass of ["first delivery", "repeat"]) {
          for (const step of order) assert.equal(await deliver(subscription(...step)), 200);
          assert.equal(tier(), expected, `${pass}: ${JSON.stringify(order)}`);
        }
      }
    });
  }

  it("a concurrent delivery that records the activation is not overwritten", async () => {
    await deliver(subscription("updated", OTHER_PRICE, T0 + 30));
    let raced = false;
    fake.intercept = ({ table, op }) => {
      if (raced || table !== "stripe_subscriptions" || op !== "update") return;
      raced = true;
      fake.tables.stripe_subscriptions!.rows[0]!.ever_active = true;
    };
    assert.equal(await deliver(subscription("updated", OTHER_PRICE, T0 + 60)), 200);
    assert.ok(raced);
    assert.equal(tier(), "pro");
  });
});

// ─── CC-2200: retired Pro prices ────────────────────────────────────────────
describe("CC-2200 CCC_STRIPE_PRICE_PRO_RETIRED", () => {
  const at = (id: string) => ({ items: { data: [{ price: { id } }] } });

  it("a retired price still grants pro, and paying again after unpaid restores it", async () => {
    process.env.CCC_STRIPE_PRICE_PRO_RETIRED = "price_old1, price_old2";
    assert.equal(await deliver(subscription("created", at("price_old2"))), 200);
    assert.equal(tier(), "pro");
    await deliver(subscription("updated", { status: "unpaid", ...at("price_old2") }, T0 + 30));
    assert.equal(tier(), "free");
    await deliver(subscription("updated", at("price_old2"), T0 + 60));
    assert.equal(tier(), "pro");
  });

  it("is empty by default", async () => {
    for (const value of [undefined, "", "  "]) {
      if (value === undefined) delete process.env.CCC_STRIPE_PRICE_PRO_RETIRED;
      else process.env.CCC_STRIPE_PRICE_PRO_RETIRED = value;
      assert.equal(await deliver(subscription("created", at("price_old1"))), 200);
      assert.equal(tier(), "free");
    }
  });

  it("an invalid list refuses subscription events, writes nothing and does not affect Founders", async () => {
    for (const value of ["price_old1,", "price_old1 price_old2", "prod_123", "price_", "*", '["price_old1"]']) {
      process.env.CCC_STRIPE_PRICE_PRO_RETIRED = value;
      assert.equal(await deliver(subscription("created")), 500, value);
      assert.equal(await deliver(subscription("created", at("price_old1"))), 500, value);
    }
    assert.equal(fake.writes.length, 0);
    assert.equal(await deliver(foundersCheckout()), 200);
    assert.equal(tier(), "founders");
  });
});

// ─── CC-2201: Founders ──────────────────────────────────────────────────────
describe("CC-2201 Founders", () => {
  it("a paid checkout grants founders and links the customer, also without migration 003", async () => {
    useDb([{ user_id: USER }], { migrated: false });
    assert.equal(await deliver(foundersCheckout()), 200);
    assert.equal(tier(), "founders");
    assert.equal(user().stripe_customer_id, "cus_1");
    assert.equal(await deliver(foundersCheckout()), 200);
    assert.equal(tier(), "founders");
  });

  for (const status of ["unpaid", "no_payment_required", undefined]) {
    it(`payment_status ${status} does not grant founders`, async () => {
      assert.equal(await deliver(foundersCheckout({ payment_status: status })), 200);
      assert.equal(tier(), "free");
    });
  }

  it("a delayed payment grants founders when it settles", async () => {
    await deliver(foundersCheckout({ payment_status: "unpaid" }));
    assert.equal(await deliver(foundersCheckout({}, "checkout.session.async_payment_succeeded")), 200);
    assert.equal(tier(), "founders");
  });

  it("founders survives a subscription starting and being cancelled", async () => {
    user().tier = "founders";
    for (const payload of [
      subscription("created"),
      subscription("updated", { status: "unpaid" }, T0 + 30),
      subscription("deleted", {}, T0 + 60),
    ]) {
      assert.equal(await deliver(payload), 200);
      assert.equal(tier(), "founders");
    }
  });

  it("founders granted while a subscription event is in flight is kept", async () => {
    let raced = false;
    fake.intercept = ({ table, op }) => {
      if (raced || table !== "users" || op !== "update") return;
      raced = true;
      user().tier = "founders";
    };
    assert.equal(await deliver(subscription("created")), 200);
    assert.ok(raced);
    assert.equal(tier(), "founders");
  });

  it("a failed grant is not acknowledged", async () => {
    fake.intercept = ({ op }) => (op === "update" ? { code: "23514", message: "users_tier_check" } : undefined);
    assert.equal(await deliver(foundersCheckout()), 500);
  });

  it("a founders-marked paid checkout is not acknowledged while the founders price is unconfigured", async () => {
    delete process.env.CCC_STRIPE_PRICE_FOUNDERS;
    assert.equal(await deliver(foundersCheckout({ metadata: { ccc_tier: "founders" } })), 500);
    assert.equal(tier(), "free");
  });

  for (const configured of [true, false]) {
    it(`a paid checkout with an unrecognised ccc_price_id is refused and logged (founders price ${configured ? "set" : "unset"})`, async (t) => {
      if (!configured) delete process.env.CCC_STRIPE_PRICE_FOUNDERS;
      const warn = t.mock.method(logger, "warn", () => undefined);
      const customer_details = { email: "buyer@example.com" };
      for (const metadata of [{ ccc_price_id: "price_unknown" }, { ccc_price_id: "price_unknown", ccc_tier: "founders" }]) {
        assert.equal(await deliver(foundersCheckout({ metadata, customer_details })), 500);
      }
      assert.equal(fake.writes.length, 0);
      assert.equal(warn.mock.callCount(), 2);
      assert.doesNotMatch(JSON.stringify(warn.mock.calls.map((call) => call.arguments)), /buyer@example|cus_1|8a68e2f2/);
    });
  }

  it("an unrelated one-time payment is acknowledged and changes nothing", async () => {
    assert.equal(await deliver(foundersCheckout({ metadata: {} })), 200);
    assert.equal(fake.writes.length, 0);
  });
});
