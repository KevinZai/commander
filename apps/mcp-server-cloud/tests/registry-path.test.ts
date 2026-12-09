/**
 * Path containment for registry `path:` entries (CC-2255).
 *
 * Run:  node --import tsx --test tests/registry-path.test.ts
 *
 * The registry can be fetched from GitHub main at runtime and the container's
 * repo root resolves to "/", so an entry such as `path: proc/self/environ`
 * used to be readable through commander_get_skill. These tests build a real
 * directory tree (with real symlinks) and check what can be read out of it.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

// ─── Fake env BEFORE importing app modules ─────────────────────────────────
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
process.env.UPSTASH_REDIS_REST_URL = "https://test.upstash.io";
process.env.UPSTASH_REDIS_REST_TOKEN = "test-redis-token";
process.env.JWT_SECRET = "test-jwt-secret-min-32-characters-long";
process.env.NODE_ENV = "test";

const { isSafeRegistryPath, resolveRegistryPath, readRegistryFile } = await import(
  "../src/lib/registry-path.js"
);
const { parseYamlRegistry, initRegistry, getSkills, getSkillContent } = await import(
  "../src/lib/registry.js"
);

const OUTSIDE_CONTENT = "content that lives outside the registry root";

let sandbox: string;
let root: string;
let outsideFile: string;

before(async () => {
  // realpath: macOS tmpdir is itself behind a symlink (/var → /private/var).
  sandbox = await realpath(await mkdtemp(path.join(tmpdir(), "ccc-registry-path-")));
  root = path.join(sandbox, "root");
  outsideFile = path.join(sandbox, "outside", "secret.txt");

  await mkdir(path.join(root, "skills", "ok"), { recursive: true });
  await mkdir(path.join(sandbox, "outside"), { recursive: true });
  await writeFile(path.join(root, "skills", "ok", "SKILL.md"), "# ok\n\nSafe content.\n");
  await writeFile(outsideFile, OUTSIDE_CONTENT);

  // Symlinks that leave the root: a file link and a directory link.
  await symlink(outsideFile, path.join(root, "skills", "ok", "leak.md"));
  await symlink(path.join(sandbox, "outside"), path.join(root, "skills", "escape"));
  // A symlink that stays inside the root is still fine.
  await symlink(path.join(root, "skills", "ok"), path.join(root, "skills", "alias"));
});

after(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

describe("AC-3 isSafeRegistryPath", () => {
  it("accepts relative forward-slash paths", () => {
    for (const p of ["skills/ok/SKILL.md", "commander/cowork-plugin/agents/builder.md", "a..b/SKILL.md"]) {
      assert.equal(isSafeRegistryPath(p), true, p);
    }
  });

  it("rejects traversal, absolute paths, backslashes, NUL and non-strings", () => {
    const unsafe: unknown[] = [
      "../outside/secret.txt",
      "skills/../../outside/secret.txt",
      "skills/ok/..",
      "..",
      "/etc/passwd",
      "//etc/passwd",
      "C:\\Windows\\win.ini",
      "C:/Windows/win.ini",
      "skills\\..\\..\\outside\\secret.txt",
      "skills/ok/SKILL.md\0.png",
      "",
      undefined,
      null,
      42,
    ];
    for (const p of unsafe) assert.equal(isSafeRegistryPath(p), false, JSON.stringify(p));
  });
});

describe("AC-3 resolveRegistryPath", () => {
  it("resolves a file inside the root", async () => {
    assert.equal(
      await resolveRegistryPath(root, "skills/ok/SKILL.md"),
      path.join(root, "skills", "ok", "SKILL.md")
    );
  });

  it("follows a symlink that stays inside the root", async () => {
    assert.equal(
      await resolveRegistryPath(root, "skills/alias/SKILL.md"),
      path.join(root, "skills", "ok", "SKILL.md")
    );
  });

  it("rejects `..` traversal and absolute paths, including ones that name a real file", async () => {
    for (const p of ["../outside/secret.txt", "skills/../../outside/secret.txt", outsideFile, "/etc/passwd"]) {
      assert.equal(await resolveRegistryPath(root, p), null, p);
    }
  });

  it("rejects a file symlink that points outside the root", async () => {
    assert.equal(await resolveRegistryPath(root, "skills/ok/leak.md"), null);
  });

  it("rejects a path through a directory symlink that points outside the root", async () => {
    assert.equal(await resolveRegistryPath(root, "skills/escape/secret.txt"), null);
  });

  it("refuses the filesystem root as a root, where every path would be 'inside'", async () => {
    const fsRoot = path.parse(root).root;
    const relToFsRoot = path.relative(fsRoot, outsideFile).split(path.sep).join("/");
    assert.equal(await resolveRegistryPath(fsRoot, relToFsRoot), null);
    assert.equal(await resolveRegistryPath(fsRoot, "etc/passwd"), null);
  });

  it("returns null for a missing file, a missing root, and no root", async () => {
    assert.equal(await resolveRegistryPath(root, "skills/missing/SKILL.md"), null);
    assert.equal(await resolveRegistryPath(path.join(sandbox, "no-such-root"), "skills/ok/SKILL.md"), null);
    assert.equal(await resolveRegistryPath(null, "skills/ok/SKILL.md"), null);
  });
});

describe("AC-3 readRegistryFile", () => {
  it("reads content inside the root", async () => {
    assert.match((await readRegistryFile(root, "skills/ok/SKILL.md")) ?? "", /Safe content/);
  });

  it("never returns content from outside the root", async () => {
    const fsRoot = path.parse(root).root;
    const attempts: [string, string][] = [
      [root, "../outside/secret.txt"],
      [root, "skills/../../outside/secret.txt"],
      [root, outsideFile],
      [root, "skills/ok/leak.md"],
      [root, "skills/escape/secret.txt"],
      [fsRoot, path.relative(fsRoot, outsideFile).split(path.sep).join("/")],
    ];
    for (const [base, p] of attempts) {
      assert.equal(await readRegistryFile(base, p), null, `${base} + ${p}`);
    }
  });
});

describe("AC-3 registry ingest", () => {
  it("drops entries whose path is absolute or contains `..`, and keeps the rest", () => {
    const yaml = [
      "skills:",
      "  - id: good",
      "    path: skills/good/SKILL.md",
      "  - id: traversal",
      "    path: ../../../../etc/passwd",
      "  - id: nested-traversal",
      "    path: skills/x/../../../proc/self/environ",
      "  - id: absolute",
      "    path: /proc/self/environ",
      "  - id: backslash",
      "    path: skills\\..\\..\\etc\\passwd",
      "  - id: no-path",
      "    domain: general",
    ].join("\n");
    assert.deepEqual(
      parseYamlRegistry(yaml).map((s: { id: string }) => s.id),
      ["good", "no-path"]
    );
  });

  it("still loads the real registry in full and serves real skill content", async () => {
    await initRegistry();
    const skills = getSkills() as { id: string; path: string }[];
    assert.ok(skills.length > 500, `only ${skills.length} skills loaded`);
    assert.ok(skills.every((s) => s.path === "" || isSafeRegistryPath(s.path)));

    const acpx = skills.find((s) => s.id === "acpx");
    assert.equal(acpx?.path, "skills/acpx/SKILL.md");
    assert.match((await getSkillContent("acpx")) ?? "", /^name: acpx$/m);
  });
});
