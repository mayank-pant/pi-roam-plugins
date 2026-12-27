import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { flagArgs } from "../../acp/programs.ts";

describe("flagArgs", () => {
	it("adds nothing without flags", () => {
		assert.deepEqual(flagArgs(undefined), []);
		assert.deepEqual(flagArgs({}), []);
	});

	it("writes every flag a person chose", () => {
		assert.deepEqual(
			flagArgs({
				sandbox: true,
				processPerSession: true,
				disableTelemetry: true,
				agent: "reviewer",
				addDirs: ["/one", "/two"],
				logFile: "/tmp/agy.log",
				settings: '{"useG1Credits":true}',
			}),
			[
				"--sandbox",
				"--process-per-session",
				"--disable-telemetry",
				"--agent",
				"reviewer",
				"--add-dir",
				"/one",
				"--add-dir",
				"/two",
				"--log-file",
				"/tmp/agy.log",
				"--settings",
				'{"useG1Credits":true}',
			],
		);
	});

	it("refuses settings that are not a JSON object", () => {
		assert.throws(() => flagArgs({ settings: "[1,2]" }), /JSON object/);
		assert.throws(() => flagArgs({ settings: "not json" }), /JSON object/);
	});
});
