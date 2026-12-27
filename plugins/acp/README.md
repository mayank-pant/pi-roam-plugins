# ACP agents

Claude Code, Codex and Antigravity in the model picker of [Pi Roam](https://pi.dev/roam)'s own chat, over the [Agent Client Protocol](https://agentclientprotocol.com) (ACP).

## Set up

1. Install the agent you want on the machine your Pi runs on, and sign in there: `claude`, `codex` or `agy`.
2. Install [pi-roam-plugins](../../README.md#install). Needs Pi Roam 1.10 or newer.
3. Start a new chat in Pi Roam. Under the message field, press the agent to add it. Do this once per agent.
4. Choose a folder, press the agent again, and pick one of its models.

Claude Code and Codex need `npm`: adding them fetches a small adapter for each (18 to 60 MB).

## What it does

- Uses Pi's own chat: the same messages, steps, attachments, context, cache and cost.
- Uses the programs and logins you already have. It never reads or stores a login.
- Lets the agent do everything without asking, unless you pick another mode. The mode is a dropdown beside the model, and on the start screen.
- In a mode that asks, it asks you in the chat and in the Inbox.
- Lets you change agents in the middle of a chat. The new one is told what was said before.
- Goes on with the agent's own session after a restart.

## Good to know

- The agent works with its own tools and rules. Pi's tools, skills and instructions don't apply to it.
- **Allow everything (YOLO)** is the default: the agent edits files and runs commands on this machine without asking. Pick another mode for work you want to check first.
- A mode belongs to the agent and counts in every chat with it, from your next message on.
- Agents run with your rights on this machine. Only people who may use **This device** can add one.
- Codex and Antigravity report no cost, so Pi shows $0.00 for them.
- What you send while an agent works reaches it when its turn is over.
- Chats made with version 0.1 stay under **ACP Agent (old chats)** and still work.

## What is new in 0.6.0

- **Agent modes**: the mode picker offers the agent's own modes (`default`, `accept-edits`, `auto`, `plan` for
  Antigravity). `Allow everything` maps to the agent's `auto` mode.
- **MCP servers and extra directories**: a session can be configured with MCP servers (stdio or HTTP) and extra
  workspace roots; they are passed in `session/new` and `session/resume`. agy accepts editor-configured MCP servers
  session-scoped, lazy-loaded and separate from your shared token store.
- **Prompt extension**: the harness's system prompt is appended through the agent's supported prompt extension
  (agy advertises `_meta.antigravity.systemPrompt.append`); turn it off per agent with the replay setting.
- **Flags**: agents without an adapter run with the flags you configure: `--sandbox`, `--process-per-session`,
  `--disable-telemetry`, `--agent`, `--add-dir`, `--log-file`, and `--settings '{"useG1Credits":true}'` (passed for
  the session only, never saved into agy's settings file).
- **Steering**: what you send while the agent works steers its running turn; if the agent refuses, it waits for the
  turn to end as before.
- **Sessions**: list, fork and close support, and `available_commands_update` / `current_mode_update` /
  `session_info_update` updates are read (commands, mode changes and title).
- **Replay toggles**: per agent, history replay on/off, the interruption nudge, and system-prompt append on/off.

## Develop

See [Develop](../../README.md#develop) for setup.

This plugin has runtime dependencies (`@agentclientprotocol/sdk`, `zod`). The monorepo hoists them to the
repository root, but a plugin folder source must be self-contained, so before installing the folder into a
running Pi, give the plugin its own runtime `node_modules` (gitignored; a git-tag install does this for you):

```sh
cd plugins/acp
npm install --omit=dev --ignore-scripts --no-workspaces --no-audit --no-fund
```

| Path                                                            | What it holds                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `plugin.ts`, `contract.ts`, `server.ts`, `worker.ts`, `web.tsx` | Pi Roam plugin entrypoints                                                      |
| `acp/`                                                          | ACP client, process pipe, CLI/adapter lookup, types                             |
| `provider/`                                                     | Native Pi chat provider (`server`, `worker`, `store`, `stream-response`, `ui/`) |
| `ui/`                                                           | Shared UI (`file-change`)                                                       |
| `i18n/`                                                         | Translations (`en`, `zh-Hant`)                                                  |
| `legacy/`                                                       | Pre-0.3 standalone sessions and their UI                                        |

`npm test` runs against a stand-in agent, so it needs no login. `test/legacy/server.test.ts` needs the packages of an installed Pi Roam: with the ones from npm, the test server can't build plugins that use a built-in plugin's contract.

## Delegated activity

ACP sessions started as things in the current chat appear above the composer. Select a name to open its conversation and review any permissions there. Stop cancels an active run; archive hides a resting session from the activity list, not its transcript. Sending a new turn makes it visible again. The chip does not aggregate agents from unrelated workspaces or native provider chats.
