import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { sessionDiagnose } from "../src/tools/session-diagnose.js";
import { getRepoRoot } from "../src/tools/skill-source.js";

// Count the categories the real /ccc-doctor module reports, so this test does
// not drift each time the doctor gains a check (it was pinned at 14 and broke at 16).
function doctorCategories(): string[] {
  const require = createRequire(import.meta.url);
  const diagnostics = require(
    path.join(getRepoRoot(), "commander/cowork-plugin/skills/ccc-doctor/lib/diagnostics.js")
  ) as { runDiagnostics: (root?: string) => unknown[] };
  return diagnostics
    .runDiagnostics(getRepoRoot())
    .map((row) => (row as { category?: unknown }).category)
    .filter((category): category is string => typeof category === "string");
}

describe("commander_session_diagnose", () => {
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
