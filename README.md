# Pi Roam Plugins

Mayank Pant's Pi Roam plugins monorepo. One development setup, each plugin published as its own release branch/tag and installable individually.

## Plugins

| Plugin | Pi name (catalog ID) | npm package | Install (pinned release) |
|---|---|---|---|
| Worktrees | mayank.worktrees | @mayank-pant/pi-roam-worktrees | `pi-roam plugin install git:github.com/mayank-pant/pi-roam-plugins@worktrees-v0.1.1` |
| Web access | mayank.web-access | @mayank-pant/pi-roam-web-access | `pi-roam plugin install git:github.com/mayank-pant/pi-roam-plugins@web-access-v0.1.0` |
| ACP agents | geminixiang.acp | @mayank-pant/pi-roam-acp | `pi-roam plugin install git:github.com/mayank-pant/pi-roam-plugins@acp-v0.6.0` |

The ACP agents plugin is a fork of [geminixiang/pi-roam-acp](https://github.com/geminixiang/pi-roam-plugins) v0.5.1 (MIT), vendored into this monorepo with local fixes and improvements.

Each plugin lives in `plugins/<short>/` and is self-contained (runtime files, plugin.json, package.json, README, CHANGELOG, LICENSE). Shared dev tooling lives at the repository root.

## Development

Requires Node >=26.15.1 and git.

```sh
npm ci --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

Install one plugin into a running Pi as a folder source while developing:

```sh
pi-roam plugin install /home/mayank/pi-roam-plugins/plugins/worktrees
```

Edit files, then Apply (Plugins page or `pi-roam apply`). After package.json changes, run `npm install` and restart Pi.

## Releasing a plugin with git subtree

Development happens on `main`. Each plugin release gets a branch/tag whose tree root is that plugin folder alone, so Pi Roam can install it individually with `git:<repo>@<ref>`.

Bump the plugin version in both `plugins/<short>/plugin.json` and `plugins/<short>/package.json` and add a `## [<version>]` heading to its CHANGELOG, commit on main, then:

```sh
npm run release -- worktrees          # creates release/worktrees + worktrees-v<version> locally
npm run release -- worktrees --push   # also pushes the branch and tag to origin
```

Users install a pinned tag:

```sh
pi-roam plugin install git:github.com/mayank-pant/pi-roam-plugins@worktrees-v0.1.1
```

or a rolling branch:

```sh
pi-roam plugin install git:github.com/mayank-pant/pi-roam-plugins@release/worktrees
```

See `todo.md` in Mayank's workspace for the full learning notes and plan.
