# Releasing @applyassists/mcp

This file is for maintainers. It isn't published to npm.

This repository is also checked out as a git submodule at `packages/mcp` in the ApplyAssists platform repo. The hosted server at `/mcp` runs whatever commit the platform's submodule points at, so it updates on app deploys, independent of npm releases.

## One-time setup

1. On npmjs.com, create the `@applyassists` organization, the owner of the package scope.
2. Create an npm automation token and add it to this repository's secrets as `NPM_TOKEN`. If the repository is public, the workflow also publishes with [provenance](https://docs.npmjs.com/generating-provenance-statements), which needs the `repository` field in `package.json` to point at this repository.

## Each release

1. Update `version` in `package.json` and `VERSION` in `src/version.ts`. A test checks that the two match.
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

## Changing the package together with the platform

Tools call the platform's `/api/v1`, so a new tool often needs a server change too.

1. In the platform repo, work in `packages/mcp` as usual. It's an npm workspace, so the server uses it directly.
2. Commit and push in `packages/mcp` first (to this repository).
3. Then commit the platform change together with the updated submodule pointer (`git add packages/mcp`).

Deploy the platform only after the submodule commit is pushed here, or the deploy can't fetch it.
