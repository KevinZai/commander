import type { Session } from "next-auth";

/**
 * The CC Commander user_id (hosted `users` table) that a signed-in session may buy for.
 *
 * Always null today: the site signs people in with GitHub, and nothing links a GitHub account to a hosted user yet.
 * Checkout refuses a null, so it cannot sell a plan that the webhook could not deliver. Do not match by email here.
 */
export const billingUserIdFromSession: (session: Session) => Promise<string | null> = async () => null;
