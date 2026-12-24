import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { billingUserIdFromSession } from "@/lib/billing-user";
import { getStripe, PRICE_IDS } from "@/lib/stripe";

// Force dynamic so this route is never prerendered at build time.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The only plans on sale. Team is absent because the hosted webhook cannot grant it.
const PLAN_PRICES = new Map<unknown, string>([
  ["pro-monthly", PRICE_IDS.proMonthly],
  ["pro-yearly", PRICE_IDS.proYearly],
]);

const unavailable = () => NextResponse.json({ error: "Checkout is not available" }, { status: 503 });

/**
 * POST { plan }. Off unless CCC_CHECKOUT_ENABLED is exactly "1". The price comes from the server's list, and the
 * purchase is bound to the signed-in user's CC Commander account; without one, checkout is refused.
 */
export async function POST(req: NextRequest) {
  if (process.env.CCC_CHECKOUT_ENABLED !== "1") return unavailable();

  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { plan?: unknown } | null;
  const price = PLAN_PRICES.get(body?.plan);
  if (price === undefined) {
    return NextResponse.json({ error: "Unknown plan" }, { status: 400 });
  }

  const userId = await billingUserIdFromSession(session);
  if (!price || !userId) return unavailable();

  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL ?? "https://commanderplugin.com";

  try {
    const checkout = await getStripe().checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price, quantity: 1 }],
      // Both carry the user: the webhook reads the first on the checkout and the second on the subscription.
      client_reference_id: userId,
      subscription_data: { metadata: { ccc_user_id: userId } },
      success_url: `${siteUrl}/thank-you`,
      cancel_url: `${siteUrl}/pricing?canceled=1`,
      allow_promotion_codes: true,
    });
    return NextResponse.json({ url: checkout.url });
  } catch (error) {
    // Stripe error text can include account details, so only its type is logged.
    console.error("Stripe checkout failed:", error instanceof Error ? error.name : "unknown");
    return NextResponse.json({ error: "Checkout failed" }, { status: 502 });
  }
}
