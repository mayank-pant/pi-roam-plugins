import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { afterEach, describe, it } from "node:test";
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import type { MachineProcess, MachineProcessStarter } from "@earendil-works/pi-roam/v1/worker/environments";
import { WebAccess } from "../web-access.ts";
import { spawnFakeMcpServer } from "./fake-mcp-server.ts";

const env = { id: "env-1" } as unknown as ExecutionEnv;
const otherEnv = { id: "env-2" } as unknown as ExecutionEnv;
const context = {} as unknown as Context;

/** A starter that records its starts and the children it started; read `stats.starts` only after the calls. */
function recordingStarter() {
	let starts = 0;
	const children: import("node:child_process").ChildProcess[] = [];
	const starter: MachineProcessStarter = {
		async start(_env, options, _context) {
			starts++;
			const server = spawnFakeMcpServer();
			children.push(server.process);
			server.process.stdout!.on("data", (bytes: Uint8Array) => options.onStdout(bytes));
			server.process.stderr!.on("data", (bytes: Uint8Array) => options.onStderr?.(bytes));
			const exited = new Promise<number>((resolve) => {
				server.process.on("exit", (code) => resolve(code ?? 0));
			});
			const pipe: MachineProcess = {
				write: (data: Uint8Array | string) => server.process.stdin!.write(data),
				closeStdin: () => server.process.stdin!.end(),
				close: () => server.process.kill(),
				exited,
			};
			return pipe;
		},
	};
	return {
		starter,
		children,
		get starts() {
			return starts;
		},
	};
}

/** Resolves once every recorded child has exited. */
async function exited(children: import("node:child_process").ChildProcess[]) {
	await Promise.all(
		children.map(
			(child) =>
				new Promise<void>((resolve) => {
					if (child.exitCode !== null || child.signalCode !== null) resolve();
					else child.on("exit", () => resolve());
				}),
		),
	);
}

describe("WebAccess", () => {
	let web: WebAccess | undefined;

	afterEach(async () => {
		await web?.close();
		web = undefined;
	});

	it("passes a call through to pi-web-access and returns its content", async () => {
		const stats = recordingStarter();
		web = new WebAccess(() => stats.starter);
		const result = await web.call("web_search", { query: "Pi Roam" }, env, context);
		assert.equal(result.isError, false);
		assert.ok(result.content);
	});

	it("starts one server per env across repeated calls", async () => {
		const stats = recordingStarter();
		web = new WebAccess(() => stats.starter);
		await web.call("web_search", { query: "a" }, env, context);
		await web.call("fetch_content", { url: "https://example.com" }, env, context);
		assert.equal(stats.starts, 1, "same env reuses the client");
		await web.call("web_search", { query: "b" }, otherEnv, context);
		assert.equal(stats.starts, 2, "different env starts another server");
		await web.close();
		await exited(stats.children);
	});

	it("closes every client on close()", async () => {
		const stats = recordingStarter();
		web = new WebAccess(() => stats.starter);
		await web.call("web_search", { query: "a" }, env, context);
		await web.close();
		await exited(stats.children);
	});

	it("reports the stderr of a failed start and retries on the next call", async () => {
		let fail = true;
		const children: import("node:child_process").ChildProcess[] = [];
		const starter: MachineProcessStarter = {
			async start(_env, options, _context) {
				if (fail) {
					fail = false;
					const child = spawn("node", ["-e", 'process.stderr.write("boom\\n"); process.exit(1)'], {
						stdio: ["pipe", "pipe", "pipe"],
					});
					children.push(child);
					child.stderr!.on("data", (bytes: Uint8Array) => options.onStderr?.(bytes));
					const exited = new Promise<number>((resolve) => child.on("exit", () => resolve(1)));
					const pipe: MachineProcess = {
						write: () => {},
						closeStdin: () => {},
						close: () => child.kill(),
						exited,
					};
					return pipe;
				}
				const server = spawnFakeMcpServer();
				children.push(server.process);
				server.process.stdout!.on("data", (bytes: Uint8Array) => options.onStdout(bytes));
				server.process.stderr!.on("data", (bytes: Uint8Array) => options.onStderr?.(bytes));
				const exited = new Promise<number>((resolve) => server.process.on("exit", () => resolve(0)));
				const pipe: MachineProcess = {
					write: (data: Uint8Array | string) => server.process.stdin!.write(data),
					closeStdin: () => server.process.stdin!.end(),
					close: () => server.process.kill(),
					exited,
				};
				return pipe;
			},
		};
		web = new WebAccess(() => starter);
		await assert.rejects(
			() => web!.call("web_search", { query: "a" }, env, context),
			(err) => err instanceof Error && String(err).includes("boom"),
			"first call fails with stderr",
		);
		// The failed start is forgotten, so the next call retries with the working branch.
		const result = await web.call("web_search", { query: "b" }, env, context);
		assert.equal(result.isError, false);
	});
});
