import {
	type ClientConnection,
	type ContentBlock,
	client,
	methods,
	ndJsonStream,
	type PermissionOption,
	type RequestPermissionRequest,
	type RequestPermissionResponse,
	type SessionConfigOption,
	type SessionUpdate,
	type ToolCallUpdate,
	type Usage as TurnUsage,
} from "@agentclientprotocol/sdk/unstable";
import { ALLOW_ALL, NEVER_ASK } from "../provider/contract.ts";
import { changesOf, detailOf, optionsOf, textOf, toolOf, wordsOf } from "./protocol-parse.ts";
import type { AgentCommand, AuthMethod, FileChange, McpServerSpec, Option, SessionMode, ToolKind } from "./types.ts";

/** The modes answer of a made, resumed or loaded session, as the ACP unstable schema shapes it. */
type SessionModes = {
	currentModeId?: string;
	availableModes?: { id: string; name: string; description?: string }[];
};

/** The ACP shape of an MCP server entry, built from what a person configures. */
function serverOf(spec: McpServerSpec): Record<string, unknown> {
	if (spec.kind === "http")
		return {
			type: "http",
			name: spec.name,
			url: spec.url ?? "",
			...(spec.headers === undefined || spec.headers.length === 0
				? {}
				: { headers: spec.headers.map(({ name, value }) => ({ name, value })) }),
		};
	return {
		type: "stdio",
		name: spec.name,
		command: spec.command ?? "",
		...(spec.args === undefined || spec.args.length === 0 ? {} : { args: [...spec.args] }),
		...(spec.env === undefined || spec.env.length === 0
			? {}
			: { env: spec.env.map(({ name, value }) => ({ name, value })) }),
	};
}

export type Pipe = {
	readonly input: WritableStream<Uint8Array>;
	readonly output: ReadableStream<Uint8Array>;

	stderr(): string;
	readonly ended: Promise<unknown>;
	close(): void;
};

export type Permission = {
	readonly title: string;
	readonly detail: string;
	readonly changes: FileChange[];
	readonly answers: { id: string; name: string; allows: boolean }[];
};

export type Choice = { readonly model: string; readonly effort: string | undefined; readonly mode: string };

export class Step {
	readonly id: string;
	title = "";
	kind: ToolKind = "other";
	text = "";
	changes: FileChange[] = [];
	status: "running" | "done" | "failed" = "running";

	asks: (Permission & { readonly answer: (id: string | undefined) => void }) | undefined;

	readonly stop: () => Promise<void>;
	#watching = new Set<() => void>();

	constructor(id: string, stop: () => Promise<void>) {
		this.id = id;
		this.stop = stop;
	}

	changed(): void {
		for (const look of this.#watching) look();
	}

	settled(signal: AbortSignal | undefined): Promise<void> {
		return new Promise((resolve, reject) => {
			const stop = () => {
				this.#watching.delete(look);
				signal?.removeEventListener("abort", aborted);
			};
			const look = () => {
				if (this.status === "running" && this.asks === undefined) return;
				stop();
				resolve();
			};
			const aborted = () => {
				stop();
				reject(signal?.reason);
			};
			if (signal?.aborted === true) return reject(signal.reason);
			this.#watching.add(look);
			signal?.addEventListener("abort", aborted);
			look();
		});
	}
}

export type TurnEvent =
	| { readonly kind: "text" | "thought"; readonly text: string }
	| { readonly kind: "step"; readonly step: Step }
	| { readonly kind: "end"; readonly error: string | undefined; readonly aborted: boolean };

export type Figures = {
	used: number;
	size: number;

	cost: number;
};

export class AgentChat {
	readonly #open: () => Promise<Pipe>;
	readonly #folder: string;
	#resume: string | undefined;
	#pipe: Pipe | undefined;
	#connection: ClientConnection | undefined;
	#starting: Promise<ClientConnection> | undefined;
	#options: readonly Option[] = [];
	#images = false;
	#replaying = false;
	#steps = new Map<string, Step>();
	#events: TurnEvent[] = [];
	#waiters: (() => void)[] = [];
	#turn: Promise<void> | undefined;
	#costOffset = 0;
	#freshCost = false;
	#systemPromptAppend = false;
	#modes: readonly SessionMode[] = [];
	#modeId = "";
	#capabilities: Record<string, unknown> | undefined;
	#authMethods: readonly AuthMethod[] = [];
	#commands: readonly AgentCommand[] = [];
	#title = "";
	readonly #mcpServers: readonly McpServerSpec[];
	readonly #dirs: readonly string[];
	readonly #systemPrompt: string | undefined;

	told = 0;
	readonly figures: Figures = { used: 0, size: 0, cost: 0 };

	last: TurnUsage | undefined;

	heard = 0;

	waiting: ContentBlock[] = [];
	session = "";

	allowAll = false;
	rejectAll = false;

	constructor(at: {
		readonly open: () => Promise<Pipe>;
		readonly folder: string;
		readonly resume?: string | undefined;
		readonly mcpServers?: readonly McpServerSpec[] | undefined;
		readonly dirs?: readonly string[] | undefined;
		readonly systemPrompt?: string | undefined;
	}) {
		this.#open = at.open;
		this.#folder = at.folder;
		this.#resume = at.resume;
		this.#mcpServers = at.mcpServers ?? [];
		this.#dirs = at.dirs ?? [];
		this.#systemPrompt = at.systemPrompt;
	}

	get working(): boolean {
		return this.#turn !== undefined;
	}

	get options(): readonly Option[] {
		return this.#options;
	}

	/** The agent's advertised capabilities, as raw initialize answered them. */
	get capabilities(): Readonly<Record<string, unknown>> {
		return this.#capabilities ?? {};
	}

	/** The session modes the agent offers (`modes.availableModes`). */
	get modes(): readonly SessionMode[] {
		return this.#modes;
	}

	/** The mode the session is in, by its own id. */
	get mode(): string {
		return this.#modeId;
	}

	/** The auth methods the agent offers, from initialize. */
	get authMethods(): readonly AuthMethod[] {
		return this.#authMethods;
	}

	/** The commands the agent offered so far (`available_commands_update`). */
	get commands(): readonly AgentCommand[] {
		return this.#commands;
	}

	/** The session's title, as the agent last set it (`session_info_update`). */
	get title(): string {
		return this.#title;
	}

	async start(): Promise<boolean> {
		await this.#connect();
		return this.#resume === this.session;
	}

	async choose({ model, effort, mode }: Choice): Promise<void> {
		await this.#set("model", model);
		if (effort !== undefined) await this.#set("effort", effort);
		if (mode === ALLOW_ALL) {
			const own =
				this.#modes.find(({ id }) => NEVER_ASK.includes(id))?.id ??
				optionOf(this.#options, "mode")?.choices.find(({ value }) => NEVER_ASK.includes(value))?.value ??
				this.#modes.find(({ id }) => id === "auto")?.id;
			if (own !== undefined) await this.#setMode(own);
		} else if (mode !== "") await this.#setMode(mode);
	}

	/** Sets the session's mode by its own id (`session/set_mode`), falling back to its config option. */
	async #setMode(modeId: string): Promise<void> {
		const connection = await this.#connect();
		if (this.#modes.some(({ id }) => id === modeId) && this.#modeId !== modeId) {
			try {
				await connection.agent.request(methods.agent.session.setMode, {
					sessionId: this.session,
					modeId,
				});
				this.#modeId = modeId;
				return;
			} catch {
				/* fall back to the config option below. */
			}
		}
		await this.#set("mode", modeId);
	}

	/** Lists the agent's saved sessions, when it can (`session/list`). */
	async listSessions(): Promise<readonly { sessionId: string; title?: string; cwd?: string }[]> {
		const connection = await this.#connect();
		const { sessions } = (await connection.agent.request(methods.agent.session.list, {})) as {
			sessions: readonly { sessionId: string; title?: string | null; cwd?: string }[];
		};
		return sessions.map(({ sessionId, title, cwd }) => ({
			sessionId,
			title: title ?? undefined,
			cwd,
		}));
	}

	/** Forks a session into a new one (`session/fork`), when the agent can. */
	async forkSession(sessionId: string): Promise<string> {
		const connection = await this.#connect();
		const { sessionId: forked } = (await connection.agent.request(methods.agent.session.fork, {
			sessionId,
		})) as { sessionId: string };
		return forked;
	}

	/** Closes the session, cancelling any work on it (`session/close`). */
	async closeSession(): Promise<void> {
		const connection = await this.#connect();
		await connection.agent.request(methods.agent.session.close, { sessionId: this.session });
	}

	prompt(content: readonly ContentBlock[]): void {
		const connection = this.#connection;
		if (connection === undefined) throw new Error("The agent is not ready.");
		const prompt = this.#images ? [...content] : content.filter(({ type }) => type !== "image");
		if (this.#turn !== undefined) {
			this.#steer(prompt);
			return;
		}
		this.last = undefined;
		this.#turn = (async () => {
			let error: string | undefined;
			let aborted = false;
			try {
				const { stopReason, usage } = await connection.agent.request(methods.agent.session.prompt, {
					sessionId: this.session,
					prompt,
				});
				aborted = stopReason === "cancelled";
				this.last = usage ?? undefined;
			} catch (caught) {
				error = wordsOf(caught, this.#pipe?.stderr() ?? "");
			}
			for (const step of this.#steps.values()) {
				step.asks?.answer(undefined);
				if (step.status === "running") step.status = "done";
				step.changed();
			}
			this.#steps.clear();
			this.#turn = undefined;
			this.#tell({ kind: "end", error, aborted });
		})();
	}

	/** Sends a prompt while the agent's turn runs, steering that turn; if the agent refuses, it waits for
	 * the turn's end instead. */
	#steer(prompt: readonly ContentBlock[]): void {
		const connection = this.#connection;
		if (connection === undefined) {
			this.waiting.push(...prompt);
			return;
		}
		connection.agent.request(methods.agent.session.prompt, { sessionId: this.session, prompt }).catch(() => {
			this.waiting.push(...prompt);
		});
	}

	async next(ms?: number): Promise<TurnEvent | undefined> {
		if (this.#events.length === 0) {
			let timer: NodeJS.Timeout | undefined;
			await new Promise<void>((resolve) => {
				const done = () => {
					clearTimeout(timer);
					const at = this.#waiters.indexOf(done);
					if (at !== -1) this.#waiters.splice(at, 1);
					resolve();
				};
				this.#waiters.push(done);
				if (ms !== undefined) timer = setTimeout(done, ms);
			});
		}
		return this.#events.shift();
	}

	peek(): TurnEvent | undefined {
		return this.#events[0];
	}

	async stop(): Promise<void> {
		const turn = this.#turn;
		this.waiting = [];
		if (turn !== undefined) {
			for (const step of this.#steps.values()) step.asks?.answer(undefined);
			await this.#connection?.agent
				.notify(methods.agent.session.cancel, { sessionId: this.session })
				.catch(() => {});
			let timer: NodeJS.Timeout | undefined;
			const late = new Promise<"late">((resolve) => {
				timer = setTimeout(() => resolve("late"), STOP_MS);
			});

			if ((await Promise.race([turn, late])) === "late") {
				this.close();
				await turn;
			}
			clearTimeout(timer);
		}
		this.#events = [];
	}

	close(): void {
		this.#connection?.close();
		this.#connection = undefined;
		this.#starting = undefined;
		this.#pipe?.close();
		this.#pipe = undefined;
	}

	async #set(wanted: "model" | "effort" | "mode", value: string): Promise<void> {
		const option = optionOf(this.#options, wanted);
		if (option === undefined || option.value === value || !option.choices.some((choice) => choice.value === value))
			return;
		const { configOptions } = await (await this.#connect()).agent.request(methods.agent.session.setConfigOption, {
			sessionId: this.session,
			configId: option.id,
			value,
		});
		this.#options = optionsOf(configOptions);
	}

	#connect(): Promise<ClientConnection> {
		if (this.#connection?.signal.aborted === true) this.close();
		if (this.#connection !== undefined) return Promise.resolve(this.#connection);
		this.#starting ??= this.#begin().catch((error: unknown) => {
			const words = wordsOf(error, this.#pipe?.stderr() ?? "");
			this.close();
			throw new Error(words);
		});
		return this.#starting;
	}

	async #begin(): Promise<ClientConnection> {
		const pipe = await this.#open();
		this.#pipe = pipe;
		const connection = client({ name: "pi-roam-acp" })
			.onNotification(methods.client.session.update, ({ params }) => this.#update(params.update))
			.onRequest(methods.client.session.requestPermission, ({ params }) => this.#ask(params))
			.connect(ndJsonStream(pipe.input, pipe.output));
		void pipe.ended.catch(() => {}).then(() => connection.close());
		const { agent } = connection;
		const answered = await agent.request(methods.agent.initialize, {
			protocolVersion: 1,
			clientInfo: { name: "pi-roam-acp", version: "0.3.0" },
			clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
		});
		const { agentCapabilities } = answered;
		this.#capabilities = (agentCapabilities ?? {}) as unknown as Record<string, unknown>;
		this.#authMethods = (answered.authMethods ?? []).map(({ id, name, description }) => ({
			id,
			name,
			description: description ?? undefined,
		}));
		const meta = (agentCapabilities?._meta ?? {}) as unknown as Record<string, unknown>;
		const extension = (meta.antigravity ?? null) as { systemPrompt?: { append?: boolean } } | null;
		const sessionCaps = (agentCapabilities?.sessionCapabilities ?? null) as Record<string, unknown> | null;
		this.#systemPromptAppend = sessionCaps?.systemPrompt != null || extension?.systemPrompt?.append === true;
		this.#images = agentCapabilities?.promptCapabilities?.image === true;
		const at = {
			cwd: this.#folder,
			...(this.#mcpServers.length === 0 ? {} : { mcpServers: this.#mcpServers.map(serverOf) }),
			...(this.#dirs.length === 0 ? {} : { additionalDirectories: [...this.#dirs] }),
		};
		let options: readonly SessionConfigOption[] | null | undefined;
		const known = this.session === "" ? this.#resume : this.session;
		if (known !== undefined && agentCapabilities?.sessionCapabilities?.resume != null) {
			this.#replaying = true;
			try {
				const resumed = (await agent.request(methods.agent.session.resume, {
					...at,
					sessionId: known,
				})) as {
					configOptions: readonly SessionConfigOption[] | null | undefined;
					modes?: SessionModes | null;
				};
				options = resumed.configOptions;
				this.#learnModes(resumed);
				this.session = known;
				this.#resume = known;
			} catch {
				this.session = "";
			} finally {
				this.#replaying = false;
			}
		} else this.session = "";
		if (this.session === "") {
			const made = (await agent.request(methods.agent.session.new, {
				...at,
				...(this.#systemPrompt === undefined || !this.#systemPromptAppend
					? {}
					: {
							systemPrompt: {
								mode: "append",
								content: [{ type: "text", text: this.#systemPrompt }],
							},
						}),
			})) as {
				sessionId: string;
				configOptions: readonly SessionConfigOption[] | null | undefined;
				modes?: SessionModes | null;
			};
			this.session = made.sessionId;
			this.heard = 0;
			options = made.configOptions;
			this.#learnModes(made);
			this.#costOffset = 0;
			this.#freshCost = false;
			this.figures.cost = 0;
			this.told = 0;
		} else {
			this.#freshCost = true;
		}

		this.#connection = connection;
		this.#options = optionsOf(options);
		return connection;
	}

	#learnModes(answered: { modes?: SessionModes | null } | null): void {
		if (answered?.modes == null) return;
		this.#modes = (answered.modes.availableModes ?? []).map(({ id, name, description }) => ({
			id,
			name,
			description: description ?? undefined,
		}));
		if (typeof answered.modes.currentModeId === "string") this.#modeId = answered.modes.currentModeId;
	}

	#tell(event: TurnEvent): void {
		this.#events.push(event);
		this.#waiters.shift()?.();
	}

	#update(update: SessionUpdate): void {
		if (this.#replaying) return;
		switch (update.sessionUpdate) {
			case "available_commands_update": {
				const offered = (update as unknown as { availableCommands?: { name: string; description?: string }[] })
					.availableCommands;
				if (offered != null)
					this.#commands = offered.map(({ name, description }) => ({
						name,
						description: description ?? undefined,
					}));
				return;
			}
			case "current_mode_update": {
				const changed = (update as unknown as { currentModeId?: string }).currentModeId;
				if (typeof changed === "string") this.#modeId = changed;
				return;
			}
			case "session_info_update": {
				const titled = (update as unknown as { title?: string | null }).title;
				if (typeof titled === "string") this.#title = titled;
				return;
			}
			case "agent_message_chunk":
			case "agent_thought_chunk":
				if (update.content.type === "text" && update.content.text !== "")
					this.#tell({
						kind: update.sessionUpdate === "agent_message_chunk" ? "text" : "thought",
						text: update.content.text,
					});
				return;
			case "tool_call":
			case "tool_call_update":
				this.#step(update);
				return;
			case "config_option_update":
				this.#options = optionsOf(update.configOptions);
				return;
			case "usage_update":
				if (update.used > 0) this.figures.used = update.used;
				this.figures.size = update.size;
				if (update.cost?.currency === "USD") {
					if (this.#freshCost) {
						this.#costOffset = update.cost.amount < this.told ? this.told : 0;
						this.#freshCost = false;
					}
					this.figures.cost = this.#costOffset + update.cost.amount;
				}
				return;
			default:
		}
	}

	#step(call: ToolCallUpdate): Step {
		let step = this.#steps.get(call.toolCallId);
		const fresh = step === undefined;
		if (step === undefined) {
			step = new Step(call.toolCallId, () => this.stop());
			this.#steps.set(call.toolCallId, step);
		}
		if (call.title != null) step.title = call.title;
		if (call.kind != null) step.kind = toolOf(call.kind);
		if (call.content != null) {
			step.text = textOf(call.content);
			step.changes = changesOf(call.content);
		}
		if (call.status === "completed") step.status = "done";
		if (call.status === "failed") step.status = "failed";
		step.changed();
		if (fresh) this.#tell({ kind: "step", step });
		return step;
	}

	#ask({ toolCall, options }: RequestPermissionRequest): Promise<RequestPermissionResponse> {
		if (this.#turn === undefined || this.rejectAll) return Promise.resolve({ outcome: { outcome: "cancelled" } });
		const step = this.#step(toolCall);
		if (this.allowAll) {
			const yes =
				options.find(({ kind }) => kind === "allow_once") ?? options.find(({ kind }) => kind.startsWith("allow"));
			if (yes !== undefined) return Promise.resolve({ outcome: { outcome: "selected", optionId: yes.optionId } });
		}
		return new Promise((resolve) => {
			step.asks = {
				title: step.title,
				detail: detailOf(toolCall),
				changes: step.changes,
				answers: options.map(({ optionId, name, kind }: PermissionOption) => ({
					id: optionId,
					name,
					allows: kind.startsWith("allow"),
				})),
				answer: (id) => {
					step.asks = undefined;
					resolve({
						outcome: id === undefined ? { outcome: "cancelled" } : { outcome: "selected", optionId: id },
					});
				},
			};
			step.changed();
		});
	}
}

const STOP_MS = 5_000;

const EFFORT = new Set(["effort", "reasoning_effort", "thought_level"]);

export function optionOf(options: readonly Option[], wanted: "model" | "effort" | "mode"): Option | undefined {
	return options.find(({ id }) => (wanted === "effort" ? EFFORT.has(id) : id === wanted));
}
