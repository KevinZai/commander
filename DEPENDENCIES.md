# Dependency Policy

- December 2026 migration pass: root `c8@^12` and `js-yaml@^5` are current; the earlier hold on the c8 major is lifted. `eslint` stays on 9.x: 10.x requires Node ^22.13, above the supported `>=22.12.0` floor.
- Held on purpose: `@modelcontextprotocol/server-sequential-thinking@1.0.0` in the bundled `.mcp.json` (2.x requires Node >=24); `hono@^4` in `apps/mcp-server-cloud` (blocked by the `@hono/mcp` -> `hono-rate-limiter` peer range); `@types/node` tracks each package's runtime Node major; `@types/vscode` tracks `engines.vscode`.
- See CC-1397 for the audit that produced this policy and the dependency wave that shipped alongside it.
