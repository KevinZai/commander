/**
 * CC-2205: an OAuth token reaches an account only through a stored (issuer, subject) link.
 *
 * Run:  node --import tsx --test tests/oauth-subject.test.ts
 */

import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
process.env.UPSTASH_REDIS_REST_URL = "https://test.upstash.io";
process.env.UPSTASH_REDIS_REST_TOKEN = "test-redis-token";
process.env.JWT_SECRET = "test-jwt-secret-min-32-characters-long";
process.env.NODE_ENV = "test";

const { resolveOAuthSubject } = await import("../src/mcp/oauth.js");
const { db } = await import("../src/db/client.js");
const { fakeDb, identitiesTable, usersTable } = await import("./helpers/fake-db.js");
import type { FakeDb } from "./helpers/fake-db.js";

const ISS = "https://issuer.example.com";
const USER = "8a68e2f2-0000-4000-8000-000000000001";
const EMAIL = "owner@example.com";

let fake: FakeDb;
function useDb({ migrated = true } = {}) {
  fake = fakeDb({
    users: usersTable([{ user_id: USER, email: EMAIL, tier: "pro", license_key: "lk_1" }]),
    ...(migrated ? { oauth_identities: identitiesTable([{ issuer: ISS, subject: "auth0|abc", user_id: USER }]) } : {}),
  });
  (db as unknown as { from: unknown }).from = fake.from;
}
beforeEach(() => useDb());

describe("CC-2205 OAuth subject resolution", () => {
  it("resolves a linked issuer and subject", async () => {
    assert.deepEqual(await resolveOAuthSubject({ iss: ISS, sub: "auth0|abc" }), { userId: USER, tier: "pro", licenseKey: "lk_1" });
  });

  it("does not match an account by email, whether or not the issuer verified it", async () => {
    for (const email_verified of [undefined, false, "true", true]) {
      assert.equal(await resolveOAuthSubject({ iss: ISS, sub: "attacker", email: EMAIL, email_verified }), null);
    }
    assert.equal(fake.writes.length, 0, "no link is created either");
  });

  it("does not accept a subject that merely equals a user_id", async () => {
    assert.equal(await resolveOAuthSubject({ iss: ISS, sub: USER }), null);
  });

  it("does not accept a linked subject from another issuer", async () => {
    assert.equal(await resolveOAuthSubject({ iss: "https://other.example.com", sub: "auth0|abc" }), null);
  });

  it("denies a token without an issuer or subject", async () => {
    assert.equal(await resolveOAuthSubject({ sub: "auth0|abc" }), null);
    assert.equal(await resolveOAuthSubject({ iss: ISS }), null);
  });

  it("denies on the schema without migration 004, and on a lookup error", async () => {
    useDb({ migrated: false });
    assert.equal(await resolveOAuthSubject({ iss: ISS, sub: USER, email: EMAIL, email_verified: true }), null);
    useDb();
    fake.intercept = ({ table }) => (table === "users" ? { code: "57014", message: "timeout" } : undefined);
    assert.equal(await resolveOAuthSubject({ iss: ISS, sub: "auth0|abc" }), null);
  });
});
