#!/usr/bin/env node
import { execFileSync } from "node:child_process";
// Makes (and optionally pushes) a per-plugin git subtree release branch and tag.
// Usage: node scripts/release.mjs <plugin-short> [--push] [--dry-run]
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
if (!args.length || args[0].startsWith("-")) {
	console.error("Usage: node scripts/release.mjs <plugin-short> [--push] [--dry-run]");
	process.exit(1);
}
const short = args[0];
const push = args.includes("--push");
const dryRun = args.includes("--dry-run");
const git = (a, opts = {}) => execFileSync("git", a, { cwd: root, encoding: "utf8", ...opts }).trim();

const dir = join(root, "plugins", short);
const plugin = JSON.parse(await readFile(join(dir, "plugin.json"), "utf8"));
const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
if (plugin.version !== pkg.version) {
	console.error(`version mismatch in plugins/${short}: plugin.json ${plugin.version} != package.json ${pkg.version}`);
	process.exit(1);
}
const branch = `release/${short}`;
const tag = `${short}-v${plugin.version}`;

if (dryRun) {
	console.log(`would split plugins/${short} -> refs/heads/${branch} and refs/tags/${tag}`);
	process.exit(0);
}
try {
	git(["rev-parse", "--verify", `refs/tags/${tag}`], { stdio: "ignore" });
	console.error(`tag ${tag} already exists; bump the version instead`);
	process.exit(1);
} catch {}
if (git(["status", "--porcelain"]) !== "") {
	console.error("working tree is not clean; commit first");
	process.exit(1);
}

execFileSync(process.execPath, [join(root, "scripts/check-versions.mjs")], { cwd: root, stdio: "inherit" });
const commit = git(["subtree", "split", "--prefix", `plugins/${short}`, "HEAD"]);
const tree = git(["ls-tree", "--name-only", commit]);
for (const required of ["plugin.json", "package.json"]) {
	if (!tree.split("\n").includes(required)) {
		console.error(`split commit ${commit} lacks ${required} at root`);
		process.exit(1);
	}
}
git(["branch", "-f", branch, commit]);
git(["tag", "-a", tag, commit, "-m", `Release ${short} ${plugin.version}`]);
console.log(`created ${branch} and ${tag} at ${commit.slice(0, 12)}`);
if (push) {
	git(["push", "origin", `refs/heads/${branch}`, `refs/tags/${tag}`], { stdio: "inherit" });
	console.log(`pushed ${branch} and ${tag}`);
} else {
	console.log(`push with: git push origin refs/heads/${branch} refs/tags/${tag}`);
}
