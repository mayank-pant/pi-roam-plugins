#!/usr/bin/env node
import { execFileSync } from "node:child_process";
// Prints GitHub Actions outputs for the plugin test matrix.
// Usage: node scripts/ci-matrix.mjs [changed <base-sha> | all]
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const mode = args[0] ?? "all";
const base = args[1];

const entries = await readdir(join(root, "plugins"), { withFileTypes: true });
const plugins = [];
for (const entry of entries) {
	if (!entry.isDirectory()) continue;
	const dir = join(root, "plugins", entry.name);
	const plugin = JSON.parse(await readFile(join(dir, "plugin.json"), "utf8"));
	const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
	plugins.push({ short: entry.name, dir: `plugins/${entry.name}`, name: plugin.name, pkg: pkg.name });
}
plugins.sort((a, b) => a.short.localeCompare(b.short));

let selected = plugins;
if (mode === "changed" && base) {
	const changed = execFileSync("git", ["diff", "--name-only", `${base}...HEAD`], { cwd: root, encoding: "utf8" })
		.split("\n")
		.filter(Boolean);
	const infra = changed.some(
		(file) =>
			!file.startsWith("plugins/") &&
			(file === "package.json" ||
				file === "package-lock.json" ||
				file === "biome.json" ||
				file === "tsconfig.json" ||
				file.startsWith("scripts/") ||
				file.startsWith(".github/")),
	);
	if (infra) selected = plugins;
	else {
		const dirs = new Set(changed.map((f) => f.split("/").slice(0, 2).join("/")));
		selected = plugins.filter((p) => dirs.has(p.dir));
	}
}

const matrix = { include: selected.map((p) => ({ short: p.short, dir: p.dir, name: p.name, pkg: p.pkg })) };
console.log(`matrix=${JSON.stringify(matrix)}`);
console.log(`any=${selected.length > 0 ? "true" : "false"}`);
