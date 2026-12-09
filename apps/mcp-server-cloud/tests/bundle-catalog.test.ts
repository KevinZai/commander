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
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const { bundleCatalog, verifyCatalog, registryEntries, DEFAULT_REPO_ROOT, REGISTRY_REL, MANIFEST_NAME } =
  await import("../scripts/bundle-catalog.mjs");
const { readRegistryFile } = await import("../src/lib/registry-path.js");

const sha256 = (buf: Buffer | string) => createHash("sha256").update(buf).digest("hex");

let sandbox: string;
let bundled: string;
let manifest: { files: Record<string, string>; probe: { id: string; path: string }; skipped: string[] };

before(async () => {
  sandbox = await realpath(await mkdtemp(path.join(tmpdir(), "ccc-bundle-catalog-")));
  bundled = path.join(sandbox, "data");
  manifest = await bundleCatalog({ outDir: bundled });
});

after(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

// A throwaway repo: a registry plus whatever files the test puts beside it.
async function fixtureRepo(name: string, registryPaths: string[], files: Record<string, string>) {
  const repo = path.join(sandbox, name);
  const yaml = ["skills:", ...registryPaths.flatMap((p, i) => [`  - id: entry-${i}`, `    path: ${p}`])].join("\n");
  await mkdir(path.join(repo, path.dirname(REGISTRY_REL)), { recursive: true });
  await writeFile(path.join(repo, REGISTRY_REL), yaml);
  for (const [rel, content] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(repo, rel)), { recursive: true });
    await writeFile(path.join(repo, rel), content);
  }
  return repo;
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
  });

  it("passes verification, and the server's resolver reads the probe skill out of the bundle", async () => {
    await verifyCatalog({ outDir: bundled });
    assert.match(manifest.probe.path, /\/SKILL\.md$/);
    const served = await readRegistryFile(bundled, manifest.probe.path);
    assert.equal(sha256(served ?? ""), sha256(await readFile(path.join(DEFAULT_REPO_ROOT, manifest.probe.path))));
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

  it("fails when the manifest is missing", async () => {
    const dir = await copyOfBundle("no-manifest");
    await rm(path.join(dir, MANIFEST_NAME));
    await assert.rejects(verifyCatalog({ outDir: dir }), /catalog missing/);
  });
});

describe("AC-4 bundling refuses a bad registry", () => {
  const ok = { "skills/ok/SKILL.md": "# ok\n" };

  it("bundles a well-formed fixture repo", async () => {
    const repo = await fixtureRepo("repo-ok", ["skills/ok/SKILL.md", "vendor/thing"], ok);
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
