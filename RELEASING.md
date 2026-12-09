# Releasing @applyassists/mcp

This file is for maintainers. It isn't published to npm.

This repository is also checked out as a git submodule at `packages/mcp` in the ApplyAssists platform repo. The hosted server at `/mcp` runs whatever commit the platform's submodule points at, so it updates on app deploys, independent of npm releases.

## One-time setup

1. On npmjs.com, create the `@applyassists` organization, the owner of the package scope.
2. Create an npm automation token and add it to this repository's secrets as `NPM_TOKEN`. If the repository is public, the workflow also publishes with [provenance](https://docs.npmjs.com/generating-provenance-statements), which needs the `repository` field in `package.json` to point at this repository.

## Each release

1. Update the version everywhere it appears: `package.json`, `src/version.ts`, and every plugin file listed in [The plugins](#the-plugins-keep-them-in-sync) (each pins the version). `npm test` fails until they all match.
2. Add a section to `CHANGELOG.md`.
3. Check the build and the contents of the package:
   ```sh
   npm ci
   npm run build
   npm test
   npm publish --dry-run
   ```
4. Commit the changes, then publish.
   - **With CI:** tag the commit `v<version>` (for example `git tag v0.1.0`) and push the tag. `.github/workflows/release.yml` checks that the tag matches the version, runs the tests and publishes.
   - **Without CI:** run `npm login`, then `npm publish --access public`.

## The plugins: keep them in sync

The same skill and MCP server ship as plugins for three AI tools. They read different files, so **whenever one changes, change all of them in the same commit.** That covers a new version, a different `npx` command or env var, a new description or keywords, and a skill rename.

| Tool | Manifest | MCP server | Marketplace | Install |
|---|---|---|---|---|
| Claude Code | `.claude-plugin/plugin.json` (server inline under `mcpServers`) | inline in that manifest | `.claude-plugin/marketplace.json` | `/plugin install applyassists --marketplace ApplyAssists/mcp` |
| Codex | `plugin.json` (Agent Plugins format, strict schema) | `mcp.json` (Agent Plugins format, needs `"type": "stdio"`) | `.agents/plugins/marketplace.json` | `codex plugin marketplace add ApplyAssists/mcp`, then `/plugins` |
| Antigravity | `.antigravity-plugin/plugin.json` (read before the root `plugin.json`) | `mcp_config.json` (Antigravity ignores `mcp.json`) | none: installed by repo URL | `agy plugin install https://github.com/ApplyAssists/mcp` |

**Shared:** all three load the one skill at `skills/apply-assists/SKILL.md`. Never copy it into a plugin folder. Antigravity requires its frontmatter `name` to equal the folder name.

**What `npm test` enforces** (`src/init.test.ts`):
- every manifest has the name `applyassists` and the package version (plugin names stay lowercase kebab-case, which Claude Code and Antigravity require; the skill is `apply-assists`);
- every MCP entry is named `ApplyAssists` (clients label tool calls with it; `SERVER_NAME` in `src/init.ts`), starts `@applyassists/mcp@<version>`, and `mcp.json` declares `"type": "stdio"`;
- both marketplaces list `applyassists`;
- the skill's name matches its folder, and the descriptions have the lengths Antigravity requires.

**What it doesn't check:**
- each tool's own schema rules;
- new fields a tool starts requiring;
- whether the install commands still work.

Before each release, run the validators the tools ship, and try an install in each tool you can:

```sh
claude plugin validate ./               # Claude Code
agy plugin validate --strict ./         # Antigravity CLI
```

Codex has no validator. Validate `plugin.json` and `mcp.json` against https://agent-plugins.org/schemas/1.0.0/plugin.schema.json and https://agent-plugins.org/schemas/1.0.0/mcp.schema.json (any JSON Schema 2020-12 validator, e.g. `ajv`), and try the install through `/plugins`.

**Format references,** in case a tool changes its format:
- Claude Code: https://code.claude.com/docs/en/plugins/manifest-reference.md
- Codex: https://developers.openai.com/codex/plugins/build/
- Antigravity: https://antigravity.google/docs/build-plugins

**`init`** (`src/init.ts`) is the fourth way to install, and writes the same server entry into a project. Keep its `serverEntry` in step with the plugins too. Its tests check it pins the package version.

## Changing the package together with the platform

Tools call the platform's `/api/v1`, so a new tool often needs a server change too.

1. In the platform repo, work in `packages/mcp` as usual. It's an npm workspace, so the server uses it directly.
2. Commit and push in `packages/mcp` first (to this repository).
3. In the platform, run `npm run mcp:pin`. It stages the submodule pointer and `scripts/mcp-commit`, the commit Heroku deploys. Then commit the platform change.

Deploy the platform only after the package commit is pushed here, or the deploy can't fetch it. Heroku fetches the pinned commit at build time with the `GITHUB_TOKEN` config var (a fine-grained token with read-only Contents access to this repository).
