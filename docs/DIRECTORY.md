# Anthropic plugin directory mirror

The Anthropic plugin directory accepts a plugin in a subfolder (the portal's "Plugin path" field), and its size checks apply to the whole repository: under 50 MiB as GitHub archives it, under 256 MiB unpacked, fewer than 10,000 files and folders (claude.com/docs/plugins/pre-submission-checklist, fetched 2026-11-30). On 2026-11-30 this monorepo fit those limits (`git archive HEAD`: 35 MiB gzipped, 67 MiB unpacked, 4,221 files and 1,664 folders). The listing still comes from a generated mirror repo so that it has its own plugin name and namespace and the reviewed repository holds only the plugin, without the monorepo's catalog, apps, tests and 19 submodules. The mirror is `KevinZai/cc-commander-plugin`, under the name `cc-commander` (display name "CC Commander").

## Build the mirror

```bash
npm run build:directory-mirror                 # writes to a fresh temp dir and prints it
node scripts/build-directory-mirror.js --out <dir>
```

[`scripts/build-directory-mirror.js`](../scripts/build-directory-mirror.js) copies `commander/cowork-plugin/` to the mirror root and then:

- renames the plugin to `cc-commander` and rewrites the `commander:` namespace and install strings to `cc-commander@claude-community` (Codex lines keep `commander@commander-hub`);
- writes the listing description with counts read from disk, and fails if it mentions "Fable";
- drops the nested `mods/commander-hud/.claude-plugin/plugin.json` and `tests/` directories;
- strips the listing build of affiliate and UTM content (Directory Policy 4.C: no ads, sponsored content or paid product placements): it removes every `utm_*` URL parameter, the affiliate disclosures, the `[aff]` markers, the CONNECTORS.md affiliate column and the `/ccc-start` onboarding service picker, and rewords the `/ccc-connect`, `/ccc-start`, `/ccc-build`, `/ccc-deploy` and `/ccc-doctor` lines that mentioned them. Each rewrite is anchored to one file and fails the build when its anchor is missing, and a final gate fails the build if `affiliate`, `commission`, `[aff]` or a `utm` parameter prefix (`utm_`, `utm%5F`, `utm&lowbar;`) appears in any mirror file, binaries included, as written or with `%XX` escapes and character references resolved (the only allowed hit is the `/ccc-marketing` routing row for a user's own referral program). The GitHub install keeps the disclosed affiliate links;
- adds the repository `LICENSE` and a marker file. An existing `--out` directory is only cleared when it carries that marker.

`tests/directory-mirror.test.js` covers these transforms.

## Steps that need Kevin

Each of these is an external action and is not run by any script or CI job:

1. Merge the release and tag it.
2. Create or update the public mirror repo from the builder's output.
3. Run `claude plugin validate <mirror> --strict` and, if wanted, `claude plugin eval` (eval spends model usage).
4. Submit through the directory portal from a paid claude.ai account: plugin bundle, mirror repo URL, icon (it can be set only once), listing copy.
5. After approval, update the install line in the README from `commander@commander-hub` to `cc-commander@claude-community` where it applies.

No credentials are needed to build the mirror.

Submission checklist, listing copy, launch plan, metrics, revenue routing and the CLI split plan: [docs/distribution/](distribution/plugin-directory-submission.md).
