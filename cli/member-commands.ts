import { existsSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { agentPath, AgentHostError, type Agent, type HoppyLook, type AgentHost, type Customer, type CustomerScope } from '../typescript/src/index.ts';
import { channelCommand, channelFields } from './channels.ts';
import { createCliAgent, readCatalogue, type CreateFlags } from './create.ts';
import { need, UsageError } from './errors.ts';
import { cliOperation } from './operations.ts';
import { githubCommand, type GitHubFlags, type GitHubIo } from './github.ts';
import { CUSTOMER_TOKEN_SHAPE, hiddenValue, stripTerminalControls } from './hidden.ts';
import { resolveAgent } from './names.ts';
import { appConnectLabel, appSearchPage, connectApp, failedMessageLines, hideTeamCredentials, toolSwitchesPage, waitingQuestionPage } from './words.ts';
import { approvalPolicyText, approvalRulesText, APPROVAL_RULE_REMOVED, BYPASS_WARNING, creditReadError, memberStatusLine, slackWorkspaceLine, telemetryText, viewerChatsText, workspaceReadText, workspaceReadValue, type WorkspaceRead } from './words.ts';
import { triggerCommand } from './triggers.ts';
import { readUploadFile } from './uploadbytes.ts';
import { keyCommand, webhookCommand, type WebhookKeyFlags } from './webhooks-keys.ts';
import { readBuildArchive, startBuild, uploadBuildFolder, writeRefusal } from './member-builds.ts';
import { accountTodayText, agentTodayText } from './usage-today.ts';
import { answerCommand, feedbackCommand, showConversation, teamCommand } from './member-conversations.ts';

export type MemberFlags = GitHubFlags & CreateFlags & CustomerFlags & WebhookKeyFlags & {
  role?: string;
  folder?: string;
  starter?: string;
  'crew-awake-limit'?: string;
  set?: string;
  mode?: string;
  'confirm-bypass'?: boolean;
  deep?: boolean;
  'no-wake'?: boolean;
  follow?: boolean;
  days?: number;
  today?: boolean;
  agent?: string;
  conversation?: string;
  limit?: string;
  question?: string;
  typed?: boolean;
  input?: string[];
  after?: string;
  order?: string;
  'file-ref'?: string;
  cursor?: string;
  force?: boolean;
  apply?: boolean;
  message?: string;
  cron?: string;
  prompt?: string;
  timezone?: string;
  repo?: string;
  ref?: string;
  dir?: string;
  upload?: string;
  month?: string;
  reason?: string[];
  clear?: boolean;
};

export type MemberIo = GitHubIo & {
  hide: (text: string) => string;
  note: (text: string) => void;
  json: boolean;
  showWebhookUrl: (url: unknown, id: string) => void;
  readStdin: (kind?: 'file') => Promise<Buffer>;
  writeOut: (bytes: Uint8Array) => Promise<void>;
  hideTeam?: (text: string) => string;
};

const agentLine = (a: Agent) => `${a.id}  ${a.state}  ${a.harness?.id ?? a.image}  ${a.name}`;

/** Runs a member command using the supplied client. Returns undefined for a command handled by the executable. */
export async function memberCommand(host: AgentHost, args: string[], o: MemberFlags, io: MemberIo): Promise<number | undefined> {
  const [command, a1, ...rest] = args;
  const { emit } = io;
  const agentOf = (given: string | undefined) => resolveAgent(host, need(given, 'the agent id'));
  const { days } = o;
  switch (command) {
    case 'skills': {
      if (o.agent !== undefined) throw new UsageError('Pass the agent as a positional argument. For example, run hoppy skills list my-agent.');
      if (!(o.apply && (a1 === 'library' || a1 === 'list'))) {
        const done = await cliOperation(host, command, a1, rest, o, emit, io.readStdin);
        if (done !== undefined) return done;
      }
      throw new UsageError('Use skills library, skills list <agent>, skills add <agent> <name> with Markdown on stdin, or skills remove <agent> <name>.');
    }
    case 'tools': {
      if (o.agent !== undefined) throw new UsageError('Pass the agent as a positional argument. For example, run hoppy tools list my-agent.');
      if ((a1 === 'list' && rest.length !== 1) || (a1 !== 'list' && a1 !== 'off') || o.apply)
        throw new UsageError('Use tools list <agent> or tools off <agent> [<tool> ...].');
      const agentId = await agentOf(rest[0]);
      const page = toolSwitchesPage(a1 === 'list' ? await host.tools.list(agentId) : await host.tools.setOff(agentId, rest.slice(1)));
      emit(page.value, page.text);
      return 0;
    }
    case 'team':
      return teamCommand(host, a1, rest, o, io);
    case 'telemetry': {
      if (o.agent !== undefined) throw new UsageError('Pass the agent as a positional argument. For example, run hoppy telemetry show my-agent.');
      const [first, second] = rest;
      if (a1 === 'changes' && rest.length === 0) {
        const history = await host.account.telemetryChanges();
        const label = (on: boolean | null) => on === null ? 'inherit' : on ? 'on' : 'off';
        emit(history, history.changes.map((c) => `${c.at}  ${c.agentId ?? 'account'}  ${label(c.old)} to ${label(c.new)}  ${c.who}`).join('\n') || 'No telemetry changes.');
        return 0;
      }
      const agent = a1 === 'show' ? first : second;
      if (agent !== undefined) need(agent.trim(), 'the agent id');
      let setting;
      if (a1 === 'show' && rest.length <= 1) {
        setting = agent !== undefined ? await host.agents.telemetry(await agentOf(agent)) : await host.account.telemetry();
      } else if (a1 === 'set' && rest.length <= 2 && (first === 'on' || first === 'off' || (first === 'inherit' && agent !== undefined))) {
        setting = agent !== undefined
          ? await host.agents.setTelemetry(await agentOf(agent), first === 'inherit' ? null : first === 'on')
          : await host.account.setTelemetry(first === 'on');
      } else {
        throw new UsageError('Use telemetry show [agent], telemetry set on or off [agent], telemetry set inherit <agent>, or telemetry changes.');
      }
      emit(setting, telemetryText(setting, true));
      return 0;
    }
    case 'viewer-chats': {
      if (a1 !== 'show' || rest.length) throw new UsageError('Use viewer-chats show.');
      const setting = await host.account.viewerChats();
      emit(setting, viewerChatsText(setting));
      return 0;
    }
    case 'presence': {
      if (a1 === 'set') {
        const state = rest[0];
        if (state !== 'active' && state !== 'away') throw new UsageError('presence set needs active or away');
        const status = await host.me.setStatus(state, rest.length > 1 ? rest.slice(1).join(' ') : null);
        emit(status, memberStatusLine(status));
      } else {
        if (a1) throw new UsageError('presence takes no argument, or set active or away');
        const status = await host.account.status();
        emit(status, status.members.map(memberStatusLine).join('\n') || 'no status set');
      }
      return 0;
    }
    case 'slack': {
      if (a1 === 'disconnect') {
        const removed = await host.slack.remove(need(rest[0], 'the Slack team id'), rest[1]);
        emit(removed, `disconnected ${removed.removed}`);
        return 0;
      }
      if (a1) throw new UsageError('slack takes no argument, or disconnect <team id> [revision]');
      const { installations } = await host.slack.installations();
      emit({ installations }, installations.map(slackWorkspaceLine).join('\n') || 'no Slack workspaces');
      return 0;
    }
    case 'github':
      return githubCommand(host, a1, rest, o, io);
    case 'channels':
      return channelCommand(host, a1, rest, emit);
    case 'sms': {
      if (rest.length !== 2 || (a1 !== 'grant' && a1 !== 'verify' && a1 !== 'revoke')) {
        throw new UsageError('Use sms grant, verify or revoke with an agent and a phone number. Verify reads the code from stdin.');
      }
      const agentId = await agentOf(rest[0]);
      const number = rest[1];
      if (a1 === 'grant') {
        const pending = await host.channels.startSmsSender(agentId, number);
        emit(pending, `Code sent. It expires at ${pending.expiresAt}.`);
      } else if (a1 === 'verify') {
        const code = (await io.readStdin()).toString().trim();
        if (!/^[0-9]{6}$/.test(code)) throw new UsageError('Enter the 6 digit code on stdin.');
        const repair = await host.channels.verifySmsSender(agentId, number, code);
        emit(repair, repair ? `Text sender allowed. ${repair.message}` : 'Text sender allowed');
      } else {
        const repair = await host.channels.revokeSmsSender(agentId, number);
        emit(repair, repair ? `Text sender removed. ${repair.message}` : 'Text sender removed');
      }
      return 0;
    }
    case 'email': {
      const agentId = await agentOf(rest[0]);
      if (a1 === 'show') {
        const state = await host.channels.get(agentId, 'email');
        const fields = { ...channelFields(state), enabled: state.enabled, available: state.available };
        emit(fields, state.address ?? 'No email address');
      } else if (a1 === 'connect') {
        const made = await host.channels.makeEmail(agentId);
        emit(made, made.address);
      } else if (a1 === 'disconnect') {
        await host.channels.releaseEmail(agentId, need(rest[1], 'the current email address'));
        emit(null, 'Email address disconnected');
      } else {
        const personId = need(rest[1], 'the workspace member id');
        const address = need(rest[2], 'the current email address');
        if (a1 === 'grant') {
          await host.channels.grantEmailSender(agentId, personId, address);
          emit(null, 'Email sender allowed');
        } else {
          await host.channels.revokeEmailSender(agentId, personId, address);
          emit(null, 'Email sender removed');
        }
      }
      return 0;
    }
    case 'whoami': {
      const me = await host.me();
      emit(me, `${me.kind}${me.role ? ` (${me.role})` : ''} in account ${me.accountId ?? 'none'}; scopes: ${me.scopes.join(', ') || 'none'}`);
      return 0;
    }
    case 'list': {
      const agents = await host.agents.list();
      emit({ agents }, agents.length ? agents.map(agentLine).join('\n') : 'no agents');
      return 0;
    }
    case 'get': {
      const agent = await host.agents.get(await agentOf(a1));
      emit(agent, agentLine(agent));
      return 0;
    }
    case 'rename': {
      if (rest.length !== 1) throw new UsageError('Use hoppy rename <hoppy> <new name>.');
      const { name } = await host.agents.rename(await agentOf(a1), need(rest[0], 'the new name'));
      emit({ name }, `Renamed Hoppy to ${name}.`);
      return 0;
    }
    case 'look': {
      const id = await agentOf(a1);
      if (rest.length || (o.set !== undefined && o.clear)) throw new UsageError('Use hoppy look <hoppy> [--set <JSON> | --clear].');
      let want: HoppyLook | null | undefined;
      if (o.clear) want = null;
      else if (o.set !== undefined) {
        try {
          want = JSON.parse(o.set);
        } catch {
          throw new UsageError('--set needs a JSON object, such as {"gear":"scarf","mouth":"smile"}.');
        }
        if (!want || typeof want !== 'object' || Array.isArray(want)) throw new UsageError('--set needs a JSON object, such as {"gear":"scarf","mouth":"smile"}.');
      }
      const { look = null } = want === undefined ? await host.agents.get(id) : await host.agents.look(id, want);
      emit({ look }, look ? `Look: ${Object.entries(look).map(([key, value]) => `${key} ${value}`).join(', ')}.` : 'No look chosen: the default look.');
      return 0;
    }
    case 'approval-rules': {
      if (a1 === 'ls' && rest.length === 1) {
        const value = await host.agents.listApprovalRules(await agentOf(rest[0]));
        emit(value, approvalRulesText(value));
        return 0;
      }
      if (a1 === 'rm' && rest.length === 2) {
        const agentId = await agentOf(rest[0]);
        await host.agents.deleteApprovalRule(agentId, rest[1]);
        emit({ agentId, deleted: true }, APPROVAL_RULE_REMOVED);
        return 0;
      }
      throw new UsageError('Use hoppy approval-rules ls <agent> or hoppy approval-rules rm <agent> <tool key>.');
    }
    case 'approval-policy': {
      const { mode, 'confirm-bypass': confirmBypass } = o;
      if (rest.length || (mode !== undefined && mode !== 'ask' && mode !== 'auto' && mode !== 'bypass'))
        throw new UsageError('Use hoppy approval-policy <agent> with an optional --mode ask, auto or bypass.');
      if (confirmBypass && mode !== 'bypass') throw new UsageError('--confirm-bypass requires --mode bypass.');
      const needsConfirmation = mode === 'auto' || mode === 'bypass';
      if (needsConfirmation && !io.ask)
        throw new UsageError('Auto and Bypass need your confirmation. Run this in your own terminal.');
      if (mode === 'bypass' && !confirmBypass)
        throw new UsageError('Bypass needs --confirm-bypass. ' + BYPASS_WARNING);
      const agentId = await agentOf(a1);
      if (needsConfirmation && io.ask) {
        const target = stripTerminalControls(io.hide(agentId));
        const warning = mode === 'bypass' ? BYPASS_WARNING : 'Auto allows low risk tools without asking.';
        if (!(await io.ask(`${warning} Set ${target} to ${mode}? [y/N] `)))
          throw new UsageError('Approval mode was not changed.');
      }
      const value = mode === undefined ? await host.agents.getApprovalPolicy(agentId)
        : await host.agents.setApprovalPolicy(agentId, { mode, confirmBypass });
      emit(value, approvalPolicyText(value));
      return 0;
    }
    case 'sleep-settings': {
      const id = await agentOf(a1);
      const limit = o['crew-awake-limit'];
      if (limit !== undefined && (!/^\d+$/.test(limit) || Number(limit) > 86400))
        throw new UsageError('--crew-awake-limit needs whole seconds from 0 to 86400');
      const agent = limit === undefined ? await host.agents.get(id) : await host.agents.update(id, { crewAwakeLimitSeconds: Number(limit) });
      const { lightSleepSeconds, deepSleepSeconds, crewAwakeLimitSeconds } = agent;
      emit({ lightSleepSeconds, deepSleepSeconds, crewAwakeLimitSeconds },
        `Light sleep: ${lightSleepSeconds} s. Deep sleep: ${deepSleepSeconds} s. Crew awake limit: ${crewAwakeLimitSeconds === undefined ? 'unavailable' : `${crewAwakeLimitSeconds} s`}.`);
      return 0;
    }
    case 'list-harnesses':
    case 'list-models': {
      if (a1 !== undefined) throw new UsageError(`Run hoppy ${command} without arguments.`);
      const { text, value } = await readCatalogue(host, command === 'list-harnesses' ? 'harnesses' : 'models');
      emit(value, text);
      return 0;
    }
    case 'create': {
      const agent = await createCliAgent(host, o);
      emit(agent, `created ${agentLine(agent)}`);
      return 0;
    }
    case 'cancel': {
      const agentId = await agentOf(a1);
      const messageId = need(rest[0], 'the message id');
      await host.agents.cancel(agentId, messageId);
      emit({ agentId, messageId, status: 'cancelling' }, `cancelling ${messageId} on ${agentId}; hoppy status ${agentId} ${messageId} says when it has stopped`);
      return 0;
    }
    case 'logs': {
      if (o.follow) return undefined;
      const agentId = await agentOf(a1);
      const logs = await host.agents.logs(agentId);
      emit({ agentId, ...logs }, `${logs.stdout}${logs.stderr}` || '(no output yet)');
      return 0;
    }
    case 'sleep':
    case 'wake':
    case 'restart': {
      const agentId = await agentOf(a1);
      const a = command === 'wake' ? await host.agents.wake(agentId) : command === 'restart' ? await host.agents.restart(agentId) : await host.agents.sleep(agentId, o.deep ? 'deep' : 'light');
      emit(a, `${a.id} is ${a.state}`);
      return 0;
    }
    case 'usage': {
      if (a1 === 'compute' || a1 === 'traffic') return detailedUsage(host, a1, rest, o, agentOf, emit);
      if (a1 === 'zone') {
        const z = await host.account.usageZone();
        emit(z, z.usage_zone);
        return 0;
      }
      if (o.today && days) throw new UsageError('--today counts from the local midnight of the usage zone; leave out --days.');
      if (o.agent && o.today) {
        const agentId = await agentOf(o.agent);
        const u = await host.agents.usage(agentId, { window: 'today' });
        const text = agentTodayText(agentId, u);
        emit({ agentId, ...u }, text);
        return 0;
      }
      if (o.today) {
        const u = await host.usage();
        const text = accountTodayText(u);
        emit(u, text);
        return 0;
      }
      if (o.agent) {
        const agentId = await agentOf(o.agent);
        const u = await host.agents.usage(agentId, days ? { days } : {});
        const models = u.models.map((m) => Object.entries(m).map(([k, v]) => `${k} ${v}`).join(', '));
        emit({ agentId, ...u }, [`${agentId}, last ${u.days} days (${u.tokensAre}):`, ...(models.length ? models : ['no model calls'])].join('\n'));
        return 0;
      }
      const u = await host.usage(days);
      const sum = (f: 'calls' | 'failed' | 'prompt_tokens' | 'completion_tokens') => u.daily.reduce((s, d) => s + (d[f] ?? 0), 0);
      const total = `last ${u.days} days: ${sum('calls')} model calls, ${sum('failed')} failed, ${sum('prompt_tokens')} prompt and ${sum('completion_tokens')} completion tokens (${u.tokensAre})`;
      const b = u.boss;
      emit(u, b ? `${total}\nBoss, part of the total above: ${b.calls} model calls, ${b.failed} failed, ${b.prompt_tokens} prompt and ${b.completion_tokens} completion tokens` : total);
      return 0;
    }
    case 'delete': {
      const agentId = await agentOf(a1);
      await host.agents.delete(agentId);
      emit({ agentId, deleted: true }, `deleted ${agentId}`);
      return 0;
    }
    case 'files': {
      const done = await cliOperation(host, command, a1, rest, o, emit);
      if (done !== undefined) return done;
      if (a1 === 'put') return putFile(host, need(rest[0], 'the agent id'), rest.slice(1), io);
      const agentId = await agentOf(rest[0]);
      return a1 === 'get' ? getFile(host, agentId, rest.slice(1), !!o.force, io, o['file-ref']) : 2;
    }
    case 'picture': {
      const agentId = await agentOf(rest[0]);
      return a1 === 'put' ? putPicture(host, agentId, rest.slice(1), io) : getPicture(host, agentId, rest.slice(1), !!o.force, io);
    }
    case 'steps': {
      const agentId = await agentOf(a1);
      const steps = await host.agents.steps(agentId, o.message);
      emit({ agentId, messageId: o.message ?? null, steps }, steps.length ? steps.map((s) => `${s.at}  ${s.tool}  ${s.detail}`).join('\n') : 'no steps');
      return 0;
    }
    case 'schedule':
    case 'trigger': return triggerCommand(host, args, o, io);
    case 'conversations': {
      const done = await cliOperation(host, command, a1, rest, o, emit);
      if (done !== undefined) return done;
      if (a1 !== 'show') throw new UsageError('conversations takes ls, show, rename, pin, unpin, done, read or rm');
      return showConversation(host, rest, o, agentOf, emit);
    }
    case 'feedback':
      return feedbackCommand(host, a1, rest, o, agentOf, emit);
    case 'groups': {
      const done = await cliOperation(host, command, a1, rest, o, emit);
      if (done !== undefined) return done;
      throw new UsageError('groups takes ls, show, create, add, remove or rm');
    }
    case 'activity': {
      if (a1 === 'seen' && rest.length === 0) {
        const page = await host.activity.seen({ cursor: o.cursor });
        const lines = page.itemIds.length ? page.itemIds : ['No Activity marks.'];
        emit(page, [...lines, ...(page.nextCursor ? [`Next cursor: ${page.nextCursor}`] : [])].join('\n'));
        return 0;
      }
      if (a1 === 'mark' && rest.length === 1 && o.cursor === undefined) {
        await host.activity.markSeen(rest[0]);
        emit({ seen: true }, 'Marked Activity item seen.');
        return 0;
      }
      throw new UsageError('Use activity seen [--cursor CURSOR] or activity mark <item ID>.');
    }
    case 'answer':
      return answerCommand(host, a1, rest, o, agentOf, io);
    case 'waiting-questions': {
      if (a1) throw new UsageError('waiting-questions takes only --agent, --conversation, --limit and --cursor');
      if ((o.agent === undefined) !== (o.conversation === undefined)) throw new UsageError('Give --agent and --conversation together.');
      const limit = o.limit === undefined ? undefined : Number(o.limit);
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 50))
        throw new UsageError('--limit must be between 1 and 50');
      const page = waitingQuestionPage(await host.conversations.waitingQuestions({ limit, cursor: o.cursor, agentId: o.agent, conversationId: o.conversation }), io.hide, true);
      emit(page.value, page.text);
      return 0;
    }
    case 'failed-messages': {
      if (a1) throw new UsageError('failed-messages takes only --limit');
      const limit = o.limit === undefined ? undefined : Number(o.limit);
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 50))
        throw new UsageError('--limit must be between 1 and 50');
      emit(...failedMessageLines(await host.conversations.failedMessages({ limit })));
      return 0;
    }
    case 'team-thread': {
      if (a1) throw new UsageError('team-thread takes only --agent, --limit and --cursor');
      const limit = o.limit === undefined ? undefined : Number(o.limit);
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 100))
        throw new UsageError('--limit must be between 1 and 100');
      const page = await host.conversations.teamThread({ agentId: o.agent, limit, cursor: o.cursor });
      const line = (m: (typeof page.messages)[number]) =>
        `${m.sentAt}  ${m.from.name} -> ${m.to.name}  [${m.status}, hop ${m.depth}]  ${m.text.replace(/\s+/g, ' ').slice(0, 120)}`;
      emit(page, page.messages.length
        ? page.messages.map(line).join('\n') + (page.nextCursor ? `\nmore: --cursor ${page.nextCursor}` : '')
        : 'no messages between Hoppies');
      return 0;
    }
    case 'search': {
      const hits = await host.conversations.search(need([a1, ...rest].filter(Boolean).join(' '), 'search words'));
      emit({ hits }, hits.length ? hits.map((hit) => `${hit.agentName}  ${hit.conversationTitle}  ${hit.snippet}`).join('\n') : 'no messages found');
      return 0;
    }
    case 'shares': {
      const agentId = await agentOf(a1);
      const shares = await host.files.shares(agentId);
      emit({ agentId, shares }, shares.length ? shares.map((x) => `${x.id}  ${x.path}  until ${x.expiresAt}  ${x.downloads} downloads`).join('\n') : 'no share links');
      return 0;
    }
    case 'unshare': {
      const agentId = await agentOf(a1);
      const share = need(rest[0], 'the share id');
      await host.files.unshare(agentId, share);
      emit({ agentId, share, revoked: true }, `revoked share ${share}`);
      return 0;
    }
    case 'app':
      return appCommand(host, a1, rest, o, agentOf, io);
    case 'builds':
      return buildsRead(host, a1, rest, o.agent, agentOf, emit);
    case 'credit':
      return creditRead(host, a1, rest, emit);
    case 'webhook':
      return await cliOperation(host, command, a1, rest, o, emit) ?? webhookCommand(host, a1, rest, o, io);
    case 'key':
      return keyCommand(host, a1, rest, o, io);
    case 'customers':
      return customersCommand(host, a1, rest, o, io);
    case 'build': {
      if (a1 !== undefined) throw new UsageError('Use build with a repository or upload and a target.');
      const result = await startBuild(host, { repo: o.repo, ref: o.ref, dir: o.dir, upload: o.upload, name: o.name, agentId: o.agent });
      emit(result.value, result.text);
      return 0;
    }
    case 'upload': {
      if (!a1 || rest.length) throw new UsageError('Upload takes one path to an archive file.');
      const result = await uploadBuildFolder(host, basename(a1), readBuildArchive(a1));
      emit(result.value, result.text);
      return 0;
    }
  }
}

export type AgentLookup = (given: string | undefined) => Promise<string>;

async function appCommand(
  host: AgentHost, sub: string | undefined, rest: string[], o: MemberFlags,
  agentOf: AgentLookup, io: MemberIo,
): Promise<number> {
  const { emit } = io;
  if (sub === 'ls' || sub === 'search') {
    const query = sub === 'ls' ? '' : need(rest.join(' ').trim(), 'the app search query');
    const limit = o.limit === undefined ? undefined : Number(o.limit);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1))
      throw new UsageError('--limit must be a positive integer');
    const page = appSearchPage(await host.apps.search(query, { limit, after: o.after }));
    emit(page.value, page.text);
    return 0;
  }
  if (sub === 'show') {
    const app = await host.apps.get(need(rest[0], 'the app slug'));
    emit(app, [[app.name, appConnectLabel(app.connect)].filter(Boolean).join('  '), app.description, ...app.tools.map((tool) => `${tool.name}  ${tool.label}  ${tool.description ?? ''}`)].filter(Boolean).join('\n'));
    return 0;
  }
  if (sub === 'connect') {
    const app = need(rest[0], 'the app slug');
    if (rest[1] && o.agent) throw new UsageError('give the Hoppy once, as a name or id');
    const agent = o.agent ?? rest[1];
    const connection = await connectApp(host, app, agent ? await agentOf(agent) : undefined, agent);
    emit(connection.value, connection.text);
    return 0;
  }
  if (sub === 'disconnect') return disconnectApp(host, rest, o.yes, io);
  if (sub === 'status' || sub === 'accounts') {
    if (rest.length) throw new UsageError(`Run hoppy app ${sub} without arguments.`);
    return sub === 'status'
      ? emitWorkspaceRead('getAppsStatus', await host.apps.status(), emit)
      : emitWorkspaceRead('listAppAccounts', await host.apps.accountPage(), emit);
  }
  throw new UsageError('Run hoppy app ls to see available apps, or hoppy --help for app commands.');
}

async function disconnectApp(host: AgentHost, args: string[], yes: boolean | undefined, io: MemberIo): Promise<number> {
  const [id] = args;
  if (args.length !== 1 || !/^[A-Za-z0-9_:-]+$/.test(id)) throw new UsageError('App disconnect takes one app account ID.');
  const appAccountId = (io.hideTeam ?? hideTeamCredentials)(id);
  if (!yes) {
    if (!io.ask) throw new UsageError('App disconnect asks first. With no terminal, pass --yes.');
    if (!(await io.ask(`Disconnect app account ${appAccountId} from every agent? [y/N] `))) {
      io.emit({ removed: null }, 'Nothing disconnected.');
      return 1;
    }
  }
  const result = await host.apps.disconnect(id).catch(error => writeRefusal(error, 'No such app account in this workspace.'));
  if (result !== null && result?.status !== 'removal_requested')
    throw new AgentHostError(502, 'bad_response', 'The service sent an incomplete disconnect receipt.');
  const status = result === null ? 'disconnected' : 'removal_requested';
  const text = result === null ? 'App account disconnected.' : 'Removal requested. The provider has yet to confirm it.';
  io.emit({ appAccountId, status }, text);
  return 0;
}

function emitWorkspaceRead(operation: WorkspaceRead, answer: unknown, emit: MemberIo['emit']): number {
  const value = workspaceReadValue(operation, answer);
  emit(value, workspaceReadText(operation, value));
  return 0;
}

async function creditRead(host: AgentHost, sub: string | undefined, rest: string[], emit: MemberIo['emit']): Promise<number> {
  if (rest.length || (sub !== undefined && sub !== 'agents')) throw new UsageError('Run hoppy credit or hoppy credit agents.');
  const operation = sub === 'agents' ? 'readAccountCreditByAgent' : 'readAccountCredit';
  const answer = await (sub === 'agents' ? host.account.creditByAgent() : host.account.credit())
    .catch(error => creditReadError(operation, error));
  return emitWorkspaceRead(operation, answer, emit);
}

async function buildsRead(host: AgentHost, sub: string | undefined, rest: string[], agent: string | undefined,
  agentOf: (given: string) => Promise<string>, emit: MemberIo['emit']): Promise<number> {
  if (sub === undefined) {
    return emitWorkspaceRead('listBuilds', { builds: await host.builds.list(agent === undefined ? undefined : await agentOf(agent)) }, emit);
  }
  if (sub !== 'show' || rest.length !== 1 || agent !== undefined || !rest[0] || rest[0] === '.' || rest[0] === '..') {
    throw new UsageError('Run hoppy builds or hoppy builds show with a build id.');
  }
  return emitWorkspaceRead('getBuild', await host.builds.get(rest[0]), emit);
}

async function detailedUsage(host: AgentHost, sub: 'compute' | 'traffic', rest: string[], { agent, days, month }: MemberFlags,
  agentOf: (given: string) => Promise<string>, emit: MemberIo['emit']): Promise<number> {
  if (rest.length || (sub === 'compute' ? month !== undefined : days !== undefined)) {
    throw new UsageError('Use --days for compute usage and --month for traffic usage. Use --agent with either.');
  }
  if (month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new UsageError('--month must have the form YYYY-MM.');
  const agentId = agent === undefined ? undefined : await agentOf(agent);
  return sub === 'compute'
    ? emitWorkspaceRead('getComputeUsage', await host.computeUsage(days, agentId), emit)
    : emitWorkspaceRead('getTrafficUsage', await host.trafficUsage(month, agentId), emit);
}

async function putFile(host: AgentHost, agent: string, args: string[], { emit, readStdin }: MemberIo): Promise<number> {
  const local = need(args[0], 'the local file (or - for stdin)');
  if (local === '-' && !args[1]) throw new UsageError('files put from stdin needs the path to write on the agent');
  const path = agentPath(args[1] ?? basename(local));
  let bytes: Buffer;
  try {
    bytes = local === '-' ? await readStdin('file') : await readUploadFile(local);
  } catch (e) {
    if (e instanceof AgentHostError) throw e;
    throw new UsageError(`could not read ${local} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message})`);
  }
  const agentId = await resolveAgent(host, agent);
  const r = await host.files.write(agentId, path, bytes);
  const size = r?.size ?? bytes.length;
  emit({ agentId, path: r?.path ?? path, size }, `put ${size} bytes at ${r?.path ?? path}`);
  return 0;
}

async function putPicture(host: AgentHost, agentId: string, args: string[], { emit }: MemberIo): Promise<number> {
  const local = need(args[0], 'the local picture file');
  let bytes: Buffer;
  try {
    bytes = await readUploadFile(local);
  } catch (e) {
    if (e instanceof AgentHostError) throw e;
    throw new UsageError(`could not read ${local} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message})`);
  }
  const picture = await host.agents.uploadPicture(agentId, bytes);
  emit({ agentId, ...picture }, `saved picture ${picture.id} (${picture.width}x${picture.height}); send it with the SDK pictures option of a chat message`);
  return 0;
}

async function getPicture(host: AgentHost, agentId: string, args: string[], force: boolean, { emit, json, writeOut }: MemberIo): Promise<number> {
  const pictureId = need(args[0], 'the picture id');
  const local = args[1] ?? `${pictureId}.jpg`;
  if (local === '-' && json) throw new UsageError('picture get to stdout prints the bytes, so it cannot print --json too; give a local file');
  if (local !== '-' && !force && existsSync(local)) throw new UsageError(`${local} exists; give --force to replace it`);
  const bytes = await host.agents.picture(agentId, pictureId);
  if (local === '-') {
    await writeOut(bytes);
    return 0;
  }
  try {
    writeFileSync(local, bytes, { flag: force ? 'w' : 'wx' });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') throw new UsageError(`${local} exists; give --force to replace it`);
    throw new UsageError(`could not write ${local} (${code ?? (e as Error).message})`);
  }
  emit({ agentId, pictureId, size: bytes.length, savedTo: local }, `saved picture ${pictureId} (${bytes.length} bytes) to ${local}`);
  return 0;
}

async function getFile(host: AgentHost, agentId: string, args: string[], force: boolean, { emit, json, writeOut }: MemberIo, fileRef?: string): Promise<number> {
  const named = need(args[0], 'the path or display name on the agent');
  const path = fileRef === undefined ? agentPath(named) : named;
  const local = args[1] ?? basename(path);
  if (local === '-' && json) throw new UsageError('files get to stdout prints the bytes, so it cannot print --json too; give a local file');
  if (local !== '-' && !force && existsSync(local)) throw new UsageError(`${local} exists; give --force to replace it`);
  const view = await host.files.get(agentId, path, { fileRef });
  if (view.kind === 'folder') throw new UsageError(`${path} is a folder, not a file; list it with hoppy files ls ${agentId} ${path}`);
  const { bytes } = view;
  // Preserve raw bytes because filtering could corrupt the file.
  if (local === '-') {
    await writeOut(bytes);
    return 0;
  }
  try {
    writeFileSync(local, bytes, { flag: force ? 'w' : 'wx' });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') throw new UsageError(`${local} exists; give --force to replace it`);
    throw new UsageError(`could not write ${local} (${code ?? (e as Error).message})`);
  }
  emit({ agentId, path, size: bytes.length, savedTo: local }, `saved ${path} (${bytes.length} bytes) to ${local}`);
  return 0;
}

export type CustomerFlags = { name?: string; 'token-cap'?: string; scope?: string[]; ttl?: string; yes?: boolean };
export type CustomerIo = {
  emit: (value: unknown, text: string) => void;
  note: (text: string) => void;
  hide: (text: string) => string;
  json: boolean;
  writeOut: (bytes: Uint8Array) => Promise<void>;
  ask?: (question: string) => Promise<boolean>;
};

const SCOPES: readonly CustomerScope[] = ['chat', 'console', 'logs', 'files'];
/** A customer id as the API takes it, minus . and .. which a URL would read as a path step. */
export const EXTERNAL_ID = /^(?!\.{1,2}$)[A-Za-z0-9_@.:+-]{1,128}$/;
const QUESTIONS: Record<string, (id: string) => string> = {
  rm: (id) => `Delete customer ${id}? Their agents and files go, and their tokens stop working. [y/N] `,
  suspend: (id) => `Suspend customer ${id}? Their agents stop, work in flight included, and their tokens stop working until you resume them. [y/N] `,
  resume: (id) => `Resume customer ${id}? Their tokens that have not expired work again. [y/N] `,
};

/** One line for a customer, with the brain's token figures as it sent them. */
export const customerLine = (c: Customer) => {
  const figures = [];
  if (c.tokensThisMonth !== undefined) figures.push(`${c.tokensThisMonth} tokens this month`);
  if (c.tokenCapMonthly !== undefined) figures.push(c.tokenCapMonthly === null ? 'no cap' : `cap ${c.tokenCapMonthly}`);
  return [c.externalId, c.status, c.displayName ?? '(no name)', ...(figures.length ? [figures.join(', ')] : []), `${c.agents.length} agents`].join('  ');
};

/** Runs a customer command and throws UsageError for invalid arguments. */
export async function customersCommand(host: AgentHost, sub: string | undefined, rest: string[], o: CustomerFlags, io: CustomerIo): Promise<number> {
  const { emit } = io;
  if (sub === 'ls') {
    if (rest.length) throw new UsageError('customers ls takes no argument');
    const endUsers = await host.customers.list();
    emit({ endUsers }, endUsers.map(customerLine).join('\n') || 'no customers');
    return 0;
  }
  if (rest.length !== 1) throw new UsageError(`customers ${sub} takes one customer id`);
  const id = rest[0];
  if (!EXTERNAL_ID.test(id)) throw new UsageError('a customer id is 1 to 128 of letters, digits and _ @ . : + -, and not . or ..');
  switch (sub) {
    case 'show': {
      const c = await host.customers.get(id);
      emit(c, customerLine(c));
      return 0;
    }
    case 'set': {
      const cap = o['token-cap'];
      if (cap !== undefined && cap !== 'none' && !(/^\d+$/.test(cap) && Number.isSafeInteger(Number(cap)))) throw new UsageError('--token-cap takes a whole number of tokens a month, or none');
      const c = await host.customers.set(id, {
        ...(o.name !== undefined ? { displayName: o.name === '' ? null : o.name } : {}),
        ...(cap !== undefined ? { tokenCapMonthly: cap === 'none' ? null : Number(cap) } : {}),
      });
      emit(c, customerLine(c));
      return 0;
    }
    case 'rm':
    case 'suspend':
    case 'resume': {
      if (!o.yes) {
        if (!io.ask) throw new UsageError(`customers ${sub} asks first; with no terminal, pass --yes`);
        if (!(await io.ask(QUESTIONS[sub](id)))) {
          emit({ externalId: id, changed: false }, 'Nothing changed.');
          return 1;
        }
      }
      if (sub === 'rm') {
        await host.customers.delete(id);
        emit({ externalId: id, deleted: true }, `Deleted customer ${id}.`);
        return 0;
      }
      const c = sub === 'suspend' ? await host.customers.suspend(id) : await host.customers.resume(id);
      emit(c, customerLine(c));
      return 0;
    }
    case 'token':
      return customerToken(host, id, o, io);
  }
  throw new UsageError('customers needs one of ls, show, set, rm, suspend, resume, token');
}

async function customerToken(host: AgentHost, id: string, o: CustomerFlags, io: CustomerIo): Promise<number> {
  const scopes = [...new Set(o.scope ?? [])];
  if (scopes.some((s) => !SCOPES.includes(s as CustomerScope))) throw new UsageError(`--scope is one of ${SCOPES.join(', ')}`);
  const ttl = o.ttl === undefined ? undefined : Number(o.ttl);
  if (ttl !== undefined && (!/^\d+$/.test(o.ttl!) || ttl < 30 || ttl > 3600)) throw new UsageError('--ttl takes whole seconds from 30 to 3600');
  const { token, expiresAt, scopes: granted } = await host.customers.token(id, {
    ...(scopes.length ? { scopes: scopes as CustomerScope[] } : {}),
    ...(ttl !== undefined ? { ttlSeconds: ttl } : {}),
  });
  // The one place a customer token is printed: every other output hides it.
  if (typeof token !== 'string' || !new RegExp(`^${CUSTOMER_TOKEN_SHAPE}$`).test(token)) throw new AgentHostError(502, 'bad_token', 'The brain sent a customer token hoppy cannot print safely.');
  const rest = hiddenValue({ externalId: id, expiresAt, scopes: granted }, io.hide) as Record<string, unknown>;
  if (io.json) {
    await io.writeOut(Buffer.from(`${JSON.stringify({ externalId: rest.externalId, token, expiresAt: rest.expiresAt, scopes: rest.scopes })}\n`));
    return 0;
  }
  await io.writeOut(Buffer.from(`${token}\n`));
  io.note(`It works until ${rest.expiresAt} for ${[rest.scopes].flat().join(', ')}. Treat it as a password: hand it only to that customer's browser.`);
  return 0;
}
