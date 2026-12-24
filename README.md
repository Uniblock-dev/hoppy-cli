# Hoppy

Use the Hoppy CLI or Claude Code plugin to give hosted agents tasks and read their replies, steps, logs and files. Agents use your Hopscotch account's credit while they work. You need Node 22.18 or newer on your `PATH`.

## Install in Claude Code

In Claude Code:

```text
/plugin marketplace add Uniblock-dev/hoppy-cli
/plugin install hoppy@hopscotch
```

Then run `/reload-plugins` (or start a new session), and sign in:

```text
/hoppy:login
```

Hoppy opens in your browser and you approve the sign-in there. With no browser, Claude shows you an address and a code to type instead. The key is saved on your computer and never shown.

To get updates: `/plugin marketplace update hopscotch`, then `/plugin update hoppy@hopscotch`.

## Install in a terminal

Run it once without installing:

```sh
npx -y github:Uniblock-dev/hoppy-cli login
```

Or install the `hoppy` command:

```sh
npm install -g github:Uniblock-dev/hoppy-cli
hoppy login
hoppy whoami
```

Approve the terminal in Hoppy when your browser opens. Run `hoppy login --no-browser` to sign in by entering a code in a browser on another machine. Check that `hoppy whoami` shows the workspace you want.

Choose a unique name in that workspace and replace `support-bot` in the commands below. Creating a Hoppy and sending a message use workspace credit.

```sh
hoppy create --harness hermes --model auto --name support-bot &&
hoppy chat support-bot "Say ok"
```

Upload and download a small file:

```sh
printf 'Quickstart note\n' | hoppy files put support-bot - /data/quickstart.txt
hoppy files get support-bot /data/quickstart.txt quickstart.txt
```

Run `hoppy delete support-bot` when you are done. Deleting the test Hoppy also removes its files.

Use `hoppy result ls` and `hoppy result get <id>` to read one-off results. Use `hoppy workflow ls` to find saved workflows and `hoppy workflow show <workflow>` to inspect one. For a workflow that takes inputs, run `hoppy workflow run <workflow> --input name=value --wait` with the input names and values it expects.

`hoppy help` lists every command. Commands accept `--json`. Most print one JSON value. Chat and log watchers can stream JSON lines. `fleet run` always prints JSON lines.

For an HTTP refusal or network failure, hoppy prints `trace: <id>` on stderr. MCP tool errors add ` (trace <id>)` to the error text.

The TypeScript SDK also lets members read, give and clear their thumbs on a finished reply with `hoppy.agents.feedback`.

## Codex and OpenCode

Sign in with `hoppy login` first. Codex CLI and OpenCode start `hoppy mcp` as a local tool server. Use the installed command or run `node` with the full path to `cli/hoppy.ts` in this repository.

Codex:

```sh
codex mcp add hoppy -- hoppy mcp
```

For `codex exec`, which has nobody to approve tool calls, add this line under `[mcp_servers.hoppy]` in `~/.codex/config.toml`:

```toml
default_tools_approval_mode = "approve"
```

It allows every hoppy tool and nothing else, `delete_agent` included, so use it only for runs you trust. In the interactive Codex, leave it out and approve each call. Use `codex mcp add`, not Codex's plugin command: Codex does not fill in the plugin's paths, so the server would not start.

OpenCode:

```sh
opencode mcp add hoppy -- hoppy mcp
```

For a headless `opencode run`, allow the hoppy tools in the `permission` block of the same `opencode.json`:

```json
{ "permission": { "hoppy_*": "allow" } }
```

It allows every hoppy tool, `delete_agent` and `delete_file` included, so use it only for runs you trust. In the interactive OpenCode, leave it out and approve each call.

## Commands

`<agent>` is an agent's id or its exact name.

| Command | What it does |
| --- | --- |
| `help`, `--help` | show the command list. Use `help <command>` or `<command> --help` for that command's usage. `hoppy --version` prints the package version. |
| `login` | signs this computer in through your browser (`--no-browser` to type a code instead) and saves the key |
| `credit terms` | reads the preset offers, minimum amount and cancellation terms for your workspace |
| `credit buy --amount <dollars>` | prints the hosted Stripe Checkout link for a preset or custom amount |
| `credit status <session>` | reads the status of a hosted Checkout session |
| `logout` | revokes the key and removes the key file |
| `whoami` | shows the workspace, role and scopes of the active sign-in |
| `presence`, `presence set <active\|away> [text]` | each member's status; set your own |
| `activity seen [--cursor CURSOR]`, `activity mark <item ID>` | your own Activity seen marks; mark one item seen for you |
| `telemetry show [<agent>]` | read the account or agent telemetry setting |
| `telemetry set <on\|off> [<agent>]`, `telemetry set inherit <agent>` | set telemetry or let an agent follow its account. Requires the `secrets` scope. |
| `telemetry changes` | read the telemetry change history. Requires the `secrets` scope. |
| `viewer-chats show` | read whether viewers may read chat text in the workspace. Owners and admins save it in Hoppy. |
| `list`, `ls` | your account's agents |
| `get <agent>` | shows one agent by id or exact name |
| `rename <agent> <new name>` | gives it another name; the id stays the same. Requires a workspace owner, admin or the Hoppy's creator |
| `look <agent> [--set <JSON> \| --clear]` | shows, sets or clears the look of a Hoppy. Requires a workspace owner, admin or the Hoppy's creator |
| `feedback <agent> <message> [up\|down] [--reason <why> ...] [--clear]` | shows your thumbs on a finished reply, gives or changes them (down takes up to 3 reasons from a fixed list), or takes them back with `--clear` |
| `list-harnesses` | lists harnesses; JSON includes default models and minimum memory |
| `list-models` | lists workspace models; JSON includes supported request formats |
| `create --harness <id>` or `create --template <file>` | makes an agent with optional instructions, size and idle sleep settings. A new Hoppy gets editable default instructions if you leave them blank or out. Run `hoppy help` for flags. |
| `chat <agent> <message>` | sends a message and prints the reply as it is written |
| `chat <agent>` | at a terminal, a chat session in one conversation (`/new`, `/resume`, `/status`, `/cancel`, `/exit`) |
| `team board list`, `create <agentId> <title>`, `update <taskId> <status>`, `delete <taskId> --force` | manage workspace tasks. Status can be `todo`, `doing` or `done`. |
| `team list`, `start`, `send`, `messages`, `screen`, `stop` | manage helper sessions inside a Hoppy |
| `attach <agent> <message id>` | watches a message started earlier and reports when a question expires and ends it. Hides stream tickets in saved replies |
| `status <agent> <message id>` | reads a message once, including an expired question and an Ask again link when available |
| `trace <Hoppy message link>` | reads a fixture trace using the short-lived `HOPPY_TRACE_GRANT` |
| `cancel <agent> <message id>` | stops a running message |
| `resume <agent> <message id>` | finishes the newest stopped reply or queues a retryable inbox message |
| `logs <agent>` | the agent's last lines of output; `-f` keeps following. Requires the `secrets` scope. |
| `sleep-settings <agent>` | shows its sleep settings; a signed-in member can set `--crew-awake-limit <seconds>` |
| `approval-rules ls <agent>` | lists standing approvals and their tool keys |
| `approval-rules rm <agent> <tool key>` | removes one standing approval using a signed-in member session |
| `approval-policy <agent>` | shows the approval mode. A signed-in member can set `--mode ask`, `--mode auto` or `--mode bypass`. Confirm Auto and Bypass in your own terminal. Bypass allows every tool permission in member chats and also needs `--confirm-bypass` |
| `sleep <agent>` | puts it to sleep (`--deep` for deep sleep) |
| `wake <agent>` | wakes it |
| `restart <agent>` | starts it afresh with its saved settings |
| `usage` | your account's model calls and tokens, with Boss's own on a separate `Boss` line (`--agent <agent>` for one agent, `--days <n>`) |
| `delete <agent>` | deletes it with its files |
| `smoke` | a quick check that your key can run an agent: creates one, chats, reads logs, sleeps, wakes, reads usage and deletes it, and deletes it even after a failure or Ctrl-C; it uses a little Hopscotch credit (one small machine and one model reply). `--out <file>` saves a report of each step, with keys hidden |
| `slack` | the Slack workspaces where your account installed the shared @Hoppy app. To install the app, sign in to Hoppy as a workspace owner or admin and choose **Connect Slack** under **Settings > Channels**. `slack disconnect <team id> [revision]` revokes @Hoppy's access in that workspace. Pass the revision from `hoppy slack --json` to disconnect with a secrets-only key. Omitting it also requires read |
| `github connect`, `github list`, `github disconnect <id>` | connect the Hoppy GitHub App: `connect` opens Hoppy's Connectors page, where you press GitHub and install the App, and waits up to ten minutes (`--timeout`) for the new installation (`--no-open` skips opening the browser, `--timeout 0` skips waiting, and `--app-url` or `HOPPY_APP_URL` names Hoppy's address). It opens GitHub's install link when the Brain permits the key to start an install. `list` shows the installations Hoppies clone through; `disconnect` forgets one after asking (`--yes` skips it) |
| `channels kinds` | list the supported channel kinds and names |
| `channels <agent>`, `channels <agent> <kind>`, `channels <agent> <kind> senders` | list the agent's channel connections, show one channel's status (`telegram`, `slack`, `sms` or `email`), or list its allowed senders |
| `email show <agent>` | show the agent's mailbox address |
| `email connect <agent>` | create the agent's mailbox when email is available to the workspace |
| `email disconnect <agent> <address>` | disconnect the mailbox at the address you saw |
| `sms buy <agent>` | directs you to the Channels panel to buy a text number in the browser. Set `--app-url` or `HOPPY_APP_URL` for a link |
| `sms grant <agent> <number>` | Send a billed verification text. Requires a workspace owner or admin with the secrets scope. |
| `sms verify <agent> <number>` | Allow the number on this Hoppy. Reads the 6 digit code from stdin. |
| `sms revoke <agent> <number>` | Remove the number from this Hoppy and cancel any pending code. |
| `email grant <agent> <person id> <address>` | allow a workspace member to send work to the mailbox at that address |
| `email revoke <agent> <person id> <address>` | remove a sender grant for the mailbox at that address |
| `files ls`, `put`, `get`, `mkdir`, `mv`, `rm` | the agent's files under `/data`. `files put` checks each file and sends uploads up to 100 MB |
| `files all` | files recorded in chats and runs across the account |
| `picture put <agent> <file>`, `picture get <agent> <id> [file]` | upload a picture of up to 8,000,000 bytes for a chat message, and download the saved picture of a message |
| `env ls`, `set`, `rm` | the agent's settings; `env set` reads the value from stdin so it never sits in your shell history (`--secret` to keep it secret) |
| `skills library`, `list`, `add`, `remove` | list built-in or installed skills (the hosted service returns an empty built-in list), or change an agent's skills. Run `hoppy skills add <agent> support.md < support.md` to save Markdown. |
| `tools list <agent>`, `tools off <agent> [<tool> ...]` | list tools or replace the disabled list. Give no tool names to clear it. |
| `steps <agent>` | the tools its model called |
| `conversations ls`, `read`, `done`, `rm` | list conversations, mark one read or done, or delete one. Use `done <agent> <id> on` or `off` to set or clear the mark. `conversations ls <agent> --order newest` sorts all conversations by recency |
| `conversations show <agent> <id> [--limit N]` | show the newest saved messages oldest first, with the source and author name when supplied. Read up to 2000 messages with `--limit`, or use `--json` for the conversation detail |
| `conversations rename <agent> <id> <title>` | rename one conversation. MCP uses `rename_conversation`. |
| `conversations pin <agent> <id>` | pin one conversation. MCP uses `pin_conversation` with `pinned: true`. |
| `conversations unpin <agent> <id>` | clear the pin on one conversation. MCP uses `pin_conversation` with `pinned: false`. |
| `failed-messages` | the Hoppies where your own messages of the last 7 days failed or were stopped, with a fixed line for each. `--limit N` sets how many |
| `team-thread` | what your Hoppies said to each other with `message_agent`, newest first: who to whom, status and text. `--agent ID` keeps one Hoppy's messages |
| `groups ls`, `show`, `create`, `add`, `remove` | read or manage group chats when the service has enabled them |
| `waiting-questions` | List live questions, their IDs and links to Hoppy. Expired questions leave the list. |
| `answer <agent> <message>` | Directs you to Hoppy to answer a live question. |
| `search <words...>` | finds words in your account's messages, newest first |
| `webhook list`, `show`, `test`, `deliveries`, `rm` | your workspace webhooks, a test event and how deliveries went. List and show give the receiver origin in `url`. `rm` asks first (`--yes` for scripts) |
| `webhook create <url> --out <file>` | sends your workspace events to an HTTPS address. The output gives the receiver origin in `url`. The signing secret goes to the new file (mode 600) |
| `key list`, `revoke` | your API keys by name and id; `revoke` takes an id or exact name and asks first (`--yes` for scripts) |
| `key create <name> --out <file>` | makes an API key and saves it to the new file (mode 600), never printed. `--scope` is read, agents, secrets or customers; the keys scope is made in Hoppy only |
| `ask <words...>` | asks Boss, your account's guide, about your Hoppies; prints Boss's words and what each Hoppy is doing |
| `result "<goal>"` | start a one-time web task (`--input`, `--check <rules>`, `--returns csv`); `--wait` waits for its end |
| `result get <id>` (or `show`) | read a result. Use `--wait` to wait for it and `--out <dir>` to save its files |
| `result ls` (or `list`) | list results, newest first. Use `--limit <n>` |
| `result cancel <id>` | stop a result |
| `result rm <id>` (or `delete`) | delete a result and its files |
| `result file <id> <path> [file]` | download the file at the path shown by `result get`. Use `-` for stdout without `--json` |
| `task assign <agent> <goal>` | hands it a whole task in a new conversation (`--repo`, `--workdir`, `--file`, `--check`, `--returns`, `--token-cap`, `--push`, `--branch hoppy/<name>`) |
| `task result <task>` | where a task stands: done or failed, the check's result and the tokens used |
| `task wait <task>...` | waits until the tasks end, then prints each result |
| `task pull <task>` | fetches a task's `hoppy/` branch into your clone for review, without checking it out |
| `fleet run`, `list`, `clean` | one capped agent per task from a spec file, then collect the results and delete the agents |
| `pool fill`, `list`, `drain` | ready agents prepared from a template, for tasks that should start fast |
| `shares <agent>` | the agent's live share links, without their URLs |
| `unshare <agent> <share>` | revokes one of them |
| `app ls`, `app search <words...>` | lists apps or finds them by name or slug. Shows how each app connects and when the catalogue was read. Use `--limit <n>` and `--after <slug>` to page. |
| `app show <slug>` | shows how one app connects and the tools it offers |
| `app connect <slug> [<agent>]` | connects a ready app, prints a link for provider sign-in, or exits 1 when the app is coming soon. Give a Hoppy to grant it the account. Also available as the `connect_app` MCP tool. |
| `trigger list <agent>` | lists the agent’s triggers and when they were added |
| `trigger webhook add <agent>` | add a webhook trigger and show its URL once on terminal stdout |
| `trigger webhook rotate <agent> <trigger>` | disable the old URL and show the new one once on terminal stdout |
| `trigger webhook remove <agent> <trigger>` | remove a webhook trigger by ID |
| `schedule add <agent> --cron <expression> --prompt <text>` | add a schedule in `--timezone <zone>` (UTC by default). Scheduled runs use credit |
| `schedule list <agent>` | list timed schedules |
| `schedule remove <agent> <trigger>` | remove a schedule by trigger ID |
| `schedule edit <agent> <trigger>` | change a repeat with `--cron <expression>` or `--prompt <text>` and show its next run |
| `runs` | workspace schedules and recent runs; use `--limit` and `--cursor` to page |
| `workflow templates`, `ls`, `new`, `show`, `rename`, `owner`, `setup`, `rm` | choose a template, make or manage a workflow, or remove it with its files and runs |
| `workflow build`, `apply`, `discard`, `undo` | ask the builder for a change and decide what goes into the draft |
| `workflow sample add`, `sample rm`, `test`, `save`, `versions`, `restore` | set test files, test and save a draft, or restore a saved version to the draft |
| `workflow pull`, `push`, `inputs` | edit the draft locally or give it named inputs |
| `workflow put`, `run`, `runs`, `cancel`, `get` | upload files, start or stop a run, or download what it made. Use `--wait` to follow a run to the end. |
| `workflow folder set`, `folder ls`, `folder get`, `folder rm` | choose the workflow's lasting folder and manage its files |
| `workflow budget`, `estimate` | set limits and estimate a run's token and time use |
| `workflow schedule`, `schedule show`, `schedule next`, `schedule pause`, `schedule resume`, `schedule rm`, `pending` | manage scheduled runs and read changes waiting for a member in Hoppy |
| `workflow run show <workflow> <run>` | a run, its inputs, usage, charge status and trail. Charge not shown to API keys. Monthly totals are in Hoppy, Billing. |
| `workflow show <workflow> --runs active --json` | a workflow with up to 100 queued or running records and `moreActive` to say whether more are active |
| `mcp` | serves these as tools for a coding tool such as Claude Code, Codex or OpenCode. `find_api` and `call_api` reach API routes with no tool of their own, within your key's scope. They leave out sign-in, confirmations, file transfers, env values, machine commands, routes not built yet, and routes that carry a key, secret, ticket or private link |
| `agent list`, `send`, `check` | run inside a hosted agent with its own credential. List other agents in its workspace and check a message by ID. Use `--wait` with `check` to wait up to 50 seconds. On the hosted service, send with the agent's `message_agent` tool. The CLI cannot parse the service's `sent` receipt. |
| `usage compute`, `usage traffic` | awake and light sleep time, or outbound bytes, where the service offers them |
| `builds`, `builds show <id>` | list builds or read one build's status where the service offers it |
| `app status`, `app accounts` | app availability and the workspace's connected app accounts |
| `credit`, `credit agents` | workspace credit and charges by agent, in the exact amounts the service gives. If a member session is required, open Hoppy and sign in |
| `build` | starts a build on a host that serves builds. Use `--repo <url>` or `--upload <id>`, and `--name <name>` to create an agent or `--agent <id>` to redeploy one. |
| `upload <file>` | uploads a local ZIP, tar or tar.gz up to 200 MB on a host that serves build uploads. |
| `app disconnect <account>` | disconnect the app account from every agent, after asking. Pass `--yes` to confirm in a script. |
| `customers ls`, `show <id>`, `set <id>`, `rm <id>`, `suspend <id>`, `resume <id>`, `token <id>` | your app's customers (end users): list or read them, create or change one (`--name`, `--token-cap`), delete, suspend or resume one, or mint a short-lived browser token (`--scope`, `--ttl`). These need the `customers` scope. `rm`, `suspend` and `resume` ask first, naming the customer; pass `--yes` in a script. The token prints alone on stdout, and every other output hides it. |

Agent webhook add and rotate show the private URL once on terminal stdout without `--json`. Save it when it appears. For agent triggers, MCP offers `list_triggers`, `create_trigger` with `type: "cron"`, and `delete_trigger`.

A workspace webhook origin includes the scheme, host and any non-default port. MCP workspace webhook reads give the hostname and any non-default port in `host`. CLI and MCP connector results, including `call_api` results, show documented fields and hide credentials. App and GitHub connect commands and tools give the full provider sign-in link when one is issued. Use Connectors in Hoppy to connect an app and let it make changes.

When a message is waiting, use `hoppy waiting-questions` to find its agent and message IDs. Use `hoppy answer <agent> <message>` to get the conversation link. Use `hoppy answer <agent ID> <message ID> --question <ID> --typed` to send text from a hidden prompt or stdin. This requires a member session. Use Hoppy for permission requests. Open the link in Hoppy to review and answer the live question.

If a question expires and ends the message, `status`, `attach` and the MCP tools `chat` and `check_message` say "The question expired, so nothing was done." JSON includes `reason: "question_expired"` and the sender's `conversationId` when the Brain supplies it. If you sent the message, open its chat in Hoppy and choose **Ask again**.

Check an agent's work before you trust it. Its check ran on its own computer, where it can change the tests. Review its changes with `git diff` without checking them out, and run its tests only in a throwaway copy with no secrets in it. A push to a `hoppy/` branch runs the repository's `on: push` GitHub Actions workflows with the repository's secrets, so ask for a push only on a repository whose workflows you would let the agent's code run.

Exit codes are 0 for success, 1 for a refusal or failed message, 2 for wrong usage or setup, 3 for connection or wait timeout, 4 for no capacity, and 130 for Ctrl-C.

## Buying credit

The credit commands ask for member sign-in in the terminal when buying credit is available. Use `--email` to supply the address and `--workspace` to pick a workspace. Hopscotch permits owners and admins. The command retires its short-lived pass when it finishes.

Use `hoppy credit terms` to see the current offers and whether cancellation acknowledgement is required. If you accept those terms, pass `--acknowledge-cancellation-right` with `hoppy credit buy --amount 12.30`. Open the printed link to pay on Stripe. `--app-url` selects an allowed Hoppy return origin.

## Teams

Run `hoppy team list <hoppy>` to see helpers and available harnesses. Session details can include status and start and status times. Start a helper with `hoppy team start <hoppy> Codex`. If the Hoppy's team setup picks the harness, use `hoppy team start <hoppy> --role <role>`. With a role, you can set `--folder <path>` under `/data` or name a starter chat with `--starter <chatId>`. Use the session's chat ID for `send`, `messages`, `screen` and `stop`. `hoppy team messages <hoppy>` with no chat ID reads every helper's recent messages, one block per helper (`--limit <n>` keeps the newest n of each; `--json` is keyed by chat ID).

The roster needs `read` scope. Without preview access, the Brain omits the latest message. Reading messages or the screen, starting a helper and sending a message require `agents` scope and `secrets` scope if the Hoppy holds secret settings. Stopping a helper requires `agents`. The returned preview still depends on access.

When a team read says asleep and the Hoppy reports `paused`, the CLI requests one wake and retries the read. Use `--no-wake` with `list`, `messages` or `screen` to leave it asleep. A list can include stopped helpers. MCP team reads leave a sleeping Hoppy asleep.

The board tools are `list_board_tasks`, `create_board_task`, `update_board_task` and `delete_board_task`. Recording a task starts no work.

The MCP tools are `team_list`, `team_start`, `team_send`, `team_messages`, `team_wait`, `team_screen` and `team_stop`. Give the Hoppy's exact name or ID as `agent`. To wait for a reply, pass the `at` from `team_send` as `after` to `team_wait`.

Use MCP's `list_approval_rules` and `get_approval_policy` to read a Hoppy's approvals and mode. With a signed-in member session, use `delete_approval_rule` with a `tool_key` from the list, or `set_approval_policy` with `mode: ask`. To set Auto or Bypass, run `hoppy approval-policy` in your own terminal and answer the prompt. Bypass also requires `--confirm-bypass`.

## Channel reads

Channel MCP tools are `list_channel_kinds`, `list_agent_channels` and `get_agent_channel`. Give the Hoppy's exact name or ID as `agent` for the last two, and the channel `kind` for `get_agent_channel`. Buy text numbers in Hoppy's Channels panel.

## Your key

`hoppy login` saves a key in `~/.config/hoppy/key` (under `XDG_CONFIG_HOME` when it is set), a file only you can read, with the address of the service it belongs to on the line after it. The key lasts 90 days. Your role determines its scopes. hoppy never prints it, and takes any key out of everything it prints, apart from files fetched with `files get`, which are saved exactly as they are. Hoppy reads the key from `--key-file <path>`, then checks `HOPPY_KEY` and `HOPPY_KEY_FILE` before using the default file.

Run `hoppy logout` to revoke the saved key on the service that issued it and then delete the local key file. If the service cannot confirm the revocation, the file stays and the command says so. If logout returns `key_maker_unknown`, ask a workspace admin to revoke the key in Settings, Keys, or through `/v1/keys/maker-unknown`. If you no longer have that computer, or the file is gone, revoke the key in Hoppy, under Settings, Signed-in terminals, which lists every key your sign-ins made.

## Which service it talks to

Hoppy uses `https://agents-brain-dev.hopscotchlabs.ai` by default. Set `--url` or `HOPPY_URL` to use a different service. Hoppy sends keys only over HTTPS or to a local loopback address. A saved key can go only to the service that issued it.

## License

Proprietary, see [LICENSE](LICENSE): you may install and run hoppy to use Hopscotch, but copying it or reusing its code is not allowed.
