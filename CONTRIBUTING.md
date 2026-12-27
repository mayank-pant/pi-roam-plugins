# Contributing / Development

- Node >= 26.15.1 is required.
- One root npm workspace install: `npm install --ignore-scripts` (or `npm ci --ignore-scripts` with committed lockfile).
- Format: `npm run format`
- Check changed plugin: `npm run check --workspace @mayank-pant/pi-roam-worktrees`
- Tests: `npm test --workspace @mayank-pant/pi-roam-worktrees` and `npm run test:page --workspace @mayank-pant/pi-roam-worktrees`
- Version check: `npm run release:check`

Plugin rules:
- Each plugin folder is self-contained at runtime (no relative imports escaping the plugin folder; include LICENSE, README, CHANGELOG and plugin.json).
- Each plugin has a unique dot-separated Pi name (e.g. mayank.worktrees) and a unique npm package name.
- plugin.json version and package.json version must match; CHANGELOG has `## [<version>]`.
- Keep @earendil-works/pi-roam as peerDependency + devDependency, never dependencies; no file:/home/... paths.
- Do not change a published plugin name or contract/kind names without a migration plan.
