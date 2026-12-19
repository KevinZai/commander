import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { globSync } from "node:fs";
import { relative } from "node:path";
import test from "node:test";

function lint(filename, input) {
  const args = ["--silent", "run", "lint", "--format", "json"];
  if (filename) args.push("--stdin", "--stdin-filename", filename);
  const result = spawnSync("pnpm", args, { cwd: import.meta.dirname, encoding: "utf8", input });
  if (result.error) throw result.error;
  assert.equal(result.status, filename ? 1 : 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

test("AC-1: site lint covers TypeScript and TSX application sources", () => {
  const files = lint().map(({ filePath }) => relative(import.meta.dirname, filePath));
  const sources = globSync("**/*.{ts,tsx}", {
    cwd: import.meta.dirname,
    exclude: ["**/node_modules/**", ".next/**", "out/**", "next-env.d.ts"],
  });
  assert.ok(files.some((file) => file.endsWith(".ts")));
  assert.ok(files.some((file) => file.endsWith(".tsx")));
  assert.deepEqual(files.sort(), sources.sort());
});

test("AC-2: site lint rejects malformed TypeScript", () => {
  const [result] = lint("app/invalid.ts", "export const value: = 1;");
  assert.equal(result.fatalErrorCount, 1);
});

test("AC-2: site lint enforces TypeScript rules in TSX", () => {
  const [result] = lint("app/invalid.tsx", "export const label: any = <span />;");
  assert.ok(result.messages.some(({ ruleId }) => ruleId === "@typescript-eslint/no-explicit-any"));
});
