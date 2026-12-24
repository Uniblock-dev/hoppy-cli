import { existsSync } from 'node:fs';
import { helpLine } from './operations.js';
import { RESULT_HELP, WORKFLOW_HELP } from './workflow.js';

// Published builds omit the Boss chat and its help.
const BOSS_HELP = existsSync(new URL('./boss/', import.meta.url)) ? `  boss [--email <address>]       chat with Boss at a terminal (dev). Allow or Deny cards by keyboard.
                                 Without --email, uses a saved key with a verified current grant
                                 for the requested workspace, or asks for an emailed code.
                                 --workspace <id> picks the workspace.
                                 It always asks before changes: Auto and Bypass are set in Hoppy on the web.
                                 Type /help in the chat for its commands and card keys.
                                 Each ask sends your computer's time zone. Saved chats and approved keys can show live tool steps.
  boss --script <file>           run messages as a dev test account without a terminal.
                                 It allows readable, open cards unless told to deny them.
                                 A card that asks for a name needs an allow-named line.
                                 With --email, --workspace <id> picks the workspace.
                                 Both boss commands run without --json or --debug.
` : '';

export const helpText = (defaultUrl        ) => `hoppy: run and manage hosted agents from a terminal.

Usage: hoppy <command> [arguments] [--json] [--debug]

Commands:
  login                          sign this terminal in: opens Hoppy in the browser to approve
                                 it (--no-browser shows a code to type instead), then keeps the
                                 key in the key file (--force to replace a key already there,
                                 then tries to revoke the previous key)
  login --email <address>        sign in with a code Hopscotch emails you, typed here; no browser
                                 (--workspace <id> picks the workspace; --send-only only sends
                                 the code, and a later login --email reads it from stdin)
  credit terms                    show preset credit offers and the minimum for your workspace
  credit buy --amount <dollars>  print the hosted Checkout link for a preset or custom amount
  credit status <session>        read the payment status for a Checkout session
                                 purchase commands sign in as a member
                                 pass --acknowledge-cancellation-right to buy if required
  logout                         revoke the key on the brain it came from and remove the key file
  whoami                         show the workspace, role and scopes of the active sign-in
  presence                       each member's set status
  presence set <active|away> [text]  set your status and optional line
  telemetry show [<agent>]       read telemetry settings for the account or an agent
  telemetry set <on|off> [<agent>]  set telemetry for the account or an agent
  telemetry set inherit <agent>  let the agent follow the account setting
  telemetry changes              list changes to telemetry settings
  viewer-chats show              read whether viewers may read chat text
  slack                          the account's Slack workspaces with the @Hoppy app
  slack disconnect <team id> [revision]   revoke @Hoppy's token in that workspace and forget it
  github list                    the GitHub App installations Hoppies can clone through
  github connect                 open Hoppy's Connectors page (not with --no-open) to install the
                                 App, then wait up to --timeout seconds (600; 0 does not wait) for
                                 the new installation; GitHub's install link once a key may start;
                                 --app-url <url> (or HOPPY_APP_URL) is Hoppy's address
  github disconnect <id>         forget an installation; asks first unless --yes
  channels kinds                list supported channel kinds and names
  channels <agent>               list the agent's channel connections
  channels <agent> <kind>        show one channel's status (such as slack, sms or email)
  channels <agent> <kind> senders  list allowed senders (secrets scope)
  email show <agent>             show the agent's email address
  email connect <agent>          make the agent's email address
  email disconnect <agent> <address>  disconnect the address you saw
  sms buy <agent>                get the Hoppy link for buying a text number
  sms grant <agent> <number>     send a code to the phone number
  sms verify <agent> <number>    allow the sender using the 6 digit code from stdin
  sms revoke <agent> <number>    remove a text sender
  email grant <agent> <person id> <address>   allow a member to email the agent
  email revoke <agent> <person id> <address>  remove a member's email sender grant
  list, ls                       the account's agents
  get <agent>                    show one agent by id or exact name
  rename <hoppy> <new name>        rename a Hoppy
  look <hoppy>                   show the look, or set --set <JSON> or --clear (same people as rename)
  sleep-settings <agent>         show sleep settings, or set --crew-awake-limit <seconds>
  approval-rules ls <agent>      list standing approvals
  approval-rules rm <agent> <tool key>  remove a standing approval (member session)
  approval-policy <agent>        show the approval mode, or set --mode ask, auto or bypass
                                 Changes require a member session. Confirm Auto or Bypass in your
                                 own terminal. Bypass allows every tool permission in member chats
                                 and also needs --confirm-bypass.
  list-harnesses                 list harnesses and show their defaults with --json
  list-models                    list models and show supported formats with --json
  create --harness <id>          make an agent (--name, --model, --token-cap).
                                 Use --image <image> in place of --harness.
  create --template <file>       make an agent from a reusable JSON file
                                 Set --instructions, --cpus, --memory-mb, --disk-mb,
                                 --light-sleep-seconds and --deep-sleep-seconds.
                                 Flags override the template.
                                 Leaving instructions blank or out gives a new Hoppy editable defaults.
  chat <agent> <message>         send a message and print the reply as it comes, with a
                                 line per tool step; Ctrl-C stops watching and leaves it
                                 running (--timeout <seconds>, --thinking, --conversation <id>)
                                 Use --message-id to reuse a message ID.
  chat <agent>                   at a terminal, a session: each line typed is sent in one
                                 conversation; /new, /resume, /status, /cancel, /exit or Ctrl-D
  team board list                list workspace tasks without waking a Hoppy
  team board create <agentId> <title>  record a task without starting work
  team board update <taskId> <todo|doing|done>  set the task status
  team board delete <taskId> --force  delete a task permanently
  team list <hoppy>              list helpers and available harnesses
                                 show start and status times when available
                                 show starters, folders, models, latest messages and harness counts
  team start <hoppy> [harness]   start a helper session by harness or --role <role>
                                 (--folder <path> and --starter <chatId> with a role)
                                 up to 3 helpers can run at once
  team send <hoppy> <chatId> <text>  send and show the message with its sender and time
  team messages <hoppy> [chatId] read recent helper messages; no chat ID reads every helper (--limit per helper)
  team screen <hoppy> <chatId>   read a helper screen snapshot and its capture time
                                 team list, messages and screen try to wake a Hoppy in light
                                 sleep before retrying. Use --no-wake to skip that retry.
  team stop <hoppy> <chatId>     stop a helper session and show its details and latest message
  attach <agent> <message id>    watch a message through questions until the reply ends
                                 (--stop-at-question to exit at the first pending question,
                                 --after <cursor> to continue an earlier watch)
  status <agent> <message id>    where a message stands: running, waiting, done or failed
                                 If you sent it, ask again in Hoppy after a question expires.
  answer <agent> <message id>    link to the question in Hoppy when the app address is known.
                                 Otherwise, open your Hoppy app. Use a member session for typed answers.
    --question <id> --typed      read a hidden answer from the terminal or stdin
  cancel <agent> <message id>    stop a running message; it then ends failed, cancelled
  resume <agent> <message id>    finish the newest stopped reply, or queue an inbox retry
  logs <agent>                   the agent's last lines of output; -f (--follow) keeps
                                 printing new ones until Ctrl-C. A follow stops at 15
                                 minutes. Run it again to keep following
  sleep <agent>                  put it to sleep (--deep for deep sleep)
  wake <agent>                   wake it
  restart <agent>                start it afresh with its saved settings
  usage                          the account's model calls, Boss's on their own line (--days <n>, --agent <id>, --today)
  usage zone                     the time zone that --today counts in (an admin saves it in Settings)
  delete <agent>                 delete it with its files
  smoke                          create, chat, logs, sleep, wake, usage and delete one new agent, then
                                 delete every agent the run made; it uses a little Hopscotch credit (one small machine and one model reply) (--message, --harness, --out <report.json>, --timeout <s>)
                                 A reply that arrives in the last moment before the timeout may be reported as a timeout.
${helpLine('files all')}
${helpLine('files ls')}
  files put <agent> <file> [path]  upload up to 100 MB per file to /data/<file name> by default
                                 (- reads stdin, and stdin needs a destination)
  files get <agent> <path> [file] [--file-ref <ref>]  download a file
                                 (- writes stdout without --json). Use --force to replace a file.
  picture put <agent> <file>     upload a picture of up to 8,000,000 bytes for a chat message
  picture get <agent> <id> [file]  download a picture of a chat message (- writes stdout without --json)
${helpLine('files mkdir')}
${helpLine('files mv')}
${helpLine('files rm')}
  env ls <agent>                 its settings; a secret one's value is never shown
  env set <agent> <NAME>         set one, the value read from stdin and never printed
                                 Use --secret to store a secret. Use --apply to restart when idle.
                                 Commands in the Hoppy's machine can read the secrets and model key held there.
  env rm <agent> <NAME>          remove one
  skills library                 list built-in skills
  skills list <agent>            list installed skills
  skills add <agent> <name>      save or replace a .md skill, reading Markdown from stdin
  skills remove <agent> <name>   remove a skill
                                 add --apply to either write to restart the agent once it is idle
  tools list <agent>              list the agent's tools and which are off
  tools off <agent> [<tool> ...]   replace the disabled list, or clear it with no tool names
  trace <link>                   read a dev fixture trace with HOPPY_TRACE_GRANT
  steps <agent>                  the tools its model called (--message <id> for one message)
  conversations ls <agent>       its conversations, pinned first, then newest
                                 --order newest sorts all conversations by recency
  conversations show <agent> <id> [--limit N]  show saved messages oldest first (500 by default, up to 2000)
  conversations read <agent> <id>  mark one read for you
  conversations rm <agent> <id>  delete one with its messages
  conversations done <agent> <id> on|off  mark done or clear the mark
  conversations rename <agent> <id> <title>  rename one conversation
  conversations pin <agent> <id>    pin one conversation
  conversations unpin <agent> <id>  unpin one conversation
  feedback <agent> <message>     show your thumbs on a finished reply
  feedback <agent> <message> up|down [--reason <why> ...]
                                 give thumbs up or down. Down takes up to 3 reasons:
                                 wrong_answer, incomplete, off_topic, ignored_instructions,
                                 unsafe, hard_to_read, too_slow, other
  feedback <agent> <message> --clear  take your thumbs back
  groups ls                      list group chats
  groups show <group>            read its roster and history (--limit, --cursor)
  groups create <id> <id> <id>   create with 3 to 8 Hoppy IDs (--name)
  groups add <group> <agent>     add or bring back a Hoppy
  groups remove <group> <agent>  remove a Hoppy from the roster
  groups rm <group>              delete a group chat
  search <words...>              find words in the account's messages
  activity seen [--cursor CURSOR]  list your Activity seen marks
  activity mark <item ID>        mark one Activity item seen for you
  waiting-questions [--agent ID --conversation ID] [--limit N] [--cursor CURSOR]  list live questions, IDs and Hoppy links
                                 --agent with --conversation keeps one chat
                                 Expired questions leave the list.
  failed-messages [--limit N]    the Hoppies where your own messages of the last 7 days failed or were stopped
  team-thread [--agent ID] [--limit N] [--cursor CURSOR]  what Hoppies said to each other, newest first
${BOSS_HELP}  ask <words...>                 ask Boss a question and show its reply
                                 --timezone sends a named time zone for schedules
  shares <agent>                 its share links not yet expired, without their URLs
  unshare <agent> <share>        revoke a share link, by its id or the end of its URL
  app ls                         list apps and how they connect
  app search <words...>          find apps by name or slug and show how they connect
                                 (--limit <n>, --after <slug> for the next page)
  app show <slug>                show how one app connects and list its tools
  app connect <slug> [<agent>]   connect an app or print a sign-in link. Give a Hoppy
                                 by name or id to grant it the account.
  trigger list <agent>          list triggers and when they were added
  trigger webhook add <agent>   add a webhook trigger
  trigger webhook rotate <agent> <trigger>
                                rotate the secret and disable the old URL
  trigger webhook remove <agent> <trigger>
                                remove a webhook trigger by ID
                                Add and rotate show the URL once on terminal stdout.
  schedule add <agent> --cron CRON --prompt TEXT [--timezone ZONE]
                                add a schedule in UTC by default. Runs use credit.
  schedule list <agent>         list timed schedules
  schedule remove <agent> <trigger>
                                remove a schedule by trigger ID
  schedule edit AGENT TRIGGER [--cron CRON] [--prompt TEXT]
                                change a repeat and show its next run
  runs [--limit N] [--cursor ID]  workspace schedules and recent runs
  webhook list                  the workspace's webhooks and how their last delivery went
  webhook show <id>             one webhook and its last delivery
  webhook create <url> --out <file>  send events to an https address; the signing secret is
                                saved to the new file (mode 600) and never printed
                                (--event <type>, repeat it; --description <text>)
  webhook test <id>             have Hoppy send it a test event
  webhook deliveries <id>       its recent deliveries and their answers
  webhook rm <id>               stop sending it events (asks first; --yes for scripts)
  key list                      the workspace's API keys, by name and id
  key create <name> --out <file>  make an API key and save it to the new file (mode 600),
                                never printed (--scope read|agents|secrets|customers, repeat
                                it; --days <n> until it expires). The keys scope is made in Hoppy only.
  key revoke <id or name>       revoke a key; anything using it stops working (asks first; --yes)
${WORKFLOW_HELP}${RESULT_HELP}  task assign <agent> <goal>     hand it a whole task in one message, in a new conversation:
                                 --repo (cloned into --workdir when missing), --file (a path
                                 to read first; repeat it), --check (a command run once in
                                 the workdir after it ends), --returns, --check-seconds, --token-cap,
                                 --push (commit and push to a new hoppy/ branch; needs
                                 --repo) or --branch hoppy/<name>
  task result <task>             where the task stands: done or failed, the check's exit code
                                 and output (it ran on the agent's computer), tokens used
  task wait <task>...            wait for all tasks (--until any for the first one), then
                                 print their latest results. --timeout stops the wait only.
  task pull <task>               fetch the task's hoppy/ branch into origin/hoppy/... of the
                                 clone you are in, for review; never checks it out or runs it
  fleet run <spec.json>          create a capped agent per task, wait, collect and delete
                                 Use --keep to keep agents or --pool <name> to borrow ready agents.
  fleet list                    show local runs and their saved results
  fleet clean [run]             finish cleanup after a crash; no run cleans unfinished runs
  pool fill <name> --template <file>  prepare checked clones in deep sleep (--size defaults to 2)
  pool list                     show local pools, dirty agents and measured wake times
  pool drain <name>              delete free pool agents; leave busy and dirty agents alone
  task assign --pool <name> <goal>  claim and reset one ready clone for the task
  mcp                            serve these as MCP tools on stdin and stdout, for a
                                 coding tool such as Claude Code or Codex
                                 Agent triggers: list_triggers, create_trigger, delete_trigger
                                 (list_harnesses, list_models and create_agent set up agents;
                                 find_api and call_api reach routes with no tool of their own)
  agent list                     inside a hosted agent: the other agents in its workspace
  agent send <to> <message>      inside a hosted agent: message another agent in its workspace and
                                 wait for its reply (--wait <seconds>, 0 to 50, the brain's 30
                                 unless given); past the wait it prints a message id to check
  agent check <message id>       inside a hosted agent: that message's reply, failure or still
                                 working (--wait <seconds>)
  app status                     check whether app connections are available
  app accounts                   list connected app accounts
  credit                         read workspace credit and monthly spend (Hoppy sign-in)
  credit agents                  read this month's charges by agent (Hoppy sign-in)
  usage compute [--days <n>] [--agent <agent>]  read computer use when the service provides it
  usage traffic [--month <YYYY-MM>] [--agent <agent>]  read outbound traffic when the service provides it
  builds [--agent <agent>]       list build records when the service provides them
  builds show <build id>         read the status and details of a build
  customers ls                   your app's customers (end users), each with their tokens this month
  customers show <id>            one customer by your own id for them
  customers set <id>             create or update one (--name <text>, '' clears it;
                                 --token-cap <tokens a month>, or none)
  customers rm <id>              delete one with their agents and files; asks first unless --yes
  customers suspend <id>         stop their agents and tokens until resumed; asks first unless --yes
  customers resume <id>          let them in again; asks first unless --yes
  customers token <id>           print a short-lived token for the customer's browser, and nothing
                                 else on stdout (--scope chat, console, logs or files, repeat it;
                                 --ttl <seconds>, 30 to 3600, 900 by default)
  build                          start a build when the service provides it
                                 use --repo <url> or --upload <id>
                                 give --name <name> to create or --agent <id> to redeploy
                                 with --repo, you can also give --ref <ref> and --dir <folder>
  upload <file>                  send one local ZIP, tar or tar.gz up to 200 MB
  app disconnect <account>       disconnect the app account from every agent after asking
                                 (--yes confirms in a script)
  help [<command>]               show the command list or usage for one command

Options:
  --version     print the package version
  -h, --help    show help for the given command, or list all commands
  --json        print JSON on stdout. Chat, attach, resume and logs --follow can stream
                JSON lines. Fleet run always prints JSON lines.
  --debug       say each call and its answer on stderr (never the key)
  --url <url>   the brain (HOPPY_URL, default ${defaultUrl}); https only, apart from this machine
  --key-file <path>  the file holding the key (default ~/.config/hoppy/key, mode 600)

<agent> is an agent's id or its exact name.

The key comes from --key-file, HOPPY_KEY, HOPPY_KEY_FILE or ~/.config/hoppy/key, in that order.
When set, XDG_CONFIG_HOME replaces ~/.config. Keep the key private.
The agent commands run inside a hosted agent and use its own AGENT_API_URL and AGENT_TOKEN, never a key.
Exit codes: 0 done, 1 the brain refused or the message failed, 2 wrong usage or setup,
3 could not reach the brain or stopped waiting, 4 no capacity, 130 stopped with Ctrl-C.
`;

export function commandHelp(defaultUrl        , command         , subcommand         )         {
  const full = helpText(defaultUrl);
  if (!command) return full;
  const name = command === 'ls' ? 'list' : command;
  const usage = full.slice(full.indexOf('Commands:\n'), full.indexOf('\nOptions:\n')).split('\n')
    .filter(line => line.startsWith('  ') && line[2] !== ' ')
    .map(line => line.trim().split(/ {2,}/, 1)[0].replace(/^list, ls$/, 'list'));
  const forCommand = usage.filter(line => line === name || line.startsWith(`${name} `));
  const prefix = `${name} ${subcommand}`;
  const forSubcommand = subcommand ? forCommand.filter(line => line === prefix || line.startsWith(`${prefix} `)) : [];
  const matches = forSubcommand.length ? forSubcommand : forCommand;
  return matches.length ? matches.map(line => `Usage: hoppy ${line}\n`).join('') : full;
}
