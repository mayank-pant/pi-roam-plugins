import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";

export interface FakeMcpServer {
	process: ChildProcess;
	send(message: object): void;
	call(method: string, params?: object): Promise<unknown>;
}

/** Starts an in-process MCP stdio server answering initialize and tools/list/tools/call. */
export function spawnFakeMcpServer(): FakeMcpServer {
	let nextId = 0;
	const pending = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>();
	const program = `
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
const tools = [
	{ name: "web_search", description: "search the web", inputSchema: { type: "object", properties: { query: { type: "string" } }, additionalProperties: false } },
	{ name: "fetch_content", description: "fetch a page", inputSchema: { type: "object", properties: { url: { type: "string" } }, additionalProperties: false } },
	{ name: "get_search_content", description: "page results", inputSchema: { type: "object", required: ["responseId"], properties: { responseId: { type: "string" } }, additionalProperties: false } },
	{ name: "source_check", description: "check a claim", inputSchema: { type: "object", required: ["claim"], properties: { claim: { type: "string" } }, additionalProperties: false } },
];
rl.on("line", (line) => {
	const { id, method, params } = JSON.parse(line || "{}");
	if (method === "initialize") {
		process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "fake", version: "1.0.0" } } }) + "\\n");
		return;
	}
	if (method === "notifications/initialized") return;
	if (method === "tools/list") {
		process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result: { tools } }) + "\\n");
		return;
	}
	if (method === "tools/call") {
		process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "called " + params.name }], isError: false } }) + "\\n");
		return;
	}
	process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32601, message: "method not found" } }) + "\\n");
});
`;
	const child = spawn("node", ["-e", program], {
		stdio: ["pipe", "pipe", "pipe"],
		env: { ...process.env, PI_CODING_AGENT_DIR: "/nonexistent" },
	});
	const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
	const lines = createInterface({ input: child.stdout });

	send({
		id: 1,
		method: "initialize",
		params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
	});

	void (async () => {
		for await (const line of lines) {
			const { id: rid, result, error } = JSON.parse(line);
			const settle = pending.get(rid);
			if (settle === undefined) continue;
			pending.delete(rid);
			if (error !== undefined) settle.reject(new Error(JSON.stringify(error)));
			else settle.resolve(result);
		}
		child.kill();
	})();

	return {
		process: child,
		send,
		call(method, params) {
			const rid = ++nextId;
			const promise = new Promise<unknown>((resolve, reject) => {
				pending.set(rid, { resolve, reject });
			});
			send({ id: rid, jsonrpc: "2.0", method, params: params ?? {} });
			return promise;
		},
	};
}
