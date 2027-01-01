/**
 * AC-4: the catalog bundle that ships in the container image.
 *
 * Run:  node --import tsx --test tests/bundle-catalog.test.ts
 *
 * The production image used to ship an empty /app/data: the Docker build only
 * sees apps/mcp-server-cloud/, and the bundler skipped quietly when it found no
 * repo. These tests bundle the real registry into a temp dir, check it against
 * the source files, and check that verification (which the image build runs)
 * refuses a bundle that is missing, incomplete or altered.
 *
 * The check on a finished image is scripts/verify-image.sh (AC-5, needs Docker).
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const { bundleCatalog, verifyCatalog, registryEntries, DEFAULT_REPO_ROOT, REGISTRY_REL, MANIFEST_NAME, HOOK_MAP_REL } =
  await import("../scripts/bundle-catalog.mjs");
const { readRegistryFile } = await import("../src/lib/registry-path.js");

const sha256 = (buf: Buffer | string) => createHash("sha256").update(buf).digest("hex");

let sandbox: string;
let bundled: string;
let manifest: { files: Record<string, string>; extras: Record<string, string>; probe: { id: string; path: string }; skipped: string[] };

before(async () => {
  sandbox = await realpath(await mkdtemp(path.join(tmpdir(), "ccc-bundle-catalog-")));
  bundled = path.join(sandbox, "data");
  manifest = await bundleCatalog({ outDir: bundled });
});

after(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

// Every repo must have these; the bundler refuses one without them.
const REQUIRED = { LICENSE: "MIT\n", "NOTICE.md": "# Notices\n", "vendor/LICENSE": "table\n", [HOOK_MAP_REL]: "{}\n" };
const REQUIRED_PATHS = Object.keys(REQUIRED);

// A throwaway repo: a registry and the required files plus whatever the test puts beside them.
async function fixtureRepo(name: string, registryPaths: string[], files: Record<string, string>) {
  const repo = path.join(sandbox, name);
  await writeRegistry(repo, registryPaths);
  for (const [rel, content] of Object.entries({ ...REQUIRED, ...files })) {
    await mkdir(path.dirname(path.join(repo, rel)), { recursive: true });
    await writeFile(path.join(repo, rel), content);
  }
  return repo;
}

async function writeRegistry(repo: string, registryPaths: string[]) {
  const yaml = ["skills:", ...registryPaths.flatMap((p, i) => [`  - id: entry-${i}`, `    path: ${p}`])].join("\n");
  await mkdir(path.join(repo, path.dirname(REGISTRY_REL)), { recursive: true });
  await writeFile(path.join(repo, REGISTRY_REL), yaml);
}

/** Every file under `dir`, as forward-slash paths relative to it. */
async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) out.push(path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"));
  }
  return out.sort();
}

describe("AC-4 catalog bundle from the real registry", () => {
  it("copies the registry and every file it names, byte for byte", async () => {
    const registry = await readFile(path.join(DEFAULT_REPO_ROOT, REGISTRY_REL));
    assert.deepEqual(await readFile(path.join(bundled, "registry.yaml")), registry);

    const fileEntries = registryEntries(registry.toString("utf8")).filter(
      (e: { path: string }) => path.posix.extname(e.path) !== ""
    );
    assert.ok(fileEntries.length > 500, `only ${fileEntries.length} file entries in the registry`);
    for (const entry of fileEntries) {
      const source = await readFile(path.join(DEFAULT_REPO_ROOT, entry.path));
      assert.equal(manifest.files[entry.path], sha256(source), `manifest hash for ${entry.path}`);
      assert.deepEqual(await readFile(path.join(bundled, entry.path)), source, entry.path);
    }
    assert.equal(Object.keys(manifest.files).length, fileEntries.length);
  });

  it("skips only extensionless entries (vendor directories)", () => {
    assert.ok(manifest.skipped.every((p) => path.posix.extname(p) === ""), manifest.skipped.join(", "));
    assert.ok(manifest.skipped.every((p) => p.startsWith("vendor/")), manifest.skipped.join(", "));
  });

  it("holds no file the manifest does not list", async () => {
    const expected = [...Object.keys(manifest.files), ...Object.keys(manifest.extras), "registry.yaml", MANIFEST_NAME].sort();
    assert.deepEqual(await listFiles(bundled), expected);
  });

  it("passes verification, and the server's resolver reads the probe skill out of the bundle", async () => {
    await verifyCatalog({ outDir: bundled });
    assert.match(manifest.probe.path, /\/SKILL\.md$/);
    const served = await readRegistryFile(bundled, manifest.probe.path);
    assert.equal(sha256(served ?? ""), sha256(await readFile(path.join(DEFAULT_REPO_ROOT, manifest.probe.path))));
  });
});

describe("CC-2206 licence and notice files", () => {
  it("bundles the repo notices and every licence file beside or above a bundled file", async () => {
    for (const rel of ["LICENSE", "NOTICE.md", "vendor/LICENSE", "skills/brand-guidelines/LICENSE.txt", "skills/science-pack/LICENSE.txt", "skills/specialist-pack/licenses/wshobson_agents-LICENSE.txt"]) {
      const source = await readFile(path.join(DEFAULT_REPO_ROOT, rel));
      assert.equal(manifest.extras[rel], sha256(source), rel);
      assert.deepEqual(await readFile(path.join(bundled, rel)), source, rel);
    }
    // Every skill folder with a licence file in the repo keeps it in the bundle.
    for (const rel of Object.keys(manifest.files)) {
      const dir = path.posix.dirname(rel);
      const names = await readdir(path.join(DEFAULT_REPO_ROOT, dir));
      if (names.includes("LICENSE.txt")) assert.ok(manifest.extras[`${dir}/LICENSE.txt`], `${dir}/LICENSE.txt`);
    }
  });

  it("refuses a repo without NOTICE.md, and a bundle whose licence file is gone", async () => {
    const repo = await fixtureRepo("repo-no-notice", ["skills/ok/SKILL.md"], {
      "skills/ok/SKILL.md": "# ok\n",
      "skills/ok/LICENSE.txt": "Apache-2.0\n",
    });
    const out = path.join(sandbox, "out-no-notice");
    await bundleCatalog({ repoRoot: repo, outDir: out });
    await rm(path.join(out, "skills/ok/LICENSE.txt"));
    await assert.rejects(verifyCatalog({ outDir: out }), /missing: skills\/ok\/LICENSE\.txt/);
    await rm(path.join(repo, "NOTICE.md"));
    await assert.rejects(bundleCatalog({ repoRoot: repo, outDir: out }), /NOTICE\.md is not a file in the repo/);
  });
});

describe("CC-2206 the image layout, without Docker", () => {
  // Same tree as the Dockerfile's runner stage: dist/, data/, scripts/ and node_modules/, no repo around it.
  let app: string;
  before(async () => {
    app = path.join(sandbox, "image", "app");
    const appRoot = path.join(DEFAULT_REPO_ROOT, "apps", "mcp-server-cloud");
    await mkdir(app, { recursive: true });
    await cp(path.join(appRoot, "scripts"), path.join(app, "scripts"), { recursive: true });
    await cp(path.join(appRoot, "package.json"), path.join(app, "package.json"));
    await cp(bundled, path.join(app, "data"), { recursive: true });
    await symlink(path.join(appRoot, "node_modules"), path.join(app, "node_modules"));
    const tsc = path.join(appRoot, "node_modules", "typescript", "bin", "tsc");
    execFileSync(process.execPath, [tsc, "-p", appRoot, "--outDir", path.join(app, "dist")], { stdio: "pipe" });
  });

  it("passes the image check: get, invoke, install and compatibility check, offline", () => {
    const out = execFileSync(process.execPath, ["scripts/check-image-catalog.mjs"], { cwd: app, encoding: "utf8" });
    assert.match(out, /get, invoke, install and compatibility check of \S+ work/);
  });

  it("session diagnose says the checks run on the user's machine, with or without a category", () => {
    const script = `
      const { sessionDiagnose } = await import("./dist/tools/session-diagnose.js");
      console.log(JSON.stringify([{}, { categories: ["hook-chain"] }].map((args) => sessionDiagnose(args))));
    `;
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production" };
    for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "JWT_SECRET"]) {
      env[name] = "unused-by-this-test";
    }
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: app, encoding: "utf8", env });
    for (const result of JSON.parse(out)) {
      assert.deepEqual(result.summary, { total: 1, ok: 0, warn: 1, fail: 0 });
      const [finding] = result.findings;
      assert.deepEqual(Object.keys(finding), ["category", "status", "message", "remediation"]);
      assert.equal(finding.category, "diagnostics");
      assert.match(finding.message, /no checks were run/i);
      assert.match(finding.remediation, /\/ccc-doctor in Claude Code.*\/plugin install commander/);
    }
  });
});

describe("AC-4 verification refuses a bad bundle", () => {
  async function copyOfBundle(name: string) {
    const dir = path.join(sandbox, name);
    await bundleCatalog({ outDir: dir });
    return dir;
  }

  it("fails on an empty or missing data dir", async () => {
    const empty = path.join(sandbox, "empty");
    await mkdir(empty);
    await assert.rejects(verifyCatalog({ outDir: empty }), /catalog missing/);
    await assert.rejects(verifyCatalog({ outDir: path.join(sandbox, "absent") }), /catalog missing/);
  });

  it("fails when a bundled file is missing", async () => {
    const dir = await copyOfBundle("missing-file");
    await rm(path.join(dir, manifest.probe.path));
    await assert.rejects(verifyCatalog({ outDir: dir }), new RegExp(`missing: ${manifest.probe.path}`));
  });

  it("fails when a bundled file was altered after bundling", async () => {
    const dir = await copyOfBundle("altered-file");
    await writeFile(path.join(dir, manifest.probe.path), "altered\n");
    await assert.rejects(verifyCatalog({ outDir: dir }), new RegExp(`changed since bundling: ${manifest.probe.path}`));
  });

  it("fails when the registry was swapped or names a file the manifest lacks", async () => {
    const dir = await copyOfBundle("swapped-registry");
    const registryPath = path.join(dir, "registry.yaml");
    const extra = "\n  - id: injected\n    path: skills/injected/SKILL.md\n";
    await writeFile(registryPath, (await readFile(registryPath, "utf8")) + extra);
    await assert.rejects(verifyCatalog({ outDir: dir }), (err: Error) => {
      assert.match(err.message, /registry\.yaml does not match the manifest/);
      assert.match(err.message, /not bundled: skills\/injected\/SKILL\.md/);
      return true;
    });
  });

  it("fails when the bundle holds a file the manifest does not list", async () => {
    const dir = await copyOfBundle("stray-file");
    await mkdir(path.join(dir, "skills", "retired"), { recursive: true });
    await writeFile(path.join(dir, "skills", "retired", "SKILL.md"), "# retired\n");
    await assert.rejects(verifyCatalog({ outDir: dir }), /not in the manifest: skills\/retired\/SKILL\.md/);
  });

  it("fails when the manifest is missing", async () => {
    const dir = await copyOfBundle("no-manifest");
    await rm(path.join(dir, MANIFEST_NAME));
    await assert.rejects(verifyCatalog({ outDir: dir }), /catalog missing/);
  });
});

describe("AC-4 bundling refuses a bad registry", () => {
  const ok = { "skills/ok/SKILL.md": "# ok\n" };

  it("bundles a well-formed fixture repo", async () => {
    const repo = await fixtureRepo("repo-ok", ["skills/ok/SKILL.md", "vendor/thing"], {
      ...ok,
      "vendor/thing/README.md": "vendor\n",
    });
    const out = path.join(sandbox, "out-ok");
    const m = await bundleCatalog({ repoRoot: repo, outDir: out });
    assert.deepEqual(Object.keys(m.files), ["skills/ok/SKILL.md"]);
    assert.deepEqual(m.skipped, ["vendor/thing"]);
    assert.deepEqual(m.probe, { id: "entry-0", path: "skills/ok/SKILL.md" });
  });

  it("refuses a registry entry that names a file the repo does not have", async () => {
    const repo = await fixtureRepo("repo-missing", ["skills/ok/SKILL.md", "skills/gone/SKILL.md"], ok);
    await assert.rejects(
      bundleCatalog({ repoRoot: repo, outDir: path.join(sandbox, "out-missing") }),
      /skills\/gone\/SKILL\.md is not a file in the repo/
    );
  });

  it("refuses an extensionless entry that is missing from the repo, such as a removed LICENSE", async () => {
    const repo = await fixtureRepo("repo-no-license", ["skills/ok/SKILL.md", "LICENSE", "vendor/thing"], {
      ...ok,
      "vendor/thing/README.md": "vendor\n",
    });
    await rm(path.join(repo, "LICENSE"));
    await assert.rejects(
      bundleCatalog({ repoRoot: repo, outDir: path.join(sandbox, "out-no-license") }),
      /entry-1: LICENSE is missing from the repo/
    );
    // With the file back it is bundled as a file, not skipped.
    await writeFile(path.join(repo, "LICENSE"), "MIT\n");
    const m = await bundleCatalog({ repoRoot: repo, outDir: path.join(sandbox, "out-no-license") });
    assert.deepEqual(Object.keys(m.files).sort(), ["LICENSE", "skills/ok/SKILL.md"]);
    assert.deepEqual(m.skipped, ["vendor/thing"]);
  });

  it("skips a submodule listed in .gitmodules even when it is not checked out", async () => {
    const repo = await fixtureRepo("repo-submodule", ["skills/ok/SKILL.md", "vendor/sub", "vendor/unknown"], {
      ...ok,
      ".gitmodules": '[submodule "vendor/sub"]\n\tpath = vendor/sub\n\turl = https://example.invalid/sub.git\n',
    });
    await assert.rejects(
      bundleCatalog({ repoRoot: repo, outDir: path.join(sandbox, "out-submodule") }),
      (err: Error) => {
        assert.match(err.message, /vendor\/unknown is missing from the repo/);
        assert.doesNotMatch(err.message, /vendor\/sub /);
        return true;
      }
    );
    await writeRegistry(repo, ["skills/ok/SKILL.md", "vendor/sub"]);
    const m = await bundleCatalog({ repoRoot: repo, outDir: path.join(sandbox, "out-submodule") });
    assert.deepEqual(m.skipped, ["vendor/sub"]);
  });

  it("refuses traversal and absolute paths", async () => {
    await writeFile(path.join(sandbox, "outside.md"), "outside\n");
    for (const [i, bad] of ["../outside.md", "skills/../../outside.md", path.join(sandbox, "outside.md")].entries()) {
      const repo = await fixtureRepo(`repo-unsafe-${i}`, ["skills/ok/SKILL.md", bad], ok);
      await assert.rejects(
        bundleCatalog({ repoRoot: repo, outDir: path.join(sandbox, `out-unsafe-${i}`) }),
        /unsafe path/,
        bad
      );
    }
  });

  it("refuses a symlink that leaves the repo", async () => {
    await writeFile(path.join(sandbox, "outside-target.md"), "outside\n");
    const repo = await fixtureRepo("repo-symlink", ["skills/ok/SKILL.md", "skills/link/SKILL.md"], ok);
    await mkdir(path.join(repo, "skills", "link"), { recursive: true });
    await symlink(path.join(sandbox, "outside-target.md"), path.join(repo, "skills", "link", "SKILL.md"));
    await assert.rejects(
      bundleCatalog({ repoRoot: repo, outDir: path.join(sandbox, "out-symlink") }),
      /skills\/link\/SKILL\.md resolves outside the repo/
    );
  });
});

describe("AC-4 rebundling replaces the data dir", () => {
  it("removes the content of an entry retired from the registry", async () => {
    const files = { "skills/keep/SKILL.md": "# keep\n", "skills/retire/SKILL.md": "# retire\n" };
    const repo = await fixtureRepo("repo-retire", Object.keys(files), files);
    const out = path.join(sandbox, "out-retire");
    await bundleCatalog({ repoRoot: repo, outDir: out });
    assert.deepEqual(await listFiles(out), [MANIFEST_NAME, "registry.yaml", ...REQUIRED_PATHS, ...Object.keys(files)].sort());

    await writeRegistry(repo, ["skills/keep/SKILL.md"]);
    const m = await bundleCatalog({ repoRoot: repo, outDir: out });
    assert.deepEqual(Object.keys(m.files), ["skills/keep/SKILL.md"]);
    assert.deepEqual(await listFiles(out), [MANIFEST_NAME, "registry.yaml", ...REQUIRED_PATHS, "skills/keep/SKILL.md"].sort());
    await verifyCatalog({ outDir: out });
    assert.deepEqual(await readdir(sandbox).then((names) => names.filter((n) => n.startsWith("out-retire"))), [
      "out-retire",
    ]);
  });

  it("bundles and verifies an entry written with a leading ./", async () => {
    const repo = await fixtureRepo("repo-dot-slash", ["./skills/example/SKILL.md"], {
      "skills/example/SKILL.md": "# example\n",
    });
    const out = path.join(sandbox, "out-dot-slash");
    const m = await bundleCatalog({ repoRoot: repo, outDir: out });
    assert.deepEqual(Object.keys(m.files), ["./skills/example/SKILL.md"]);
    await verifyCatalog({ outDir: out });
    assert.deepEqual(await listFiles(out), [MANIFEST_NAME, "registry.yaml", ...REQUIRED_PATHS, "skills/example/SKILL.md"].sort());
  });

  it("leaves the previous data dir untouched when bundling is refused", async () => {
    const ok = { "skills/ok/SKILL.md": "# ok\n" };
    const repo = await fixtureRepo("repo-refused", ["skills/ok/SKILL.md"], ok);
    const out = path.join(sandbox, "out-refused");
    await bundleCatalog({ repoRoot: repo, outDir: out });
    const before = await listFiles(out);

    await writeRegistry(repo, ["skills/ok/SKILL.md", "skills/gone/SKILL.md"]);
    await assert.rejects(bundleCatalog({ repoRoot: repo, outDir: out }), /skills\/gone\/SKILL\.md/);
    assert.deepEqual(await listFiles(out), before);
    await writeRegistry(repo, ["skills/ok/SKILL.md"]);
    await verifyCatalog({ outDir: out });
    assert.deepEqual(await readdir(sandbox).then((names) => names.filter((n) => n.startsWith("out-refused"))), [
      "out-refused",
    ]);
  });
});
