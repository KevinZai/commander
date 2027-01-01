# Anthropic plugin directory mirror

The Anthropic plugin directory accepts a plugin in a subfolder (the portal's "Plugin path" field), and its size checks apply to the whole repository: under 50 MiB as GitHub archives it, under 256 MiB unpacked, fewer than 10,000 files and folders (claude.com/docs/plugins/pre-submission-checklist, fetched 2026-11-30). On 2026-11-30 this monorepo fit those limits (`git archive HEAD`: 35 MiB gzipped, 67 MiB unpacked, 4,221 files and 1,664 folders). The listing still comes from a generated mirror repo so that it has its own plugin name and namespace and the reviewed repository holds only the plugin, without the monorepo's catalog, apps, tests and 16 submodules. The mirror is `KevinZai/cc-commander-plugin`, under the name `cc-commander` (display name "CC Commander").

## Build the mirror

```bash
npm run build:directory-mirror                 # writes to a fresh temp dir and prints it
node scripts/build-directory-mirror.js --out <dir>
```

[`scripts/build-directory-mirror.js`](../scripts/build-directory-mirror.js) copies `commander/cowork-plugin/` to the mirror root and then:

- renames the plugin to `cc-commander`, rewrites the `commander:` namespace, and names the install `cc-commander@synced`, which is how a directory plugin loads (Codex lines keep `commander@commander-hub`);
- leaves out the paths in `LISTING_DROPS`, each with its reason in the script: the bundled `npx` servers, the hosted-endpoint client, skills that turn permission checks off or send a credential from the environment, tools that only work on a marketplace clone or this repository, archived files, and promotion;
- copies the files in [`commander/adapters/directory/`](../commander/adapters/directory/) over the result: the listing README, `/ccc-doctor` and `/ccc-update`;
- edits single files through `LISTING_REWRITES`, so hooks store lengths and labels instead of prompt, reply or notification text, menus do not point at dropped skills, and no partner, affiliate or UTM text remains (Directory Policy 4.C). Each rewrite is anchored to one file and fails the build when its anchor is missing;
- writes the description and README counts from the built tree, and fails if the description mentions "Fable";
- runs a final gate over every file, binaries included, that fails on affiliate, commission, sponsor or UTM text, credential names, internal names, and any pointer to a dropped file or skill. The only allowed hit is the `/ccc-marketing` routing row for a user's own referral program;
- adds the repository `LICENSE` and a marker file. An existing `--out` directory is only cleared when it carries that marker;
- runs `claude plugin validate <dir> --profile directory --strict` when `claude` is on PATH.

The GitHub install is not changed by any of this.

`tests/directory-mirror.test.js` covers these transforms. `tests/directory-mirror-privacy.test.js` runs every hook of the built listing with marked text and checks that prompts, replies and notification text never reach disk and that no hook opens a connection by default.

## Steps that need Kevin

Each of these is an external action and is not run by any script or CI job:

1. Merge the release and tag it.
2. Create or update the public mirror repo from the builder's output.
3. Run `claude plugin validate <mirror> --profile directory --strict` and, if wanted, `claude plugin eval` (eval spends model usage).
4. Get Verified status for the claude.ai organization: the directory refuses a plugin with hooks without it (read 2027-01-01). Then submit through the directory portal from a paid account: plugin bundle, mirror repo URL, icon (it can be set only once), data-handling answers, and the choice of whether later versions publish by themselves.
5. After approval, add the directory install (Customize → Plugins, `cc-commander`) to the README and the site.

No credentials are needed to build the mirror.

Submission checklist, listing copy, launch plan, metrics, revenue routing and the CLI split plan: [docs/distribution/](distribution/plugin-directory-submission.md).
