#!/usr/bin/env node
import { constants } from "node:fs";
// Checks monorepo plugin packages before commits/releases.
import { access, readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pluginsDir = join(root, "plugins");
const errors = [];
const names = new Set();
const npmNames = new Set();
const hostPkgs = new Set([
	"@earendil-works/pi-roam",
	"@earendil-works/elanor-react",
	"@earendil-works/elanor-markdown",
	"react",
	"react-dom",
]);
const NAME_RE = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

async function exists(path) {
	try {
		await access(path, constants.F_OK);
		return true;
	} catch {
		return false;
	}
}

const entries = await readdir(pluginsDir, { withFileTypes: true });
let count = 0;
for (const entry of entries) {
	if (!entry.isDirectory()) continue;
	const short = entry.name;
	const dir = join(pluginsDir, short);
	const pluginJsonPath = join(dir, "plugin.json");
	const pkgPath = join(dir, "package.json");
	if (!(await exists(pluginJsonPath)) || !(await exists(pkgPath))) {
		errors.push(`${short}: missing plugin.json or package.json`);
		continue;
	}
	count++;
	const plugin = JSON.parse(await readFile(pluginJsonPath, "utf8"));
	const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
	const where = `plugins/${short}`;
	if (!NAME_RE.test(plugin.name ?? "")) errors.push(`${where}: invalid plugin name ${JSON.stringify(plugin.name)}`);
	if (/^(pi|earendil)\./.test(plugin.name ?? "")) errors.push(`${where}: reserved plugin prefix ${plugin.name}`);
	if (names.has(plugin.name)) errors.push(`${where}: duplicate plugin name ${plugin.name}`);
	names.add(plugin.name);
	if (npmNames.has(pkg.name)) errors.push(`${where}: duplicate npm package name ${pkg.name}`);
	npmNames.add(pkg.name);
	if (!pkg.name) errors.push(`${where}: package.json name missing`);
	if (plugin.version !== pkg.version)
		errors.push(`${where}: plugin.json version ${plugin.version} != package.json version ${pkg.version}`);
	if (!pkg.peerDependencies?.["@earendil-works/pi-roam"])
		errors.push(`${where}: missing peerDependency @earendil-works/pi-roam`);
	if (!pkg.devDependencies?.["@earendil-works/pi-roam"])
		errors.push(`${where}: missing devDependency @earendil-works/pi-roam`);
	if (pkg.type !== "module") errors.push(`${where}: package.json type must be module`);
	for (const field of ["dependencies", "optionalDependencies"]) {
		for (const dep of Object.keys(pkg[field] ?? {})) {
			if (hostPkgs.has(dep)) errors.push(`${where}: host package ${dep} must not be in ${field}`);
			if (/file:|\/home\//.test(pkg[field][dep])) errors.push(`${where}: local path dependency ${dep}`);
		}
	}
	if (pkg.overrides) errors.push(`${where}: package-level overrides are not allowed`);
	if (JSON.stringify(pkg).includes("/home/")) errors.push(`${where}: absolute /home path in package.json`);
	for (const required of ["README.md", "CHANGELOG.md", "LICENSE", "plugin.json"]) {
		if (!(await exists(join(dir, required)))) errors.push(`${where}: missing ${required}`);
	}
	const changelog = await readFile(join(dir, "CHANGELOG.md"), "utf8").catch(() => "");
	if (!changelog.includes(`## [${plugin.version}]`)) errors.push(`${where}: CHANGELOG missing ## [${plugin.version}]`);
	const pluginTs = await readFile(join(dir, "plugin.ts"), "utf8").catch(() => "");
	if (!pluginTs.includes(`plugin("${plugin.name}")`))
		errors.push(`${where}: plugin.ts does not declare plugin('${plugin.name}')`);
	const files = await readdir(dir, { withFileTypes: true }).catch(() => []);
	for (const file of files) {
		if (!file.isFile() || !/\.tsx?$/.test(file.name) || file.name.startsWith("test")) continue;
		const source = await readFile(join(dir, file.name), "utf8");
		if (/from\s+["']\.\.\/\.\./.test(source))
			errors.push(`${where}/${file.name}: runtime relative import escapes plugin folder`);
	}
}

if (count === 0) errors.push("no plugins found under plugins/");
if (errors.length) {
	for (const error of errors) console.error(`ERROR ${error}`);
	process.exit(1);
}
console.log(`OK ${count} plugin(s): ${[...names].join(", ")}`);
