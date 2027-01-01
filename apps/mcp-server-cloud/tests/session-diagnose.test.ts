import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { getRepoRoot } from "../src/tools/skill-source.js";

// Fake env before the import: the tool logs, and the logger's env module refuses to load without these.
for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "JWT_SECRET"]) {
  process.env[name] ??= "unused-by-this-test";
}
const { sessionDiagnose } = await import("../src/tools/session-diagnose.js");
const { logger } = await import("../src/lib/logger.js");

function loadDoctor() {
  const require = createRequire(import.meta.url);
  return require(
    path.join(getRepoRoot(), "commander/cowork-plugin/skills/ccc-doctor/lib/diagnostics.js")
  ) as { runDiagnostics: (root?: string) => unknown[] };
}

// Count the categories the real /ccc-doctor module reports, so this test does
// not drift each time the doctor gains a check (it was pinned at 14 and broke at 16).
function doctorCategories(): string[] {
  return loadDoctor()
    .runDiagnostics(getRepoRoot())
    .map((row) => (row as { category?: unknown }).category)
    .filter((category): category is string => typeof category === "string");
}

describe("commander_session_diagnose", () => {
  it("keeps exception details out of the diagnostic response", (t) => {
    t.mock.method(loadDoctor(), "runDiagnostics", () => {
      throw new Error("Cannot find module /private/example/diagnostics.js");
    });

    const logged = t.mock.method(logger, "error", () => {});
    const result = sessionDiagnose({ categories: ["caller-supplied"] });
    assert.equal(result.summary.fail, 1);
    assert.doesNotMatch(JSON.stringify(result), /private\/example/);
    assert.match(result.findings[0]?.remediation ?? "", /\/ccc-doctor in Claude Code/);
    // The server log keeps the cause, and nothing the caller sent.
    assert.deepEqual(logged.mock.calls.map((call) => call.arguments), [
      [{ err: "Cannot find module /private/example/diagnostics.js" }, "Session diagnostics failed"],
    ]);
  });

  it("reports a failed run even when a category was requested", (t) => {
    t.mock.method(loadDoctor(), "runDiagnostics", () => null);

    const result = sessionDiagnose({ categories: ["critical-files"] });
    assert.deepEqual(result.summary, { total: 1, ok: 0, warn: 0, fail: 1 });
    assert.equal(result.findings[0]?.category, "diagnostics");
  });

  it("runs every /ccc-doctor diagnostic category by default", () => {
    const result = sessionDiagnose({});
    const categories = doctorCategories();
    const expected = categories.length;
    assert.equal(new Set(categories).size, expected, "doctor categories are unique");
    assert.ok(expected >= 14, `doctor reports ${expected} categories; expected at least 14`);

    assert.ok(Array.isArray(result.findings));
    assert.equal(result.findings.length, expected);
    assert.equal(result.summary.total, expected);
    assert.equal(result.summary.ok + result.summary.warn + result.summary.fail, expected);
    assert.ok(result.findings.every((finding) => ["ok", "warn", "fail"].includes(finding.status)));
    assert.deepEqual(
      result.findings.map((finding) => finding.category).sort(),
      [...categories].sort(),
      "every doctor category comes through, none duplicated or replaced"
    );
  });

  it("filters categories and reports unknown categories as warnings", () => {
    const result = sessionDiagnose({ categories: ["critical-files", "not-real"] });

    assert.equal(result.summary.total, 2);
    assert.ok(result.findings.some((finding) => finding.category === "critical-files"));
    const unknown = result.findings.find((finding) => finding.category === "not-real");
    assert.equal(unknown?.status, "warn");
    assert.match(unknown?.message ?? "", /Unknown diagnostic category/);
  });
});
