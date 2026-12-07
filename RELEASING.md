# Releasing @applyassists/mcp

This file is for maintainers. It isn't published to npm.

## One-time setup

1. On npmjs.com, create the `@applyassists` organization, the owner of the package scope.
2. For CI: push this repo to GitHub, create an npm automation token, and add it to the repository secrets as `NPM_TOKEN`. If the repo is public, the workflow also publishes with [provenance](https://docs.npmjs.com/generating-provenance-statements). Provenance needs a public repository, plus a `repository` field in `package.json` that points at it.

## Each release

1. Update `version` in `package.json` and `VERSION` in `src/version.ts`. A test checks that the two match.
2. Add a section to `CHANGELOG.md`.
3. Check the build and the contents of the package:
   ```sh
   npm run build -w @applyassists/mcp
   npm test -w @applyassists/mcp
   npm publish -w @applyassists/mcp --dry-run
   ```
4. Commit the changes, then publish.
   - **With CI:** tag the commit `mcp-v<version>` (for example `git tag mcp-v0.1.0`) and push the tag. `.github/workflows/mcp-package.yml` checks that the tag matches the version, runs the tests and publishes.
   - **Without CI:** run `npm login`, then `npm publish -w @applyassists/mcp --access public`.

The hosted server at `/mcp` always runs the package code in this repo, so it updates on every app deploy, independent of npm releases.
