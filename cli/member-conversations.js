import { cleanExitCredentials } from '../typescript/src/credentialscrub.js';
import { DEFAULT_APP_URL } from './app.js';
import { AgentHostError, feedbackProblem,                                     } from '../typescript/src/index.js';
import { errorTraceId, withTrace } from '../typescript/src/stream.js';
import { classify, HopscotchDown, need, teamStartInput, UsageError } from './errors.js';
import { stripTerminalControls } from './hidden.js';
import { resolveAgent } from './names.js';
import { boardLine, answerInHoppy, askAgainInHoppyText, feedbackText, hideTeamCredentials, isExpiredQuestion, QUESTION_EXPIRED_LINE, teamListText, teamAllMessagesText, teamMessagesText, teamOutput, teamScreenText, teamSendText, teamSessionLine, teamSessionText } from './words.js';
import { readUnseen } from './terminal.js';
import { shellWord } from './workflow.js';
                                                                               

export async function teamCommand(
  host           , sub                    , rest          , o             , io          ,
)                  {
  const { emit } = io;
  if (sub === 'board') {
    const [action, id, value] = rest;
    if (action === 'list' && rest.length === 1) {
      const result = await host.board.list();
      emit(result, result.tasks.map(boardLine).join('\n') || 'No tasks.');
    } else if (action === 'create' && id && value && rest.length === 3) {
      const result = await host.board.create({ agentId: id, title: value });
      emit(result, boardLine(result.task));
    } else if (action === 'update' && id && rest.length === 3 && (value === 'todo' || value === 'doing' || value === 'done')) {
      const result = await host.board.update(id, { status: value });
      emit(result, boardLine(result.task));
    } else if (action === 'delete' && id && rest.length === 2) {
      if (!o.force) throw new UsageError('Use --force to delete the task permanently.');
      await host.board.delete(id);
      emit(null, 'Task deleted.');
    } else {
      throw new UsageError('Use team board list, create <agentId> <title>, update <taskId> todo|doing|done, or delete <taskId> --force.');
    }
    return 0;
  }
  const [given, target, ...text] = rest;
  const hoppy = need(given, 'the Hoppy name or ID');
  const team = host.agents.team;
  const teamAgent = () => resolveAgent(host, hoppy, io.hideTeam ?? hideTeamCredentials);
  let wakeNote                    ;
  const readTeam = async                                                    (
    id        , read                  ,
  )             => {
    const first = await read();
    if (o['no-wake'] || !('asleep' in first) || first.asleep !== true) return first;
    try {
      const { state } = await host.agents.get(id);
      if (state !== 'paused') {
        wakeNote = `This Hoppy is in deep sleep. Run: hoppy wake ${shellWord(id)}`;
        return first;
      }
      await host.agents.wake(id);
    } catch (error) {
      const { message } = classify(error);
      wakeNote = `Could not wake this Hoppy. ${teamOutput(io.hide(message))}`;
      return first;
    }
    return read();
  };
  if (sub === 'list') {
    if (target !== undefined) throw new UsageError('team list takes a Hoppy name or ID');
    const id = await teamAgent();
    const value = await readTeam(id, () => team.list(id));
    emit(value, teamListText(value));
  } else if (sub === 'start') {
    if (text.length) throw new UsageError('Quote a harness name that contains a space, or use its ID.');
    const input = teamStartInput(target, o.role, o.folder, o.starter);
    const value = await team.start(await teamAgent(), input);
    emit(value, `Started team session ${teamSessionLine(value)}`);
  } else if (sub === 'messages' && target === undefined) {
    const limit = o.limit === undefined ? undefined : Number(o.limit);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 200)) throw new UsageError('--limit must be an integer from 1 to 200');
    const id = await teamAgent();
    const list = await readTeam(id, () => team.list(id));
    const helpers = list.enabled && !list.asleep && !list.unavailable ? list.sessions : [];
    const reads = await Promise.all(helpers.map(async (session) => {
      try {
        const { messages, asleep } = await team.messages(id, session.id);
        return { session, messages: limit === undefined ? messages : messages.slice(-limit), asleep };
      } catch (error) {
        return { session, error: error instanceof Error ? error.message : 'could not read this helper' };
      }
    }));
    const value = Object.fromEntries(reads.map((r) => {
      const { id, name, role, status, startedAt, statusAt } = r.session;
      return [id, {
        name: name ?? role, status, startedAt, statusAt,
        ...('error' in r ? { error: r.error } : { messages: r.messages, ...(r.asleep ? { asleep: true } : {}) }),
      }];
    }));
    emit(list.enabled && !list.asleep && !list.unavailable ? value : list, teamAllMessagesText(list, reads));
  } else {
    const chatId = need(target, 'the chat ID');
    if (sub !== 'send' && text.length) throw new UsageError(`team ${sub} takes a Hoppy name or ID and a chat ID`);
    const message = sub === 'send' ? need(text.join(' '), 'the message') : '';
    const id = await teamAgent();
    switch (sub) {
      case 'send': {
        const value = await team.send(id, chatId, message);
        emit(value, teamSendText(chatId, value));
        break;
      }
      case 'messages': {
        const value = await readTeam(id, () => team.messages(id, chatId));
        emit(value, teamMessagesText(value));
        break;
      }
      case 'screen': {
        const value = await readTeam(id, () => team.screen(id, chatId));
        emit(value, teamScreenText(value));
        break;
      }
      case 'stop': {
        const value = await team.stop(id, chatId);
        emit(value, `Stopped team session ${teamSessionText(value)}`);
        break;
      }
    }
  }
  if (wakeNote) io.note(stripTerminalControls(wakeNote.replace(/\s+/g, ' ').trim()));
  return 0;
}

export async function showConversation(
  host           , rest          , o             ,
  agentOf             , emit                  ,
)                  {
  if (rest.length !== 2) throw new UsageError('conversations show takes an agent and a conversation id');
  if (o.cursor !== undefined || o.after !== undefined) throw new UsageError('Use --limit to read more messages with conversations show.');
  const limit = o.limit === undefined ? undefined : Number(o.limit);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 2000)) {
    throw new UsageError('--limit must be an integer from 1 to 2000');
  }
  const conversationId = need(rest[1], 'the conversation id');
  const detail = await host.conversations.get(await agentOf(rest[0]), conversationId, limit);
  const lines = detail.messages.map((message) => {
    const { author, role } = message;
    let fallback = 'Member';
    if (author?.kind === 'agent') fallback = author.agentId ? `Agent ${author.agentId}` : 'Agent';
    else if (!author && role === 'agent') fallback = 'Hoppy';
    const name = author?.name || fallback;
    return `${name}${message.source ? ` (${message.source})` : ''}: ${message.text}`;
  });
  emit(detail, lines.join('\n') || 'No messages.');
  return 0;
}

export async function feedbackCommand(
  host           , agent                    , rest          , o             ,
  agentOf             , emit                  ,
)                  {
  const messageId = need(rest[0], 'the message id');
  const way = rest[1];
  if (rest.length > 2) throw new UsageError('feedback takes an agent, a message id and then up or down');
  if (o.clear && (way !== undefined || o.reason?.length)) throw new UsageError('--clear takes no up, down or --reason');
  if (way === undefined && o.reason?.length) throw new UsageError('--reason goes with down');
  if (way !== undefined && way !== 'up' && way !== 'down') throw new UsageError('feedback takes up or down');
  const input = way === undefined ? undefined : {
    value: way === 'up' ? 1          : -1         ,
    reasons: o.reason                                ,
  };
  const problem = input && feedbackProblem(input);
  if (problem) throw new UsageError(problem);
  const agentId = await agentOf(agent);
  if (o.clear) {
    await host.agents.feedback.delete(agentId, messageId);
    emit({ agentId, messageId, cleared: true }, `cleared your feedback on message ${messageId}`);
  } else if (input) {
    const saved = await host.agents.feedback.put(agentId, messageId, input);
    emit(saved, `saved: ${feedbackText(saved)}`);
  } else {
    const got = await host.agents.feedback.get(agentId, messageId);
    emit(got, feedbackText(got));
  }
  return 0;
}

export async function answerCommand(
  host           , agent                    , rest          , o             ,
  agentOf             , io          ,
)                  {
  const { emit } = io;
  const safeToShow = (value        ) => io.hide(value) === value && cleanExitCredentials(value) === value;
  const usableId = (value         )                  => typeof value === 'string' && !!value.trim() &&
    value.isWellFormed() && !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value) && safeToShow(value);
  const messageId = need(rest[0], 'the message id');
  if (!usableId(messageId) || messageId === '.' || messageId === '..') throw new UsageError('Give a valid message ID.');
  if (o.typed) {
    if (!usableId(agent) || !/^[A-Za-z0-9_-]+$/.test(agent) || !usableId(o.question) ||
        rest.length !== 1 || o.input !== undefined || o.yes)
      throw new UsageError('Use answer <agent ID> <message ID> --question <ID> --typed. Give the answer on stdin.');
    const input = process.stdin.isTTY
      ? await readUnseen('Answer (hidden): ')
      : (await io.readStdin()).toString('utf8').replace(/\r?\n$/, '');
    await host.agents.answerInput(agent, messageId, o.question, input);
    emit({ accepted: true }, 'Answer accepted.');
    return 0;
  }
  let agentId;
  let record;
  try {
    agentId = await agentOf(agent);
    if (!usableId(agentId) || !/^[A-Za-z0-9_-]+$/.test(agentId)) throw new UsageError('Give a valid agent ID.');
    record = await host.agents.message(agentId, messageId);
  } catch (error) {
    if (error instanceof UsageError) throw error;
    if (error instanceof AgentHostError && error.status === 404 && error.code === 'agent_not_found')
      throw new AgentHostError(404, error.code, usableId(agent) ? `no agent ${agent.slice(0, 64)}` : 'no such agent', undefined, null, error.traceId);
    if (error instanceof AgentHostError) throw new AgentHostError(error.status, 'chat_read_failed', 'Could not read the waiting message.', undefined, null, error.traceId);
    throw withTrace(new HopscotchDown('Could not reach the brain to read the waiting message.'), errorTraceId(error));
  }
  const state = record?.status;
  const withoutQuestion = state === 'done' || state === 'failed' || state === 'running';
  if (record?.messageId !== messageId || (record.agentId !== agentId && !(withoutQuestion && record.agentId === undefined)))
    throw new AgentHostError(502, 'bad_answer', 'The chat record does not match the requested agent and message.');
  const conversationId = usableId(record.conversationId) ? record.conversationId : null;
  const link = conversationId ? answerInHoppy(agentId, messageId, conversationId, io.hide, DEFAULT_APP_URL) : null;
  const answerUrl = link && safeToShow(link) ? link : null;
  if (isExpiredQuestion(record)) {
    const error = { status: 409, code: 'question_not_pending', message: QUESTION_EXPIRED_LINE };
    io.note(`hoppy: ${error.message} (${error.status} ${error.code})\n${askAgainInHoppyText(answerUrl)}`);
    if (io.json) emit({ ...(answerUrl ? { answerUrl } : {}), error }, '');
    return 1;
  }
  if (state !== 'waiting' || !usableId(record.question?.questionId)) {
    const error = { status: 409, code: 'question_not_pending', message: 'The message has no waiting question.' };
    if (!withoutQuestion || !answerUrl) throw new AgentHostError(error.status, error.code, error.message);
    io.note(`hoppy: ${error.message} (${error.status} ${error.code})\n${answerUrl}`);
    if (io.json) emit({ answerUrl, error }, '');
    return 1;
  }
  if (!conversationId) throw new AgentHostError(502, 'bad_answer', 'The chat record has no usable conversation ID.');
  if (link && !answerUrl) throw new AgentHostError(502, 'bad_answer', 'The chat record has no usable conversation link.');
  const handoff = answerUrl ?? 'Open your Hoppy app to answer.';
  if (rest.length > 1 || o.question !== undefined || o.input !== undefined || o.yes) {
    const message = 'Choose your answer in Hoppy.';
    io.note(`hoppy: ${message}\n${handoff}`);
    if (io.json) emit({ answerUrl, error: { status: 0, code: 'usage', message } }, '');
    return 2;
  }
  emit({ answerUrl }, answerUrl ? `Open this conversation in Hoppy to answer:\n${answerUrl}` : handoff);
  return 0;
}
