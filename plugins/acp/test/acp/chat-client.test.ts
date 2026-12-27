import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { AgentChat, type TurnEvent } from "../../acp/chat-client.ts";
import { pipeTo } from "../../acp/process-pipe.ts";
import type { McpServerSpec } from "../../acp/types.ts";
import { ALLOW_ALL } from "../../provider/contract.ts";

const FAKE = fileURLToPath(new URL("../fixtures/fake-agent.mjs", import.meta.url));

let chat: AgentChat | undefined;
function makeChat(at: Partial<ConstructorParameters<typeof AgentChat>[0]> = {}): AgentChat {
	return new AgentChat({
		folder: tmpdir(),
		open: async () => pipeTo(process.execPath, [FAKE], { cwd: tmpdir(), env: {} }),
		...at,
	});
}
afterEach(() => {
	chat?.close();
	chat = undefined;
});

/** Reads events until a turn's end, joining the texts said. */
async function untilEnd(one: AgentChat): Promise<string> {
	let text = "";
	for (;;) {
		const event: TurnEvent | undefined = await one.next(5_000);
		if (event === undefined) throw new Error("no event");
		if (event.kind === "text") text += event.text;
		if (event.kind === "end") return text;
	}
}

describe("AgentChat", () => {
	it("reads the agent's capabilities, auth methods and modes from initialize and session/new", async () => {
		chat = makeChat();
		await chat.start();
		assert.equal(chat.authMethods[0]?.id, "oauth-personal");
		assert.equal(chat.authMethods[0]?.name, "Continue with Google");
		assert.deepEqual(
			chat.modes.map(({ id }) => id),
			["default", "accept-edits", "auto", "plan"],
		);
		assert.equal(chat.mode, "default");
		const caps = chat.capabilities as { sessionCapabilities?: Record<string, unknown> };
		assert.ok(caps.sessionCapabilities?.list != null);
	});

	it("sets a real mode through session/set_mode, and maps ALLOW_ALL to auto", async () => {
		chat = makeChat();
		await chat.start();
		await chat.choose({ model: "b", effort: undefined, mode: "plan" });
		assert.equal(chat.mode, "plan");
		await chat.choose({ model: "b", effort: undefined, mode: ALLOW_ALL });
		assert.equal(chat.mode, "auto");
	});

	it("passes mcp servers, extra directories and the appended system prompt to session/new", async () => {
		const mcpServers: McpServerSpec[] = [
			{ kind: "stdio", name: "pi", command: "/usr/bin/pi-mcp", args: ["--stdio"], env: [{ name: "A", value: "1" }] },
			{ kind: "http", name: "web", url: "http://127.0.0.1:3000/mcp", headers: [{ name: "X-Key", value: "k" }] },
		];
		chat = makeChat({ mcpServers, dirs: ["/extra/root"], systemPrompt: "Follow the project rules." });
		await chat.start();
		chat.prompt([{ type: "text", text: "new-params" }]);
		const said = JSON.parse(await untilEnd(chat));
		assert.deepEqual(said.mcpServers, [
			{ type: "stdio", name: "pi", command: "/usr/bin/pi-mcp", args: ["--stdio"], env: [{ name: "A", value: "1" }] },
			{ type: "http", name: "web", url: "http://127.0.0.1:3000/mcp", headers: [{ name: "X-Key", value: "k" }] },
		]);
		assert.deepEqual(said.additionalDirectories, ["/extra/root"]);
		assert.deepEqual(said.systemPrompt, {
			mode: "append",
			content: [{ type: "text", text: "Follow the project rules." }],
		});
	});

	it("lists, forks and closes sessions", async () => {
		chat = makeChat();
		await chat.start();
		const sessions = await chat.listSessions();
		assert.deepEqual(sessions, [
			{ sessionId: "s1", title: "One", cwd: "/tmp" },
			{ sessionId: "s0", title: undefined, cwd: "/tmp" },
		]);
		assert.equal(await chat.forkSession("s1"), "s1-fork");
		await chat.closeSession();
	});

	it("steers a turn that is still running instead of refusing the prompt", async () => {
		chat = makeChat();
		await chat.start();
		chat.prompt([{ type: "text", text: "slow" }]);
		// The turn is still running; a prompt now steers it (the fake answers both concurrently).
		chat.prompt([{ type: "text", text: "echo" }]);
		let ended = 0;
		let text = "";
		for (;;) {
			const event: TurnEvent | undefined = await chat.next(5_000);
			assert.ok(event);
			if (event.kind === "text") text += event.text;
			if (event.kind === "end") ended++;
			if (ended === 1 && !chat.working) break;
			if (ended > 2) break;
		}
		assert.ok(text.includes("echo"), text);
	});

	it("reads commands, mode changes and title updates from the agent", async () => {
		chat = makeChat();
		await chat.start();
		chat.prompt([{ type: "text", text: "commands" }]);
		await untilEnd(chat);
		assert.deepEqual(chat.commands, [{ name: "usage", description: "Show quota" }]);
		assert.equal(chat.mode, "plan");
		assert.equal(chat.title, "Named by agent");
	});
});
