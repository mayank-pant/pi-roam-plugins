import { createInterface } from "node:readline";

const say = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const update = (sessionId, change) => say({ method: "session/update", params: { sessionId, update: change } });
const options = (value) => [
	{
		id: "model",
		name: "Model",
		type: "select",
		currentValue: value,
		options: [
			{ value: "a", name: "A" },
			{ value: "b", name: "B" },
		],
	},
];
const asked = new Map();
let stopped = false;
let lastNew = null;
let lastMode = "";
const MODES = [
	{ id: "default", name: "Default" },
	{ id: "accept-edits", name: "Accept edits" },
	{ id: "auto", name: "Auto" },
	{ id: "plan", name: "Plan" },
];
const modesState = () => ({ currentModeId: lastMode || "default", availableModes: MODES });
const answers = {
	initialize: () => ({
		protocolVersion: 1,
		agentCapabilities: {
			sessionCapabilities: { resume: {}, list: {}, fork: {}, close: {} },
			promptCapabilities: { image: true, audio: true, embeddedContext: true },
			mcpCapabilities: { http: true },
			_meta: { antigravity: { systemPrompt: { append: true } } },
		},
		authMethods: [{ id: "oauth-personal", name: "Continue with Google", description: "Log in" }],
	}),
	"session/new": (params) => {
		lastNew = params;
		return { sessionId: "s1", configOptions: options("a"), modes: modesState() };
	},
	"session/resume": () => ({ configOptions: options("b"), modes: modesState() }),
	"session/set_config_option": ({ value }) => ({ configOptions: options(value) }),
	"session/set_mode": ({ modeId }) => {
		lastMode = modeId;
		return {};
	},
	"session/list": () => ({
		sessions: [
			{ sessionId: "s1", title: "One", cwd: "/tmp" },
			{ sessionId: "s0", title: null, cwd: "/tmp" },
		],
	}),
	"session/fork": ({ sessionId }) => ({ sessionId: `${sessionId}-fork` }),
	"session/close": () => ({}),
	"session/prompt": async ({ sessionId, prompt }) => {
		const { text } = prompt[0];
		stopped = false;
		if (text === "die") process.exit(1);
		if (text === "new-params") {
			const said = JSON.stringify({
				mcpServers: lastNew?.mcpServers ?? [],
				additionalDirectories: lastNew?.additionalDirectories ?? [],
				systemPrompt: lastNew?.systemPrompt ?? null,
			});
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: said } });
			return { stopReason: "end_turn" };
		}
		if (text === "commands") {
			update(sessionId, {
				sessionUpdate: "available_commands_update",
				availableCommands: [{ name: "usage", description: "Show quota" }],
			});
			update(sessionId, { sessionUpdate: "current_mode_update", currentModeId: "plan" });
			update(sessionId, { sessionUpdate: "session_info_update", title: "Named by agent" });
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ok" } });
			return { stopReason: "end_turn" };
		}
		if (text === "work") {
			const think = { type: "text", text: "Look first." };
			update(sessionId, { sessionUpdate: "agent_thought_chunk", content: think });
			for (const id of ["w1", "w2"])
				update(sessionId, { sessionUpdate: "tool_call", toolCallId: id, title: `Read ${id}`, kind: "read" });
			await sleep(20);
			for (const id of ["w1", "w2"])
				update(sessionId, {
					sessionUpdate: "tool_call_update",
					toolCallId: id,
					status: "completed",
					content: [{ type: "content", content: { type: "text", text: `out ${id}` } }],
				});
			await sleep(100);
			if (stopped) return { stopReason: "cancelled" };
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done." } });
			return { stopReason: "end_turn" };
		}
		if (text === "echo" || prompt.length > 1) {
			const heard = prompt.map((part) => part.text).join("|");
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: heard } });
			return { stopReason: "end_turn" };
		}
		if (text.startsWith("spend")) {
			const amount = Number(text.split(" ")[1]);
			update(sessionId, {
				sessionUpdate: "usage_update",
				used: 900,
				size: 1000,
				cost: { amount, currency: "USD" },
			});
			const usage = {
				inputTokens: 10,
				cachedReadTokens: 80,
				cachedWriteTokens: 10,
				outputTokens: 5,
				totalTokens: 105,
			};
			return { stopReason: "end_turn", usage };
		}
		if (text === "edit") {
			const toolCall = { toolCallId: "t1", title: "Edit a.txt" };
			update(sessionId, { sessionUpdate: "tool_call", ...toolCall, status: "pending" });
			const { outcome } = await new Promise((resolve) => {
				asked.set("ask", resolve);
				say({
					id: "ask",
					method: "session/request_permission",
					params: {
						sessionId,
						toolCall,
						options: [
							{ optionId: "yes", name: "Yes", kind: "allow_once" },
							{ optionId: "no", name: "No", kind: "reject_once" },
						],
					},
				});
			});
			const done = outcome.optionId === "yes";
			update(sessionId, {
				sessionUpdate: "tool_call_update",
				toolCallId: "t1",
				status: done ? "completed" : "failed",
				content: [{ type: "diff", path: "a.txt", oldText: "x", newText: "y" }],
			});
			return { stopReason: "end_turn" };
		}
		for (const word of ["Hello", " from", " the", " agent"]) {
			await sleep(text === "slow" ? 150 : 5);
			if (stopped) return { stopReason: "cancelled" };
			update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: word } });
		}
		return { stopReason: "end_turn" };
	},
};
createInterface({ input: process.stdin }).on("line", async (line) => {
	const { id, method, params, result } = JSON.parse(line);
	if (method === undefined) return asked.get(id)?.(result);
	if (method === "session/cancel") stopped = true;
	const answer = answers[method];
	if (id !== undefined && answer !== undefined) say({ id, result: await answer(params) });
});
