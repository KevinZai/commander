/** License key checks: signature algorithm and revocation by users.key_version (CC-2199). */
import { beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
process.env.UPSTASH_REDIS_REST_URL = "https://test.upstash.io";
process.env.UPSTASH_REDIS_REST_TOKEN = "test-redis-token"; // cp-secret-ok: test-only fixture
process.env.JWT_SECRET = "test-jwt-secret-min-32-characters-long"; // cp-secret-ok: test-only fixture
process.env.NODE_ENV = "test";

const { db } = await import("../src/db/client.js");
const { resolveLicenseToken } = await import("../src/middleware/auth.js");
const { fakeDb, usersTable } = await import("./helpers/fake-db.js");

const USER = "00000000-0000-0000-0000-000000000001";
const key = (claims: object = {}, options: jwt.SignOptions = {}) =>
  jwt.sign({ sub: USER, ...claims }, process.env.JWT_SECRET!, options);

/** The users table with one row; `version` undefined means a database without migration 005. */
function database(version?: number): void {
  const users = usersTable([{ user_id: USER, tier: "pro" }]);
  if (version !== undefined) {
    users.columns.push("key_version");
    users.rows[0].key_version = version;
  }
  mock.method(db, "from", fakeDb({ users }).from as typeof db.from);
}

beforeEach(() => mock.restoreAll());

describe("license key revocation", () => {
  const cases: Array<[string, number | undefined, object, boolean]> = [
    ["a key without a version works while the row is at 1", 1, {}, true],
    ["raising the row to 2 refuses it", 2, {}, false],
    ["a new key with the new version works", 2, { kv: 2 }, true],
    ["a key older than the row is refused", 3, { kv: 2 }, false],
    ["a key ahead of the row is refused", 1, { kv: 2 }, false],
    ["a version of another type is refused", 1, { kv: "1" }, false],
    ["a null version is refused", 1, { kv: null }, false],
    ["a database without the column still signs people in", undefined, {}, true],
  ];
  for (const [name, version, claims, ok] of cases) {
    it(name, async () => {
      database(version);
      const result = await resolveLicenseToken(key(claims));
      if (ok) {
        assert.ok(result.ok);
        assert.equal(result.auth.userId, USER);
        assert.equal(result.auth.tier, "pro");
      } else {
        assert.deepEqual(result, { ok: false, status: 401, error: "This license key was revoked" });
      }
    });
  }
});

describe("license key signature", () => {
  it("accepts HS256 only", async () => {
    database(1);
    assert.equal((await resolveLicenseToken(key({}, { algorithm: "HS256" }))).ok, true);
    for (const algorithm of ["HS384", "HS512"] as const) {
      const result = await resolveLicenseToken(key({}, { algorithm }));
      assert.deepEqual(result, { ok: false, status: 401, error: "Invalid or expired token" }, algorithm);
    }
  });
});
