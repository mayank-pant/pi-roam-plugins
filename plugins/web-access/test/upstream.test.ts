import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { webAccessPlugin } from "../plugin.ts";
import upstream from "../upstream.json" with { type: "json" };

const pluginJson = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8"));
const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

describe("upstream", () => {
	it("declares the fork's plugin name", () => {
		assert.equal(webAccessPlugin.name, "mayank.web-access");
	});

	it("pins exactly the four pi-web-access tools", () => {
		const names = upstream.tools.map((tool) => tool.name);
		assert.deepEqual(names, ["web_search", "fetch_content", "get_search_content", "source_check"]);
		for (const tool of upstream.tools) {
			assert.ok(tool.description);
			assert.ok(tool.inputSchema);
			assert.equal(tool.inputSchema.additionalProperties, false);
		}
	});

	it("records the pinned pi-web-access version", () => {
		assert.equal(upstream.version, "0.49.0");
	});

	it("keeps plugin.json and package.json versions in sync with each other", () => {
		assert.equal(pluginJson.version, packageJson.version);
		assert.equal(packageJson.version, "0.1.0");
	});

	it("requires the harness and environments plugins", () => {
		assert.deepEqual(pluginJson.requires, ["pi.harness", "pi.environments"]);
	});
});
