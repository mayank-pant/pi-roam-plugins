import { arr, bool, num, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";

export const AgentName = oneOf("claude", "codex", "antigravity");
export type AgentName = Static<typeof AgentName>;

export const FileChange = obj({ path: str(), before: str(), after: str() });
export type FileChange = Static<typeof FileChange>;

export const ToolKind = oneOf("read", "edit", "run", "search", "other");
export type ToolKind = Static<typeof ToolKind>;

export const Option = obj({
	id: str(),
	name: str(),
	value: str(),
	choices: arr(obj({ value: str(), name: str() })),
});
export type Option = Static<typeof Option>;

export const Tokens = obj({ input: num(), read: num(), written: num(), output: num() });
export type Tokens = Static<typeof Tokens>;

export const Usage = obj({
	used: num(),
	size: num(),
	last: Tokens,
	total: Tokens,
	cost: opt(num()),
	lastCost: opt(num()),
});
export type Usage = Static<typeof Usage>;

const NO_TOKENS: Tokens = { input: 0, read: 0, written: 0, output: 0 };
export const NO_USAGE: Usage = { used: 0, size: 0, last: NO_TOKENS, total: NO_TOKENS };

/** An auth method an agent offers, from its initialize response. */
export const AuthMethod = obj({
	id: str(),
	name: str(),
	description: opt(str()),
});
export type AuthMethod = Static<typeof AuthMethod>;

/** A session mode an agent offers (`modes.availableModes` of session/new). */
export const SessionMode = obj({
	id: str(),
	name: str(),
	description: opt(str()),
});
export type SessionMode = Static<typeof SessionMode>;

/** A command an agent offers (`available_commands_update`). */
export const AgentCommand = obj({
	name: str(),
	description: opt(str()),
});
export type AgentCommand = Static<typeof AgentCommand>;

/** An MCP server a session connects the agent to, as a person configures it: a stdio command or an HTTP address. */
export const McpServerSpec = obj({
	kind: oneOf("stdio", "http"),
	name: str({ min: 1, max: 200 }),
	command: opt(str({ min: 1, max: 4_000 })),
	args: opt(arr(str({ max: 4_000 }))),
	env: opt(arr(obj({ name: str({ max: 200 }), value: str({ max: 20_000 }) }))),
	url: opt(str({ min: 1, max: 4_000 })),
	headers: opt(arr(obj({ name: str({ max: 200 }), value: str({ max: 20_000 }) }))),
});
export type McpServerSpec = Static<typeof McpServerSpec>;

/** Extra command-line flags an agent runs with (only agents without an adapter take them). */
export const AgentFlags = obj({
	sandbox: opt(bool()),
	processPerSession: opt(bool()),
	agent: opt(str({ max: 200 })),
	addDirs: opt(arr(str({ min: 1, max: 4_000 }))),
	disableTelemetry: opt(bool()),
	logFile: opt(str({ min: 1, max: 4_000 })),
	/** A JSON object of the agent's settings keys, passed as --settings; never saved to disk. */
	settings: opt(str({ max: 20_000 })),
});
export type AgentFlags = Static<typeof AgentFlags>;

/** What the chat provider replays or synthesizes into an agent's prompts. */
export const Replay = obj({
	/** Whether switching to an agent mid-chat tells it what was said before. */
	history: opt(oneOf("on", "off")),
	/** Whether a turn with nothing new to say is nudged to go on. */
	interruption: opt(bool()),
	/** Whether the session gets the harness's system prompt through the agent's own append mechanism. */
	systemPrompt: opt(oneOf("append", "off")),
});
export type Replay = Static<typeof Replay>;
