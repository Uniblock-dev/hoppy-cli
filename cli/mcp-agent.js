import { agentPath } from '../typescript/src/index.js';
import { setToolsOffBody } from '../typescript/src/mcpschemas.js';
import { resolveAgent } from './names.js';
import { AGENT, OPERATIONS, OperationRefused, PATH } from './operations.js';
import { uploadTextBytes } from './uploadbytes.js';
import { assignTask, CHECK_SECONDS, CHECK_SECONDS_MAX, DEFAULT_TASK_TOKENS, taskTokenCap, WAIT_TASKS_MAX, REMOTE } from './task.js';
import { ArgError } from './errors.js';
import { toolSwitchesPage } from './words.js';
                                     
import { accountTodayText, agentTodayText } from './usage-today.js';

// Leave time for final reads before a client's 60-second deadline.
const TASK_WAIT = 45;
const TASK_WAIT_MAX = 3600;
const MAX_READ = 1024 * 1024;

const operationTools = ()         => OPERATIONS.map(({ tool: name, description, props, required, hideProvider, annotations, run }) => ({
  name, description, props, required, hideProvider, annotations,
  run: (host, a) => run(host, a).catch((e) => { throw e instanceof OperationRefused ? new ArgError(e.message) : e; }),
}));

export function agentRuntimeTools()         {
  return [
    {
      name: 'agent_logs',
      description: "The agent's last lines of output (stdout and stderr).",
      props: { agent: AGENT },
      required: ['agent'],
      run: async (host, a) => {
        const agentId = a.agent          ;
        const logs = await host.agents.logs(agentId);
        return { text: `${logs.stdout}${logs.stderr}` || '(no output yet)', value: { agentId, stdout: logs.stdout, stderr: logs.stderr } };
      },
    },
    {
      name: 'sleep_agent',
      description: 'Puts an agent to sleep: light by default (wakes fast), or deep. It wakes on its next message or with wake_agent.',
      props: { agent: AGENT, deep: { type: 'boolean', description: 'Deep sleep instead of light.' } },
      required: ['agent'],
      run: async (host, a) => {
        const agent = await host.agents.sleep(a.agent          , a.deep ? 'deep' : 'light');
        return { text: `${agent.id} is ${agent.state}`, value: agent };
      },
    },
    {
      name: 'wake_agent',
      description: 'Wakes a sleeping agent.',
      props: { agent: AGENT },
      required: ['agent'],
      run: async (host, a) => {
        const agent = await host.agents.wake(a.agent          );
        return { text: `${agent.id} is ${agent.state}`, value: agent };
      },
    },
    {
      name: 'agent_usage',
      description: "Model calls and tokens: the account's by day and by agent, or one agent's by model when agent is given. window today counts from the local midnight of the account's usage zone and names the zone.",
      props: {
        agent: { type: 'string', description: 'One agent id or its exact name; leave out for the whole account.' },
        days: { type: 'number', description: 'How many days back (default 30). Not with window.' },
        window: { type: 'string', enum: ['today'], description: "today: count from the local midnight of the account's usage zone, which the brain picks." },
      },
      required: [],
      run: async (host, a) => {
        const days = a.days                      ;
        const today = a.window === 'today';
        if (a.agent) {
          const agentId = a.agent          ;
          const u = await host.agents.usage(agentId, today ? { window: 'today' } : days ? { days } : {});
          if (today) return { text: agentTodayText(agentId, u), value: { agentId, ...u } };
          const models = u.models.map((m) => Object.entries(m).map(([k, v]) => `${k} ${v}`).join(', '));
          return { text: [`${agentId}, last ${u.days} days (${u.tokensAre}):`, ...(models.length ? models : ['no model calls'])].join('\n'), value: { agentId, ...u } };
        }
        const u = await host.usage(today ? undefined : days);
        if (today) return { text: accountTodayText(u), value: u                                       };
        const sum = (f                                                            ) => u.daily.reduce((s, d) => s + (d[f] ?? 0), 0);
        return {
          text: `Last ${u.days} days: ${sum('calls')} model calls, ${sum('failed')} failed, ${sum('prompt_tokens')} prompt and ${sum('completion_tokens')} completion tokens (${u.tokensAre}).`,
          value: u                                      ,
        };
      },
    },
    {
      name: 'account_usage_zone',
      description: "The time zone that Today usage counts in: UTC until an admin saves one in Settings. This tool only reads it.",
      props: {},
      required: [],
      run: async (host) => {
        const z = await host.account.usageZone();
        return { text: `Usage zone: ${z.usage_zone}.`, value: z                                       };
      },
    },
    ...operationTools(),
    {
      name: 'read_file',
      description: `Reads a text file from the agent's /data (UTF-8, at most ${MAX_READ / 1024} KB).`,
      props: { agent: AGENT, path: PATH('The path or display name'), fileRef: { type: 'string', description: 'A reference returned for a file with a scrubbed name.' } },
      required: ['agent', 'path'],
      run: async (host, a) => {
        const agentId = a.agent          ;
        const fileRef = a.fileRef                      ;
        const path = fileRef === undefined ? agentPath(a.path          ) : a.path          ;
        const view = await host.files.get(agentId, path, { fileRef, preview: true });
        if (view.kind === 'folder') throw new ArgError(`${path} is a folder, not a file; list it with list_files`);
        const { bytes } = view;
        if (bytes.length > MAX_READ) throw new ArgError(`${path} is ${bytes.length} bytes, more than read_file gives (${MAX_READ}); fetch it with hoppy files get`);
        let content        ;
        try {
          content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
          throw new ArgError(`${path} is not text (not UTF-8); fetch it with hoppy files get`);
        }
        return { text: `${path} (${bytes.length} bytes):\n${content}`, value: { agentId, path, size: bytes.length, content } };
      },
    },
    {
      name: 'write_file',
      resolvesUploadTarget: true,
      description: "Writes UTF-8 text under the agent's /data, making folders as needed and replacing an existing file on success. The file limit is 100 MB. A size refusal leaves the existing file unchanged.",
      props: { agent: AGENT, path: PATH('The file'), content: { type: 'string', description: 'The text to write (UTF-8).' } },
      required: ['agent', 'path', 'content'],
      run: async (host, a) => {
        const path = agentPath(a.path          );
        const bytes = uploadTextBytes(a.content          );
        const agentId = await resolveAgent(host, a.agent          );
        const r = await host.files.write(agentId, path, bytes);
        const size = r?.size ?? bytes.length;
        return { text: `Wrote ${size} bytes to ${r?.path ?? path} on agent ${agentId}.`, value: { agentId, path: r?.path ?? path, size } };
      },
    },
    {
      name: 'get_tools',
      description: 'List the tools seen or called by the agent model and which are off.',
      props: { agent: AGENT },
      required: ['agent'],
      run: async (host, a) => toolSwitchesPage(await host.tools.list(a.agent          )),
    },
    {
      name: 'set_tools_off',
      description: 'Replace the whole disabled list for an agent. Use an empty list to clear it.',
      props: { agent: AGENT, ...setToolsOffBody.properties },
      required: ['agent', ...setToolsOffBody.required],
      run: async (host, a) => toolSwitchesPage(await host.tools.setOff(a.agent          , a.off            )),
    },
    {
      name: 'agent_steps',
      description: "The tools the agent's model called: the latest, newest first, or one message's, oldest first, with message_id.",
      props: { agent: AGENT, message_id: { type: 'string', description: 'One message id, as chat returned it.' } },
      required: ['agent'],
      run: async (host, a) => {
        const agentId = a.agent          ;
        const messageId = (a.message_id                      ) ?? null;
        const steps = await host.agents.steps(agentId, messageId ?? undefined);
        return { text: steps.length ? steps.map((x) => `${x.at}  ${x.tool}  ${x.detail}`).join('\n') : 'No steps.', value: { agentId, messageId, steps } };
      },
    },
  ];
}

export function taskTools(pollMs        )         {
  return [
    {
      name: 'run_fleet',
      description: 'Runs 1 to 50 capped tasks: creates agents in one batch from a template, or borrows ready agents when pool is given. Returns task ids; call wait to collect every result and delete created agents unless keep is true. Pool agents are always retained. A timed-out wait leaves tasks running. Closing this session cleans its unfinished fleets unless keep. Use hoppy fleet list and hoppy fleet clean after a crash.',
      props: {
        pool: { type: 'string', description: 'Borrow ready agents from this local pool instead of creating agents. Cleanup never deletes borrowed agents; results count only each task, with unattributed calls separate.' },
        template: { type: 'object', description: 'Shared harness (or image), model, instructions and task defaults: repo, workdir, files, check, check_seconds, returns, token_cap and push.' },
        tasks: { type: 'array', items: { type: 'object' }, description: '1 to 50 task objects, each with goal and optional task defaults to override the template. Each gets its own token_cap, default 1,000,000.' },
        keep: { type: 'boolean', description: 'Keep the agents after completion or when this session closes. Explicit hoppy fleet clean <run> still deletes them.' },
      },
      required: ['tasks'],
      run: async (_host, a, ctx) => {
        const run = await ctx.fleets.start(a, ctx.signal);
        return { text: `Fleet ${run.run}: ${run.tasks.length} tasks. Call wait with its task ids to collect results and finish cleanup. ${run.pool ? 'Pool agents will be retained.' : run.keep ? 'Agents will be kept.' : 'Agents will be deleted after results are collected.'}`, value: run };
      },
    },
    {
      name: 'assign_task',
      description: `Hands an agent a whole task in one call and returns its task id at once. The agent gets one fixed message in a new conversation: the goal, the folder to work in, the files to read first, how the work will be checked and what to send back. With repo, the repository is cloned into workdir first when it is not there yet. With push (or a branch), the agent is asked to commit and push its work to a hoppy/ branch, and the result reads that branch on GitHub with this computer's own git. Refused, with nothing sent, when the agent is already answering a message or a field holds anything shaped like a key. Wait for its end with wait, or read where it stands with task_result.`,
      props: {
        agent: AGENT,
        pool: { type: 'string', description: 'A local ready pool, instead of agent. Claims one free agent, skips outside chats, replaces changed git configuration or hooks, and resets its clone and harness memory before the task. Repo and workdir default to the pool and cannot differ.' },
        goal: { type: 'string', description: 'What the agent should do, as you would brief a capable colleague who cannot see this conversation.' },
        repo: { type: 'string', description: 'A git repository to work in: an https address, or owner/name on GitHub. Cloned into workdir when missing; a private one needs git access for the agent.' },
        workdir: { type: 'string', description: 'The folder on the agent to work and check in (default /data/workspace/<repo name>, or /data/workspace).' },
        files: { type: 'array', items: { type: 'string' }, description: 'Paths the agent should read first. hoppy names them; it does not send their contents.' },
        check: { type: 'string', description: 'A shell command that checks the work, such as pnpm test. hoppy runs it once in workdir after the message ends; done needs it to exit 0.' },
        returns: { type: 'string', description: 'What the reply should hold, such as the new line or a summary of the change.' },
        check_seconds: { type: 'number', description: `How long the check may run, 1 to ${CHECK_SECONDS_MAX} seconds (default ${CHECK_SECONDS}); past it, the check is stopped and the task fails check_timed_out.` },
        token_cap: { type: 'number', description: `The task's token cap, a whole number from 1,000 to 1,000,000,000 (default ${DEFAULT_TASK_TOKENS}). The brain checks it between model calls, so a task can go one call or more past it. A lower member cap wins. No task is sent unless the brain confirms the cap. A result restores the earlier cap at the end; if this client dies first, the task cap stays. After token_cap_reached, ask the person before retrying with a higher cap.` },
        push: {
          type: 'boolean',
          description:
            "Ask the agent to commit and push its work to a new branch, hoppy/<words of the goal>-<task id>. Needs repo, and git access for the agent to push. done then needs that branch on GitHub, read with this computer's git, to hold the agent's last commit. A push to hoppy/ runs the repository's on: push workflows with its secrets.",
        },
        branch: { type: 'string', description: 'The branch to push to, named hoppy/<name>; giving it asks for the push.' },
      },
      required: ['goal'],
      run: async (host, a, ctx) => {
        const t = await assignTask(
          host,
          {
            agentId: a.agent          ,
            ...(a.pool !== undefined ? { pool: a.pool           } : {}),
            goal: a.goal          ,
            ...(a.repo ? { repo: a.repo           } : {}),
            ...(a.workdir ? { workdir: a.workdir           } : {}),
            ...(a.files ? { files: a.files             } : {}),
            ...(a.check ? { check: a.check           } : {}),
            ...(a.returns ? { returns: a.returns           } : {}),
            ...(a.check_seconds !== undefined ? { checkSeconds: a.check_seconds           } : {}),
            ...(a.token_cap !== undefined ? { tokenCap: taskTokenCap(a.token_cap) } : {}),
            ...(a.push !== undefined ? { push: a.push            } : {}),
            ...(a.branch !== undefined ? { branch: a.branch           } : {}),
          },
          { dir: ctx.dir, hide: ctx.hide, signal: ctx.signal }
        );
        const value = { task: t.task, agentId: t.agentId, messageId: t.messageId, conversationId: t.conversationId, workdir: t.workdir, repo: t.repo, branch: t.branch, status: t.status };
        if (t.status === 'failed') {
          // Mark clone errors as untrusted because the agent controls Git output.
          const words = t.error ? `${t.failedBecause === 'clone_failed' ? `\n${REMOTE}\n` : ' '}${t.error}` : '';
          return { text: `Task ${t.task} on agent ${t.agentId} failed before it was sent: ${t.failedBecause?.replace(/_/g, ' ')}.${words}`, value: { ...value, failedBecause: t.failedBecause, error: t.error ?? null } };
        }
        return {
          text: `Task ${t.task} sent to agent ${t.agentId} as message ${t.messageId} in a new conversation, ${t.conversationId}.${t.branch ? ` It asks the agent to push its work to ${t.branch}.` : ''} Call wait with tasks [${t.task}] to wait for its end, or task_result with task ${t.task} for where it stands now; meanwhile check_message with agent ${t.agentId} and message_id ${t.messageId} follows it, and follow-ups go to conversation ${t.conversationId}.`,
          value,
        };
      },
    },
    {
      name: 'task_result',
      description: `Where a task assign_task started stands, as one structured result: running, done or failed (with failedBecause), the reply's end, the check's exit code and output (run once, on the agent's computer, the first time this sees the message ended; later calls give the stored result), and the model calls and tokens it used. With a branch, whether it is pushed (the branch on GitHub, read with this computer's git, holds the agent's last commit), the commit, and the changed files to look at closely; fetch it for review with hoppy task pull in a terminal. It does not wait: wait does.`,
      props: { task: { type: 'string', description: 'The task id assign_task returned.' } },
      required: ['task'],
      run: async (_host, a, ctx) => ctx.fleets.result(a.task          ),
    },
    {
      name: 'wait',
      description: `Waits until the tasks assign_task started have ended, or timeout_seconds pass (default ${TASK_WAIT}, at most ${TASK_WAIT_MAX}), then returns each one's result as task_result gives it, with one line per task first. Use it instead of calling check_message or task_result again and again. until "any" returns as soon as the first task ends; "all" (the default) waits for every one. A wait whose time limit passes cancels nothing: call it again. A task's check runs inside the call that first sees its end, so that call can last up to the check's seconds longer. Claude Code and OpenCode let a call run long, so give timeout_seconds 600 there; Codex stops a tool call after 60 s unless its tool_timeout_sec is raised.`,
      props: {
        tasks: { type: 'array', items: { type: 'string' }, description: `The task ids assign_task returned, 1 to ${WAIT_TASKS_MAX}.` },
        until: { type: 'string', description: 'any: return when the first task ends; all (the default): when every task has.' },
        timeout_seconds: { type: 'number', description: `The most seconds to wait, 1 to ${TASK_WAIT_MAX} (default ${TASK_WAIT}). The tasks keep running after it.` },
      },
      required: ['tasks'],
      run: async (host, a, ctx) => {
        const seconds = (a.timeout_seconds                      ) ?? TASK_WAIT;
        if (seconds < 1 || seconds > TASK_WAIT_MAX) throw new ArgError(`timeout_seconds must be from 1 to ${TASK_WAIT_MAX}, not ${seconds}`);
        return ctx.fleets.wait(a.tasks            , { until: (a.until                             ) ?? 'all', timeoutMs: seconds * 1000, signal: ctx.signal, progress: ctx.progress, pollMs });
      },
    },
  ];
}

export function agentManagementTools()         {
  return [
    {
      name: 'list_shares',
      description: "An agent's share links not yet expired, newest first, each by its id and without its URL.",
      props: { agent: AGENT },
      required: ['agent'],
      run: async (host, a) => {
        const shares = await host.files.shares(a.agent          );
        return { text: shares.length ? shares.map((x) => `${x.id}  ${x.path}  until ${x.expiresAt}  ${x.downloads} downloads`).join('\n') : 'No share links.', value: { agentId: a.agent, shares } };
      },
    },
    {
      name: 'delete_share',
      description: 'Revokes one of an agent\'s share links, by its id or the end of its URL; the link stops working at once.',
      props: { agent: AGENT, share: { type: 'string', description: 'The share id, as list_shares gives it.' } },
      required: ['agent', 'share'],
      run: async (host, a) => {
        await host.files.unshare(a.agent          , a.share          );
        return { text: `Revoked share ${a.share}.`, value: { agentId: a.agent, share: a.share, revoked: true } };
      },
    },
    {
      name: 'rename_agent',
      description: 'Renames a Hoppy. Requires a workspace owner, admin or the Hoppy creator.',
      props: { agent: AGENT, name: { type: 'string', description: 'The new Hoppy name.' } },
      required: ['agent', 'name'],
      annotations: { readOnlyHint: false, destructiveHint: false },
      run: async (host, a) => {
        const { name } = await host.agents.rename(a.agent          , a.name          );
        return { text: `Renamed Hoppy to ${name}.`, value: { name } };
      },
    },
    {
      name: 'delete_agent',
      description: 'Deletes an agent with its files. This cannot be undone.',
      props: { agent: AGENT },
      required: ['agent'],
      run: async (host, a) => {
        const agentId = a.agent          ;
        await host.agents.delete(agentId);
        return { text: `Deleted ${agentId}.`, value: { agentId, deleted: true } };
      },
    },
  ];
}
