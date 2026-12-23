import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { installSkill } from "../src/tools/install-skill.js";

describe("commander_install_skill", () => {
  it("returns an idempotent install command for a known skill", () => {
    const result = installSkill({
      skill_name: "build",
      target_env: "codex-cli",
      dry_run: true,
    });

    assert.equal(result.status, "would-install");
    assert.equal(typeof result.install_path, "string");
    assert.match(result.install_path, /\.codex\/skills\/build$/);
    assert.equal(typeof result.message, "string");
    assert.equal(typeof result.command, "string");
    assert.match(result.command!, /git clone/);
    assert.match(result.command!, /commander\/cowork-plugin\/skills\/build|skills\/build/);
  });

  it("gives no command for a catalog entry that is not a skill folder", () => {
    // An agent file and a vendor package.
    for (const skill_name of ["architect", "gstack"]) {
      const result = installSkill({ skill_name, target_env: "claude-cli" });
      assert.equal(result.status, "error", skill_name);
      assert.equal(result.command, undefined, skill_name);
      assert.match(result.message, /not an installable skill folder/, skill_name);
    }
  });

  it("returns an error for an unknown skill", () => {
    const result = installSkill({
      skill_name: "not-a-real-skill",
      target_env: "claude-cli",
    });

    assert.equal(result.status, "error");
    assert.equal(result.install_path, "");
    assert.match(result.message, /not found/i);
  });
});
