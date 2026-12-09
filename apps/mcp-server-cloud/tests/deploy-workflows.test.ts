/**
 * AC-6: deploy workflows pin every action by commit SHA, and the MCP deploy
 * job runs in the `production` environment (CC-2256).
 *
 * Run:  node --import tsx --test tests/deploy-workflows.test.ts
 *
 * A tag or branch ref (`@v4`, `@master`) can be moved to different code after
 * review; a full commit SHA cannot. This reads the workflow files as text, so
 * it also catches a new step added with an unpinned action.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WORKFLOWS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.github/workflows");
const DEPLOY_WORKFLOWS = ["deploy-mcp.yml", "deploy.yml"];
const read = (name: string) => readFileSync(path.join(WORKFLOWS, name), "utf8");

// owner/repo[/path]@<40 hex>  # <version>
const PINNED = /^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}\s+#\s*v?\d[\w.-]*$/;

describe("AC-6 deploy workflows", () => {
  for (const name of DEPLOY_WORKFLOWS) {
    it(`${name}: every \`uses:\` is a full commit SHA with a version comment`, () => {
      const uses = read(name)
        .split("\n")
        .map((line) => line.match(/^\s*(?:-\s+)?uses:\s*(.+?)\s*$/)?.[1])
        .filter((ref): ref is string => ref !== undefined);
      assert.ok(uses.length > 0, `${name} has no uses: lines`);
      // Local actions (./path) and docker:// refs are not third-party repos at a ref.
      const unpinned = uses.filter((ref) => !ref.startsWith("./") && !PINNED.test(ref));
      assert.deepEqual(unpinned, []);
    });
  }

  it("deploy-mcp.yml: the deploy job declares `environment: production`", () => {
    const text = read("deploy-mcp.yml");
    const start = text.indexOf("\n  deploy:\n");
    assert.notEqual(start, -1, "deploy-mcp.yml has no `deploy` job");
    const rest = text.slice(start + 1);
    const nextJob = rest.slice(1).search(/\n  [\w-]+:\n/);
    const job = nextJob === -1 ? rest : rest.slice(0, nextJob + 1);
    assert.match(job, /^    environment: production$/m);
    assert.match(job, /flyctl deploy/, "the job with the environment must be the one that deploys");
  });
});
