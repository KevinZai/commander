// Stripe webhook — dark paywall plumbing (revenue-opp-2026-07-10 §3+§6).
//
// POST /webhooks/stripe. Signature-verified via the official `stripe` package (constructEvent).
//
//   checkout.session.completed / async_payment_succeeded
//     payment mode, founders marker, payment_status "paid" → tier 'founders' (lifetime)
//     subscription mode → binds the subscription and the customer to the user; grants nothing
//   customer.subscription.created / updated / deleted
//     → stores the subscription's state, then derives 'pro' or 'free' from all of the user's subscriptions
//
// Rules:
//   - A 2xx means the event is fully applied or needs nothing. A backend error, or a purchase that matches no
//     user, answers 500 so that Stripe redelivers it.
//   - A purchase goes to the user_id it names (client_reference_id or metadata.ccc_user_id). A checkout that names
//     nobody goes to the user linked to its Stripe customer. Email is never used.
//   - A subscription event needs metadata.ccc_user_id or an earlier checkout. The customer alone does not count,
//     because two users can share one.
//   - Replays and reordering converge once a subscription's user is known: public.stripe_subscriptions keeps its
//     newest state and whether it was ever active at a Pro price, and Pro needs both. A cancelled one is final.
//   - tier 'founders' is the lifetime record. No subscription event overwrites it.
//
// public.stripe_subscriptions comes from migration 003. Without it, subscription purchases and changes answer 500
// and write nothing; Founders needs only the users table.
//
// INERT until CCC_STRIPE_WEBHOOK_SECRET is set (returns 503). Price IDs come from env; this code creates no Stripe
// objects. Config is read from process.env at request time. Setup steps: PAYWALL.md.

import { Hono } from "hono";
import Stripe from "stripe";
import { db } from "../db/client.js";
import { logger } from "../lib/logger.js";
import { DEFAULT_BODY_LIMIT_BYTES, jsonBodyLimit } from "../middleware/body-limit.js";

// ─── Env (read at call time — see PAYWALL.md) ──────────────────────────────
function webhookSecret(): string {
  return process.env.CCC_STRIPE_WEBHOOK_SECRET ?? "";
}
/** Current and retired Pro prices. Throws when the retired list is malformed, so that no event is judged by half a list. */
function proPriceIds(): string[] {
  const retired = process.env.CCC_STRIPE_PRICE_PRO_RETIRED?.trim();
  const retiredIds = retired ? retired.split(",").map((id) => id.trim()) : [];
  if (!retiredIds.every((id) => /^price_\w+$/.test(id))) {
    throw new Error("CCC_STRIPE_PRICE_PRO_RETIRED is not a comma-separated list of price ids");
  }
  return [
    process.env.CCC_STRIPE_PRICE_PRO_MONTHLY ?? "",
    process.env.CCC_STRIPE_PRICE_PRO_YEARLY ?? "",
    ...retiredIds,
  ].filter(Boolean);
}
function foundersPriceId(): string {
  return process.env.CCC_STRIPE_PRICE_FOUNDERS ?? "";
}

export type StripeWebhookDeps = {
  /** Verify signature + parse. MUST throw on an invalid signature. */
  constructEvent: (payload: string, signature: string, secret: string) => Stripe.Event;
};

// API key is NOT required for webhook signature verification; the placeholder
// satisfies the SDK constructor. Set CCC_STRIPE_API_KEY only if a future
// change needs real Stripe API calls (e.g. expanding line items).
function stripeClient(): Stripe {
  return new Stripe(process.env.CCC_STRIPE_API_KEY || "sk_test_placeholder_webhook_verify_only");
}

function defaultDeps(): StripeWebhookDeps {
  return {
    constructEvent: (payload, signature, secret) =>
      stripeClient().webhooks.constructEvent(payload, signature, secret),
  };
}

// ─── Database (every function throws on a backend error) ────────────────────
type BillingUser = { user_id: string; tier: string; stripe_customer_id: string | null };

/** `ended` is final. `ever_active`: some event, in any order, showed the subscription active at a Pro price. */
type SubscriptionRow = {
  subscription_id: string;
  user_id: string;
  state: "inactive" | "active" | "ended";
  ever_active: boolean;
  /** Stripe's event.created (seconds) of the event behind `state`; 0 when only a checkout has bound the row. */
  event_created: number;
};

/** Another delivery changed the row after it was read. The event is processed again from the start. */
class ConcurrentChange extends Error {}

const UNIQUE_VIOLATION = "23505";
const INVALID_UUID = "22P02";

function dbFailure(what: string, error: { code?: string }): Error {
  return new Error(`${what} failed (${error.code || "unknown"})`);
}

async function findUserBy(column: "user_id" | "stripe_customer_id", value: string): Promise<BillingUser | null> {
  const { data, error } = await db
    .from("users")
    .select("user_id, tier, stripe_customer_id")
    .eq(column, value)
    .maybeSingle();
  // A reference that is not a uuid matches nobody; it is not a backend failure.
  if (error && column === "user_id" && error.code === INVALID_UUID) return null;
  if (error) throw dbFailure(`users lookup by ${column}`, error);
  return data;
}

/** The user a checkout belongs to. A reference that names nobody does not fall back to the customer. */
async function findBuyer(userRef: string | undefined, customerId: string | null): Promise<BillingUser | null> {
  if (userRef) return findUserBy("user_id", userRef);
  return customerId ? findUserBy("stripe_customer_id", customerId) : null;
}

/** Record the user's first Stripe customer id. A user who already has one keeps it. */
async function linkCustomer(user: BillingUser, customerId: string | null): Promise<void> {
  if (!customerId || user.stripe_customer_id) return;
  const { error } = await db
    .from("users")
    .update({ stripe_customer_id: customerId })
    .eq("user_id", user.user_id)
    .is("stripe_customer_id", null);
  if (error?.code === UNIQUE_VIOLATION) {
    logger.warn({ customerId }, "Stripe customer is already linked to another user; link kept");
  } else if (error) {
    throw dbFailure("customer link", error);
  }
}

async function findSubscription(subscriptionId: string): Promise<SubscriptionRow | null> {
  const { data, error } = await db
    .from("stripe_subscriptions")
    .select("subscription_id, user_id, state, ever_active, event_created")
    .eq("subscription_id", subscriptionId)
    .maybeSingle();
  if (error) throw dbFailure("subscription lookup", error);
  return data;
}

/** Insert the row, or replace `previous` only if it is still what the database holds. */
async function saveSubscription(row: SubscriptionRow, previous: SubscriptionRow | null): Promise<void> {
  if (!previous) {
    const { error } = await db.from("stripe_subscriptions").insert(row);
    if (error?.code === UNIQUE_VIOLATION) throw new ConcurrentChange("subscription inserted concurrently");
    if (error) throw dbFailure("subscription insert", error);
    return;
  }
  const { data, error } = await db
    .from("stripe_subscriptions")
    .update({
      state: row.state,
      ever_active: row.ever_active,
      event_created: row.event_created,
      updated_at: new Date().toISOString(),
    })
    .eq("subscription_id", row.subscription_id)
    .eq("state", previous.state)
    .eq("event_created", previous.event_created)
    .eq("ever_active", previous.ever_active)
    .select("subscription_id");
  if (error) throw dbFailure("subscription update", error);
  if (!data?.length) throw new ConcurrentChange("subscription changed concurrently");
}

/** The tier the user's subscriptions call for, or null when none of them was ever active at a Pro price. */
async function subscriptionTier(userId: string): Promise<"pro" | "free" | null> {
  const { data, error } = await db.from("stripe_subscriptions").select("state, ever_active").eq("user_id", userId);
  if (error) throw dbFailure("subscriptions lookup", error);
  const pro = data.filter((row) => row.ever_active);
  if (!pro.length) return null;
  return pro.some((row) => row.state === "active") ? "pro" : "free";
}

/**
 * Bring users.tier in line with the user's subscriptions. It returns only after a read that finds them in line, so
 * when deliveries overlap, the one that writes last also checks last.
 */
async function syncTier(userId: string): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const user = await findUserBy("user_id", userId);
    if (!user) throw new Error("subscription belongs to a user that no longer exists");
    if (user.tier === "founders") return;
    const tier = await subscriptionTier(userId);
    if (tier === null || user.tier === tier) return;
    const { error } = await db.from("users").update({ tier }).eq("user_id", userId).neq("tier", "founders");
    if (error) throw dbFailure("tier update", error);
    logger.info({ userId, tier }, "Tier set from Stripe subscriptions");
  }
  throw new Error("tier did not settle");
}

// ─── Event handling ─────────────────────────────────────────────────────────
const RANK = { inactive: 0, active: 1, ended: 2 } as const;

function supersedes(next: SubscriptionRow, previous: SubscriptionRow): boolean {
  if (previous.state === "ended") return false;
  if (next.state === "ended") return true;
  // event.created has one-second resolution. On a tie the stronger state wins.
  if (next.event_created === previous.event_created) return RANK[next.state] > RANK[previous.state];
  return next.event_created > previous.event_created;
}

function stateOf(status: Stripe.Subscription.Status): SubscriptionRow["state"] {
  if (status === "canceled" || status === "incomplete_expired") return "ended";
  // past_due keeps access while Stripe retries the payment.
  return status === "active" || status === "trialing" || status === "past_due" ? "active" : "inactive";
}

function subscriptionPriceIds(sub: Stripe.Subscription): string[] {
  return (sub.items?.data ?? [])
    .map((item) => item.price?.id)
    .filter((id): id is string => Boolean(id));
}

function customerIdOf(obj: { customer?: string | { id: string } | null }): string | null {
  if (!obj.customer) return null;
  return typeof obj.customer === "string" ? obj.customer : obj.customer.id;
}

async function handleCheckout(session: Stripe.Checkout.Session): Promise<void> {
  const customerId = customerIdOf(session);
  const userRef = session.client_reference_id || session.metadata?.ccc_user_id || undefined;

  if (session.mode === "subscription") {
    const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
    if (!subscriptionId) return;
    const bound = await findSubscription(subscriptionId);
    const user = await findBuyer(userRef, customerId);
    if (!user) {
      if (userRef) throw new Error("checkout reference matches no user");
      // Nothing here says whose it is, or that it is ours. A Pro subscription is still refused by its own events.
      logger.warn({ sessionId: session.id }, "Subscription checkout carries no user reference");
      return;
    }
    if (bound && bound.user_id !== user.user_id) throw new Error("subscription is bound to a different user");
    if (!bound) {
      const row = { subscription_id: subscriptionId, user_id: user.user_id, state: "inactive", ever_active: false, event_created: 0 } as const;
      await saveSubscription(row, null);
    }
    await linkCustomer(user, customerId);
    return;
  }

  // Founders is a one-time (payment-mode) purchase. The Checkout Session or Payment Link MUST set metadata (see
  // PAYWALL.md), because the webhook payload does not include line items.
  const priceId = session.metadata?.ccc_price_id;
  const marked = Boolean(priceId) || session.metadata?.ccc_tier === "founders";
  if (session.mode !== "payment" || !marked) return;
  if (session.payment_status !== "paid") {
    // A delayed payment arrives later as async_payment_succeeded.
    logger.warn({ sessionId: session.id, status: session.payment_status }, "One-time checkout is not paid; nothing granted");
    return;
  }
  const founders = foundersPriceId();
  if (!founders || (priceId && priceId !== founders)) {
    logger.warn({ sessionId: session.id, priceId, foundersConfigured: Boolean(founders) }, "Paid checkout for an unrecognised price; nothing granted");
    throw new Error("paid checkout does not match CCC_STRIPE_PRICE_FOUNDERS");
  }
  const user = await findBuyer(userRef, customerId);
  if (!user) throw new Error("paid Founders checkout matches no user");
  if (user.tier !== "founders") {
    const { data, error } = await db
      .from("users")
      .update({ tier: "founders" })
      .eq("user_id", user.user_id)
      .select("user_id");
    if (error) throw dbFailure("founders grant", error);
    if (!data?.length) throw new Error("founders grant matched no user");
    logger.info({ userId: user.user_id }, "Founders tier granted");
  }
  await linkCustomer(user, customerId);
}

async function handleSubscription(event: Stripe.Event, sub: Stripe.Subscription): Promise<void> {
  const proPrices = proPriceIds();
  if (!proPrices.length) throw new Error("no CCC_STRIPE_PRICE_PRO_* is set");
  const isPro = subscriptionPriceIds(sub).some((id) => proPrices.includes(id));

  const previous = await findSubscription(sub.id);
  const userRef = sub.metadata?.ccc_user_id;
  const userId = previous?.user_id ?? (userRef ? await findUserBy("user_id", userRef) : null)?.user_id;
  if (!userId) {
    if (isPro) throw new Error("Pro subscription names no known user, and no checkout has bound it yet");
    logger.info({ subscriptionId: sub.id }, "Subscription ignored (no Pro price and no known user)");
    return;
  }
  if (!isPro) logger.warn({ subscriptionId: sub.id }, "Subscription has an unrecognised price; it cannot start Pro");

  // Two facts are kept apart so that delivery order does not matter: the newest state, whatever the price, and
  // whether any event, however late, showed the subscription active at a Pro price. Pro needs both.
  const state = event.type === "customer.subscription.deleted" ? "ended" : stateOf(sub.status);
  const everActive = (previous?.ever_active ?? false) || (state === "active" && isPro);
  const reported: SubscriptionRow = {
    subscription_id: sub.id,
    user_id: userId,
    state,
    ever_active: everActive,
    event_created: event.created,
  };
  const next = !previous || supersedes(reported, previous) ? reported : { ...previous, ever_active: everActive };
  if (next === reported || everActive !== previous?.ever_active) await saveSubscription(next, previous);
  // Also after a replay or a stale event, in case an earlier delivery stopped between the two writes.
  await syncTier(userId);
}

async function processEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return handleCheckout(event.data.object);
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return handleSubscription(event, event.data.object);
    default:
      logger.info({ type: event.type }, "Unhandled Stripe event type");
  }
}

export function createStripeWebhookApp(overrides?: Partial<StripeWebhookDeps>): Hono {
  const deps: StripeWebhookDeps = { ...defaultDeps(), ...overrides };
  const app = new Hono();

  app.post("/", jsonBodyLimit(DEFAULT_BODY_LIMIT_BYTES), async (c) => {
    const secret = webhookSecret();
    if (!secret) {
      // Dark: plumbing exists but is unconfigured — refuse loudly, never 200.
      return c.json({ error: "Stripe webhook not configured" }, 503);
    }

    const signature = c.req.header("stripe-signature");
    if (!signature) {
      return c.json({ error: "Missing stripe-signature header" }, 400);
    }

    const payload = await c.req.text();

    let event: Stripe.Event;
    try {
      event = deps.constructEvent(payload, signature, secret);
    } catch (err) {
      logger.warn({ err: (err as Error).message }, "Stripe webhook signature verification failed");
      return c.json({ error: "Invalid signature" }, 400);
    }

    for (let attempt = 1; ; attempt++) {
      try {
        await processEvent(event);
        break;
      } catch (err) {
        if (err instanceof ConcurrentChange && attempt < 3) continue;
        // Never leak internals; Stripe retries on non-2xx.
        logger.error(
          { err: (err as Error).message, eventId: event.id, type: event.type },
          "Stripe event not applied; Stripe will redeliver it"
        );
        return c.json({ error: "Webhook handler error" }, 500);
      }
    }

    return c.json({ received: true });
  });

  return app;
}
