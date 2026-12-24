
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  AgentHostError,
  BUILDER_MILESTONE_LABELS,
  checkFileUploadSize,
                        
  madeFiles,
  newBatchId,
  workflowRunEnded,
                 
              
                  
                      
                              
                      
                             
                       
                     
                       
                   
                       
                        
                       
                    
} from '../typescript/src/index.js';
import { classify } from './errors.js';
import {             realClock } from '../typescript/src/wire.js';
import { twoPlaces } from '../typescript/src/money.js';
import { beginRun, readRunCost } from './workflow-run.js';

const WF_ID = /^wf_[0-9a-f]{16}$/;

export const WORKFLOW_SUBCOMMANDS = [
  'templates', 'ls', 'list', 'new', 'create', 'show', 'rename', 'owner', 'rm', 'delete', 'setup', 'put', 'get', 'run', 'runs', 'cancel',
  'test', 'versions', 'save', 'restore', 'build', 'apply', 'discard', 'undo', 'sample',
  'folder', 'budget', 'schedule', 'pending', 'estimate', 'pull', 'push', 'inputs',
];

const RESULT_SUBCOMMANDS = ['get', 'show', 'ls', 'list', 'cancel', 'rm', 'delete', 'file'];

export const WORKFLOW_HELP = `  workflow templates             the templates a workflow can start from
  workflow ls                    the account's workflows (or list)
  workflow new                   make one (or create); --template <id> saves its first version,
                                 already marked tested from the template (--name, --owner <agent>)
  workflow show <workflow>       one workflow: its saved spec, computers, versions and runs
                                 --runs active reads queued and running records
  workflow rename <workflow> <name>   give it another name
  workflow owner <workflow> <agent>   name the Hoppy responsible for it (from a key, a
                                 member confirms it in Hoppy)
  workflow rm <workflow>         delete it with its computers, files and runs (or delete)
  workflow setup <workflow>      make a failed computer again
  workflow build <workflow> [words]   with words, tell the builder what to make and print its
                                 reply and proposal; without, wake the builder and show it;
                                 --message <id> reads that message's reply later (--wait
                                 follows it while it still runs)
  workflow apply <workflow> [proposal]   make the builder's proposal the draft (discard and
                                 undo take the same form)
  workflow sample add <workflow> <file>   a file the draft is tested on (--expect <sorter group>)
  workflow sample rm <workflow> <name>    take one away
  workflow test <workflow>       test the saved version on the template's examples; --draft
                                 tests the draft on the samples (--fix sends the last check);
                                 --wait waits for its end, as run does; --draft --save waits
                                 and saves the next version when it passed; --approval
                                 approved|rejected is what its approval steps answer
  workflow save <workflow>       save the tested draft as the next version
  workflow versions <workflow> [n]   its versions, or one with its spec
  workflow restore <workflow> <n>    copy version n into the draft
  workflow put <workflow> <file>...  send files into a batch (--batch <id>, made when left out)
  workflow run <workflow> <file>...  send the files and start a run on them (--batch <id> to
                                 run on files already sent); --wait waits for its end (at most
                                 --timeout seconds, or --wait <seconds>), then prints its trail
  workflow run <workflow> --input name=value   run a workflow started by run inputs (no files;
                                 omitted inputs take their defaults if set; name:=5 is always a number)
                                 --expected-version <n> requires that saved version
  workflow run show <workflow> <run>  a run and its trail (--since <seq>, cost if permitted)
  workflow runs <workflow>       its runs, newest first (--limit <n>)
  workflow cancel <workflow> <run>   stop a run
  workflow get <workflow> <run> <path> [file]   download a run's file (- writes stdout);
                                 --sample <name> or --example <name> in place of run and path
  workflow inputs <workflow> <name[:number][=default]>...   make the draft start from run
                                 inputs (none: take files again)
  workflow folder ls <workflow> [path]   the names in its lasting folder, 1,000 a page
                                 (--after <name> for the next page)
  workflow folder get <workflow> <path> [file]   download a folder file (- writes stdout)
  workflow folder rm <workflow> <path>   delete a file (-r: a folder and all under it)
  workflow folder set <workflow> <name>   name the draft's lasting folder (none: keep none)
  workflow budget <workflow>     its budgets; --per-run, --per-day, --day-runs and --helpers N|auto set them
                                 (a number, or default)
  workflow schedule <workflow> "<cron>"   run it on a cron (--tz America/Toronto, --overlap
                                 skip or queue_one, --input); from a key it waits for a member
  workflow schedule show|rm|pause|resume|next <workflow>   read, remove, pause, resume, or the
                                 next fires (--limit <n>)
  workflow pending [--limit N] [--after CURSOR]   pending changes across the workspace
  workflow pending <workflow> [id]   changes a key proposed, and runs waiting for an approval,
                                 each waiting for a member in Hoppy; with an id, that one in any state
  workflow estimate <workflow>   the most a run may use, in tokens and minutes (--input)
  workflow pull <workflow> [file]   the draft as a spec, with its hash (- or none: stdout)
  workflow push <workflow> <file>   set the draft from a spec file; a pulled file is refused
                                 over a newer draft unless --force
`;

export const RESULT_HELP = `  result "<goal>"                one result made on the web, no workflow (--input name=value,
                                 --check <rules>, --returns csv, --idempotency-key); it costs
                                 model credit; --wait waits for its end
  result get <id>                read one, never starting one (--wait waits for its end,
                                 --out <dir> downloads the files it made)
  result ls                      the account's results, newest first (--limit <n>)
  result cancel <id>             stop one
  result rm <id>                 delete one (also delete): stopped first, then its files and
                                 record; the last one also takes the hidden computers
  result file <id> <path> [file]   download one file it made (- writes stdout)
`;

/** Normalizes a bare --wait for workflow and result commands without treating a flag value as the command. */
export function waitFlag(argv          , valued                     )           {
  let command                    ;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('-')) {
      command = a;
      break;
    }
    if (a.startsWith('--') && !a.includes('=') && valued.has(a.slice(2))) i++;
  }
  if (command !== 'workflow' && command !== 'result') return argv;
  return argv.map((a, i) => (a === '--wait' && !/^[0-9]+$/.test(argv[i + 1] ?? '') ? '--wait=end' : a));
}

const NUMBER = /^-?[0-9]+(\.[0-9]+)?$/;

/** Parses name=value using the declared type. name:=value always asks for a number. Without declarations, numeric text becomes a number. */
export function inputsOf(given          , io                           , declared                         = null)                                  {
  const out                                  = {};
  for (const g of given) {
    const at = g.indexOf('=');
    if (at < 1) throw io.usage(`--input takes name=value, not ${g}`);
    const asNumber = g[at - 1] === ':';
    const name = g.slice(0, asNumber ? at - 1 : at);
    const value = g.slice(at + 1);
    if (!name) throw io.usage(`--input takes name=value, not ${g}`);
    const numeric = NUMBER.test(value);
    if (asNumber && !numeric) throw io.usage(`--input ${name}:= takes a number, not ${value}`);
    const useNumber = asNumber || !declared || declared.find((d) => d.name === name)?.type === 'number';
    out[name] = useNumber && numeric ? Number(value) : value;
  }
  return out;
}

async function savedInputs(host           , workflowId        )                                       {
  try {
    return (await host.workflows.get(workflowId)).spec?.inputs;
  } catch {
    return undefined;
  }
}

/** Resolves a workflow id or exact name. Ambiguous names fail. An unavailable list or a missing name leaves the input as given. */
export async function resolveWorkflow(host           , given        )                  {
  if (WF_ID.test(given)) return given;
  let workflows                   ;
  try {
    workflows = await host.workflows.list();
  } catch (error) {
    const { status, kind } = classify(error);
    if (status === 403 || status === 501 || (status === 503 && kind === 'refused')) return given;
    throw error;
  }
  if (workflows.some((w) => w.id === given)) return given;
  const named = workflows.filter((w) => w.name === given);
  if (named.length > 1)
    throw new AgentHostError(409, 'workflow_name_ambiguous', `${named.length} workflows are named ${given}: ${named.map((w) => w.id).join(', ')}; give the id instead`);
  return named[0]?.id ?? given;
}

                                                        
const proposalOf = (v                                            ) => (v?.proposal                               ) ?? null;

/** Returns the service's refusal when there is no proposal to apply. */
export const noProposal = (ask        ) => new AgentHostError(409, 'no_proposal', `There is no suggestion to apply; ask the builder with ${ask}.`);

export const usageLine = (cost                                    , costError         ) =>
  cost ? `used ${cost.tokens} tokens${cost.settled ? '' : ' so far (provisional until late usage lands; read it again in a few minutes)'}` : costError ?? null;

export function costLine(cost                                    , costError         )                {
  if (!cost) return costError ?? null;
  const credit = cost.credit;
  const total = credit?.status === 'settled' ? twoPlaces(credit.total) : null;
  const charge = costError ? 'Charge could not be read'
    : total !== null ? `Charge: ${total}`
    : credit?.status === 'pending' ? 'Charge not settled yet'
    : credit ? 'Charge could not be read'
    : 'Charge not shown to API keys. Monthly totals are in Hoppy, Billing.';
  const minutes = Math.floor(cost.activeMs / 60_000);
  const seconds = (cost.activeMs % 60_000) / 1_000;
  return `${usageLine(cost)}. Active time: ${minutes ? `${minutes} min ` : ''}${seconds} s. ${charge}`;
}

export const inputsLine = (run             ) => {
  const given = run.inputs && typeof run.inputs === 'object' ? Object.entries(run.inputs) : [];
  return given.length ? `inputs: ${given.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}` : null;
};

const madeLines = (run             ) => madeFiles(run).map((f) => `made ${f.path} (${f.size} bytes)`);

function changeWords(change         )         {
  const out           = [];
  const walk = (v         , path          ) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) {
      for (const [k, x] of Object.entries(v)) walk(x, [...path, k]);
      return;
    }
    const words = path.map((k) => k.replace(/([A-Z])/g, ' $1').toLowerCase()).join(' ');
    const shown = v === null ? 'default' : typeof v === 'string' ? v : JSON.stringify(v);
    out.push(words ? `${words} ${shown}` : shown);
  };
  walk(change, []);
  return out.join('; ');
}

export function workspacePendingText(page                                                                         )         {
  const lines = page.pending.map((p) => `${p.id}  ${p.workflowId}  ${JSON.stringify(p.workflowName)}  ${p.kind}  ${p.state}  ${p.createdAt}`);
  if (page.nextCursor) lines.push(`Next page: hoppy workflow pending --after ${page.nextCursor}`);
  return lines.join('\n') || 'Nothing pending.';
}

export const pendingLine = (p                 ) => {
  const headline = p.kind === 'approval' ? (p.change                                 )?.headline : undefined;
  if (typeof headline === 'string') return `${p.id}  approval  ${p.state}  ${JSON.stringify(headline)} (asked ${p.createdAt}${p.state === 'pending' ? '; a member approves or rejects it in Hoppy' : p.decidedAt ? `, ${p.state} ${p.decidedAt}` : ''})`;
  return `${p.id}  ${p.kind}  ${p.state}  ${changeWords(p.change)}  (proposed ${p.createdAt}${p.state === 'pending' ? '; a member confirms it in Hoppy' : p.decidedAt ? `, ${p.state} ${p.decidedAt}` : ''})`;
};

export const shellWord = (s        ) => (/^[A-Za-z0-9_./:=@%+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

export function folderTail(workflowId        , f                , path        )           {
  const lines = f.entries.flatMap((e) => e.pathRef ? [`Open ${e.name}: hoppy workflow folder ls ${workflowId} ${shellWord(e.pathRef)}`] : []);
  lines.push(`the folder uses ${f.used} of ${f.quota} bytes`);
  const after = f.nextAfter ?? f.entries.at(-1)?.name;
  if (f.more && after) {
    const at = path ? ` ${shellWord(path)}` : '';
    lines.push(`first ${f.entries.length} of ${f.total} names; next page: hoppy workflow folder ls ${workflowId}${at} --after ${shellWord(after)}`);
  }
  return lines;
}

export const deletedLine = (d                       ) => `deleted ${d.path}: ${d.files} file${d.files === 1 ? '' : 's'}, ${d.bytes} bytes; the folder uses ${d.used} of ${d.quota} bytes`;

export const runState = (r             , gap = '  ') => `${r.status}${r.error ? `: ${r.error}` : ''}${typeof r.now === 'string' && r.now ? `${gap}(${r.now})` : ''}`;
export const savedWords = (w                                       , prefix        ) => (w.savedVersion === null ? 'not saved' : `${prefix}${w.savedVersion}`);
export const versionLine = (v                ) => `v${v.n}  ${v.tested ? 'tested' : 'not tested'}  ${v.createdAt}`;
const runLine = (r             ) => `${r.id}  ${r.mode}  ${runState(r)}`;
const summaryLine = (w                 ) => `${w.id}  ${savedWords(w, 'v')}  ${w.lastRun ? `last run ${w.lastRun.status}` : 'no runs'}  ${w.name}${w.owner ? `  (${w.owner.name})` : ''}`;
const viewText = (v              ) =>
  [
    summaryLine(v.workflow),
    `template: ${v.workflow.template ?? 'none'}`,
    `computers: ${Object.entries(v.computers ?? {}).map(([k, c]) => `${k} ${(c                      )?.state ?? 'none'}`).join(', ') || 'none'}`,
    `versions: ${v.versions?.length ?? 0}`,
    ...(v.runs?.length ? ['latest runs:', ...v.runs.map((r) => `  ${runLine(r)}`)] : []),
    ...(v.moreActive ? ['More runs are active.'] : []),
  ].join('\n');
const trailLine = (t                         ) => [
  `${t.seq}  ${t.file ?? t.item ?? ''}  ${t.step ?? ''}  ${t.status ?? ''}${t.note ? `  ${t.note}` : ''}${t.messageId ? `  ${t.messageId}${t.agent ? ` on ${t.agent}` : ''}` : ''}`,
  ...(Array.isArray(t.tools) ? (t.tools                                          ).map((x) => `    ${String(x.tool ?? '')}${x.detail ? `  ${String(x.detail)}` : ''}`) : []),
].join('\n');
const buildText = (workflowId        , r                        ) => {
  const p = proposalOf(r);
  const reply = r.status === 'failed' ? `failed: ${String(r.error ?? 'no reason given')}` : r.status === 'running' ? `still working; check again with hoppy workflow build ${workflowId} --message ${r.messageId}` : String(r.response ?? '');
  return [reply, ...(p ? ['', `proposal ${p.messageId}:`, ...(p.lines ?? []).map((l) => `  ${l}`), 'apply it with hoppy workflow apply <workflow>'] : [])].join('\n');
};
const resultText = (r            ) => [runLine(r.result), ...madeLines(r.result), ...[usageLine(r.result.cost)].filter((x) => x !== null), ...r.trail.map(trailLine)].join('\n');

                          
                
                                               
                               
                                    
                                                 
                                                                     
                                       
                                                              
                
  

                      
                
                    
                 
                  
                   
                  
                  
                
                    
                
                 
                 
                 
                 
                
                   
                   
                  
                      
                   
              
                   
               
                             
                              
                 
                     
                     
                      
                   
  

const FILE_TYPE_OF                           = {
  images: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'bmp'], pdfs: ['pdf'], docs: ['docx', 'doc', 'odt', 'rtf'], sheets: ['csv', 'tsv', 'xlsx', 'xls', 'ods'],
  audio: ['mp3', 'wav', 'm4a', 'flac', 'ogg'], text: ['txt', 'md', 'log', 'json', 'xml', 'yaml', 'yml'], video: ['mp4', 'mov', 'webm'],
};
/** Resolves a file type or extension, or returns null for an unknown name. */
export function returnsFor(given        )                                                    {
  if (FILE_TYPE_OF[given]) return { type: given, formats: null };
  const ext = given.replace(/^\./, '').toLowerCase();
  const type = Object.keys(FILE_TYPE_OF).find((t) => FILE_TYPE_OF[t].includes(ext));
  return type ? { type, formats: [ext] } : null;
}
export const RETURNS_WORDS = `a file type (${Object.keys(FILE_TYPE_OF).join(', ')}) or one of their extensions, such as csv`;
function returnsOf(given        , io                           )                                             {
  const r = returnsFor(given);
  if (!r) throw io.usage(`--returns is ${RETURNS_WORDS}, not ${given}`);
  return r;
}

// Refuse read-only goals before starting work that costs model credit.
const READ_GOAL = /^\s*(get|show|read|status|wait|follow|fetch|cancel|result)\s+(wfr_[0-9a-f]{16})\s*$/i;

async function saveBytes(local        , bytes                           , force         , io            )                                                    {
  if (local === '-' && io.json) throw io.usage('writing to stdout prints the bytes, so it cannot print --json too; give a local file');
  if (local !== '-' && !force && existsSync(local)) throw io.usage(`${local} exists; give --force to replace it`);
  const b = await bytes();
  if (local === '-') {
    await io.writeOut(b);
    return null;
  }
  try {
    writeFileSync(local, b, { flag: force ? 'w' : 'wx' });
  } catch (e) {
    const code = (e                         ).code;
    if (code === 'EEXIST') throw io.usage(`${local} exists; give --force to replace it`);
    throw io.usage(`could not write ${local} (${code ?? (e         ).message})`);
  }
  return { size: b.length, savedTo: local };
}

const waitSeconds = (f               ) => f.wait === undefined ? null : f.wait === 'end' ? (f.timeout ?? 900) : Number(f.wait);

/** Starts a result from a goal or dispatches a command for an existing result. */
export async function resultCommand(host           , args          , f                                                      , io            )                  {
  const seconds = waitSeconds(f);
  if (RESULT_SUBCOMMANDS.includes(args[0] ?? '')) return resultRead(host, args[0], args.slice(1), f, seconds, io);
  const goal = args.join(' ').trim();
  if (!goal) throw io.usage('result needs the goal, such as hoppy result "the five largest US banks by assets as a CSV"');
  const read = READ_GOAL.exec(goal);
  if (read) throw io.usage(`that reads a result rather than asking for one: hoppy result get ${read[2]}`);
  const result = await host.results.create(
    { goal, ...(f.input?.length ? { inputs: inputsOf(f.input, io, []) } : {}), ...(f.check ? { check: { rules: f.check } } : {}), ...(f.returns ? { returns: returnsOf(f.returns, io) } : {}) },
    { idempotencyKey: f['idempotency-key'] ?? `result-${newBatchId()}` },
  );
  if (seconds === null) {
    io.emit({ result }, `started result ${result.id} (${result.status}); hoppy result get ${result.id} --wait waits for it`);
    return 0;
  }
  io.note(`result ${result.id} started; waiting for its end (Ctrl-C stops waiting, it goes on)`);
  return showResult(host, result.id, seconds, f, io, (latest) =>
    `result ${latest.id} is still ${latest.status}; hoppy result get ${latest.id} --wait goes on waiting`);
}

async function showResult(host           , id        , seconds               , f               , io            , timeoutText                                  )                  {
  try {
    const r = seconds === null ? await host.results.whole(id) : await host.results.follow(id, { timeoutMs: seconds * 1000, pollMs: 2000 });
    const saved = f.out ? await saveMade(host, r.result, f.out, !!f.force, io) : [];
    const lines = [resultText(r), ...saved.map((s) => `saved ${s.size} bytes to ${s.savedTo}`)];
    if (seconds === null && !workflowRunEnded(r.result.status)) lines.push(`it is still ${r.result.status}; --wait waits for its end`);
    io.emit({ ...r, ...(f.out ? { saved } : {}) }, lines.join('\n'));
    return seconds === null || r.result.status === 'done' ? 0 : 1;
  } catch (e) {
    if (seconds === null || !(e instanceof AgentHostError) || e.code !== 'result_timeout') throw e;
    const { result } = await host.results.get(id);
    io.emit({ result, trail: [], waitedOut: true }, timeoutText?.(result) ?? `result ${id} is still ${result.status}`);
    return 3;
  }
}

async function saveMade(host           , result             , dir        , force         , io            ) {
  mkdirSync(dir, { recursive: true });
  const saved                                                    = [];
  for (const m of madeFiles(result)) {
    const s = await saveBytes(join(dir, basename(m.path)), () => host.results.file(result.id, m.path), force, io);
    if (s) saved.push({ path: m.path, ...s });
  }
  return saved;
}

async function resultRead(host           , verb        , args          , f               , seconds               , io            )                  {
  const id = () => {
    if (!args[0]) throw io.usage(`result ${verb} needs the result id (wfr_ and 16 hex characters); a goal that starts with "${verb}" goes in quotes`);
    return args[0];
  };
  switch (verb) {
    case 'ls':
    case 'list': {
      const limit = f.limit === undefined ? undefined : Number(f.limit);
      if (limit !== undefined && !Number.isInteger(limit)) throw io.usage(`--limit is a whole number, not ${f.limit}`);
      const results = await host.results.list(limit);
      io.emit({ results }, results.length ? results.map(runLine).join('\n') : 'no results');
      return 0;
    }
    case 'cancel': {
      const result = await host.results.cancel(id());
      io.emit({ result }, runLine(result));
      return 0;
    }
    case 'rm':
    case 'delete': {
      const rid = id();
      await host.results.delete(rid);
      io.emit({ resultId: rid, deleted: true }, `deleted ${rid}`);
      return 0;
    }
    case 'file': {
      const rid = id();
      const path = args[1];
      if (!path) throw io.usage('result file needs the path of a file it made, as hoppy result get lists it (such as result/out/banks.csv)');
      const saved = await saveBytes(args[2] ?? basename(path), () => host.results.file(rid, path), !!f.force, io);
      if (saved) io.emit({ resultId: rid, path, ...saved }, `saved ${saved.size} bytes to ${saved.savedTo}`);
      return 0;
    }
    default:
      return showResult(host, id(), seconds, f, io);
  }
}

function inputSpec(given        , io                           )                {
  const m = /^([a-z][a-z0-9_]{0,31})(?::(text|number))?(?:=(.*))?$/.exec(given);
  if (!m) throw io.usage(`an input is name, name=default, name:number or name:number=default (lower case letters, digits and _), not ${given}`);
  return { name: m[1], type: (m[2]                                 ) ?? 'text', default: m[3] ?? null };
}

/** Runs a workflow command and returns its CLI exit code. */
export async function workflowCommand(host           , sub        , args          , f               , io            )                  {
  const need = (v                    , what        ) => {
    if (!v) throw io.usage(`${what} is missing`);
    return v;
  };
  const wf = async (given                    ) => resolveWorkflow(host, need(given, 'the workflow id or name'));
  const whole = (v                    , what        ) => {
    if (v === undefined) return undefined;
    if (!/^[0-9]+$/.test(v)) throw io.usage(`${what} is a whole number, not ${v}`);
    return Number(v);
  };
  const unreadable = (local        , e         ) =>
    io.usage(`could not read ${local} (${(e                         ).code ?? (e         ).message})`);
  const checkFiles = (paths          ) => {
    if (!io.localSize) return;
    for (const local of paths) {
      let size        ;
      try {
        size = io.localSize(local);
      } catch (e) {
        throw unreadable(local, e);
      }
      checkFileUploadSize(size);
    }
  };
  const fileBytes = async (local        , upload = false) => {
    try {
      return await io.readLocal(local, upload);
    } catch (e) {
      if (e instanceof AgentHostError) throw e;
      throw unreadable(local, e);
    }
  };
  const ended = (run             ) => (run.status === 'done' ? 0 : 1);
  const inputsFor = async (id        ) => (f.input?.length ? inputsOf(f.input, io, (await savedInputs(host, id)) ?? null) : undefined);

  switch (sub) {
    case 'templates': {
      const t = await host.workflows.templates();
      io.emit(t, t.templates.length ? t.templates.map((x) => `${x.id}  ${x.name}${x.line ? `  ${x.line}` : ''}`).join('\n') : 'no templates');
      return 0;
    }
    case 'ls':
    case 'list': {
      const workflows = await host.workflows.list();
      io.emit({ workflows }, workflows.length ? workflows.map(summaryLine).join('\n') : 'no workflows');
      return 0;
    }
    case 'new':
    case 'create': {
      const v = await host.workflows.create({ ...(f.name !== undefined ? { name: f.name } : {}), ...(f.template ? { template: f.template } : {}), ...(f.owner !== undefined ? { ownerAgentId: f.owner } : {}) });
      io.emit(v, `made ${summaryLine(v.workflow)}`);
      return 0;
    }
    case 'owner': {
      const id = await wf(args[0]);
      const out = await host.workflows.setOwner(id, need(args[1], 'the Hoppy'));
      if ('pending' in out) io.emit({ workflowId: id, pending: out.pending }, `proposed as ${out.pending.id}: the new owner applies only when a member confirms it in Hoppy`);
      else io.emit(out, `owner of ${out.workflow.id} is now ${out.workflow.owner?.name ?? 'none'}`);
      return 0;
    }
    case 'rename': {
      const id = await wf(args[0]);
      const v = await host.workflows.rename(id, need(args.slice(1).join(' ') || undefined, 'the new name'));
      io.emit(v, `renamed ${summaryLine(v.workflow)}`);
      return 0;
    }
    case 'rm':
    case 'delete': {
      const id = await wf(args[0]);
      await host.workflows.delete(id);
      io.emit({ workflowId: id, deleted: true }, `deleted ${id}`);
      return 0;
    }
    case 'show':
    case 'setup': {
      const runs = sub === 'show' ? f.runs : undefined;
      if (runs !== undefined && runs !== 'active') throw io.usage('--runs is active');
      const id = await wf(args[0]);
      const v = sub === 'show' ? await host.workflows.get(id, { runs }) : await host.workflows.setup(id);
      io.emit(v, viewText(v));
      return 0;
    }
    case 'put': {
      const files = args.slice(1);
      if (!files.length) throw io.usage('workflow put needs at least one file');
      checkFiles(files);
      const id = await wf(args[0]);
      const batch = f.batch ?? newBatchId();
      let last = { batch, files: 0, bytes: 0, names: []             };
      for (const local of files) last = await host.workflows.files.upload(id, batch, basename(local), await fileBytes(local, true));
      io.emit({ workflowId: id, ...last }, `sent ${files.length} file${files.length === 1 ? '' : 's'} into batch ${last.batch} (${last.files} in all); start a run on it with hoppy workflow run ${id} --batch ${last.batch}`);
      return 0;
    }
    case 'get': {
      const id = await wf(args[0]);
      const which         = f.sample !== undefined ? { sample: f.sample } : f.example !== undefined ? { example: f.example } : { run: need(args[1], 'the run id'), path: need(args[2], "the file's path in the run") };
      const local = (f.sample !== undefined || f.example !== undefined ? args[1] : args[3]) ?? basename('path' in which ? which.path : 'sample' in which ? which.sample : which.example);
      const saved = await saveBytes(local, () => host.workflows.files.download(id, which), !!f.force, io);
      if (saved) io.emit({ workflowId: id, ...which, ...saved }, `saved ${saved.size} bytes to ${saved.savedTo}`);
      return 0;
    }
    case 'run': {
      if (args[0] === 'show') {
        const id = await wf(args[1]);
        const page = await host.workflows.runs.get(id, need(args[2], 'the run id'), { since: whole(f.since, '--since') ?? 0 });
        const usage = await readRunCost(host, id, page.run.id);
        if (usage.cost === null && page.run.cost) usage.cost = page.run.cost;
        const lines = [runLine(page.run), inputsLine(page.run), costLine(usage.cost, usage.costError)].filter((x)              => x !== null);
        io.emit({ workflowId: id, ...page, ...usage }, [...lines, ...page.trail.map(trailLine), ...(page.more ? [`more: hoppy workflow run show ${id} ${page.run.id} --since ${page.trail.at(-1)?.seq}`] : [])].join('\n'));
        return 0;
      }
      if (f.input?.length && (f.batch !== undefined || args.length > 1))
        throw io.usage('workflow run takes files or --input, not both');
      const files = args.slice(1);
      checkFiles(files);
      const id = await wf(args[0]);
      const seconds = waitSeconds(f);
      const { run, trail, cost, costError, ended: done } = await beginRun(host, id, {
        files: files.map((local) => async () => ({ name: basename(local), data: await fileBytes(local, true) })),
        inputs: await inputsFor(id),
        batch: f.batch,
      }, {
        usage: io.usage,
        idempotencyKey: f['idempotency-key'],
        expectedVersion: whole(f['expected-version'], '--expected-version'),
        waitSeconds: seconds ?? undefined,
        onStarted: (r) => seconds !== null && io.note(`run ${r.id} started; waiting for its end (Ctrl-C stops waiting, the run goes on)`),
      });
      if (seconds === null) {
        io.emit({ workflowId: id, run }, `started run ${run.id} (${run.status}); follow it with hoppy workflow run show ${id} ${run.id}`);
        return 0;
      }
      if (!done) {
        io.emit({ workflowId: id, run, trail: [], waitedOut: true }, `run ${run.id} is still ${run.status}; hoppy workflow run show ${id} ${run.id}`);
        return 3;
      }
      io.emit({ workflowId: id, run, trail, waitedOut: false, cost, ...(costError ? { costError } : {}) }, [runLine(run), ...[inputsLine(run), usageLine(cost, costError)].filter((x)              => x !== null), ...trail.map(trailLine)].join('\n'));
      return ended(run);
    }
    case 'runs': {
      const id = await wf(args[0]);
      const runs = await host.workflows.runs.list(id, whole(f.limit, '--limit'));
      io.emit({ workflowId: id, runs }, runs.length ? runs.map(runLine).join('\n') : 'no runs');
      return 0;
    }
    case 'cancel': {
      const id = await wf(args[0]);
      const run = await host.workflows.runs.cancel(id, need(args[1], 'the run id'));
      io.emit({ workflowId: id, run }, runLine(run));
      return 0;
    }
    case 'test': {
      if (f.approval !== undefined && f.approval !== 'approved' && f.approval !== 'rejected') throw io.usage('--approval is approved or rejected');
      const approval = f.approval                                       ;
      const id = await wf(args[0]);
      const seconds = waitSeconds(f);
      if (f.save) {
        if (!f.draft) throw io.usage('workflow test --save saves a tested draft, so it needs --draft');
        try {
          const { run, version } = await host.workflows.builder.testAndSave(id, { fix: !!f.fix, approval, timeoutMs: (seconds ?? f.timeout ?? 900) * 1000 });
          io.emit({ workflowId: id, run, version }, `${runLine(run)}\n${version ? `saved version ${version.n}` : 'not saved: the test did not pass'}`);
          return version ? 0 : 1;
        } catch (e) {
          if (!(e instanceof AgentHostError) || e.code !== 'run_timeout') throw e;
          io.emit({ workflowId: id, waitedOut: true, error: e.message }, `${e.message}; nothing was saved`);
          return 3;
        }
      }
      let run = f.draft ? await host.workflows.builder.test(id, { fix: !!f.fix, approval }) : await host.workflows.test(id, { approval });
      if (seconds !== null) run = await host.workflows.runs.wait(id, run, { timeoutMs: seconds * 1000, pollMs: 2000, throwOnTimeout: false });
      const waitedOut = seconds !== null && !workflowRunEnded(run.status);
      io.emit({ workflowId: id, run, waitedOut }, `${runLine(run)}${seconds === null ? `\nfollow it with hoppy workflow run show ${id} ${run.id}` : ''}`);
      return waitedOut ? 3 : seconds === null ? 0 : ended(run);
    }
    case 'versions': {
      const id = await wf(args[0]);
      const n = whole(args[1], 'the version number');
      if (n !== undefined) {
        const version = await host.workflows.versions.get(id, n);
        io.emit({ workflowId: id, version }, JSON.stringify(version, null, 2));
        return 0;
      }
      const versions = await host.workflows.versions.list(id);
      io.emit({ workflowId: id, versions }, versions.length ? versions.map(versionLine).join('\n') : 'no versions');
      return 0;
    }
    case 'save': {
      const id = await wf(args[0]);
      const version = await host.workflows.versions.save(id);
      io.emit({ workflowId: id, version }, `saved version ${version.n}`);
      return 0;
    }
    case 'restore': {
      const id = await wf(args[0]);
      const n = whole(need(args[1], 'the version number'), 'the version number')          ;
      const builder = await host.workflows.versions.restore(id, n);
      io.emit({ workflowId: id, builder }, `version ${n} is the draft now; hoppy workflow undo ${id} takes it back`);
      return 0;
    }
    case 'build': {
      const onMilestone = (stage                  ) => {
        if (!io.json && Object.hasOwn(BUILDER_MILESTONE_LABELS, stage)) io.note(BUILDER_MILESTONE_LABELS[stage]);
      };
      const id = await wf(args[0]);
      const words = args.slice(1).join(' ');
      let reply                        ;
      if (f.message !== undefined) {
        if (words) throw io.usage('workflow build takes words or --message, not both');
        const first = await host.workflows.builder.message(id, f.message);
        reply = await host.workflows.builder.follow(id, first, { deadline: (io.clock ?? realClock).now() + (waitSeconds(f) ?? 0) * 1000, onMilestone });
      } else if (!words) {
        await host.workflows.builder.wake(id);
        const b = await host.workflows.builder.get(id);
        const p = proposalOf(b);
        io.emit({ workflowId: id, builder: b }, p ? `open proposal ${p.messageId}:\n${(p.lines ?? []).map((l) => `  ${l}`).join('\n')}` : 'the builder is awake; no proposal is open');
        return 0;
      } else {
        reply = await host.workflows.builder.sendAndFollow(id, words, { timeoutMs: (f.timeout ?? 900) * 1000, onMilestone });
      }
      io.emit({ workflowId: id, ...reply }, buildText(id, reply));
      return reply.status === 'running' ? 3 : reply.status === 'failed' ? 1 : 0;
    }
    case 'apply':
    case 'discard':
    case 'undo': {
      const id = await wf(args[0]);
      let proposal                     = args[1];
      if (sub === 'apply' && !proposal) {
        proposal = proposalOf(await host.workflows.builder.get(id))?.messageId;
        if (!proposal) throw noProposal('hoppy workflow build');
      }
      const b = await host.workflows.builder.draft(id, sub, sub === 'apply' ? proposal : undefined);
      io.emit({ workflowId: id, builder: b }, sub === 'apply' ? `applied ${proposal}; test it with hoppy workflow test ${id} --draft --wait` : sub === 'discard' ? 'discarded the proposal' : 'took the last change back');
      return 0;
    }
    case 'inputs': {
      const id = await wf(args[0]);
      const given = args.slice(1);
      if (!given.length) throw io.usage('workflow inputs needs the inputs (name, name=default, name:number=default) or none');
      const list = given.length === 1 && given[0] === 'none' ? null : given.map((g) => inputSpec(g, io));
      const d = await host.workflows.draft.setInputs(id, list);
      io.emit({ workflowId: id, ...d }, `${list ? `the draft starts from inputs: ${list.map((i) => i.name).join(', ')}` : 'the draft takes files again'}; test it with hoppy workflow test ${id} --draft --wait`);
      return 0;
    }
    case 'folder': {
      const what = args[0];
      if (!['ls', 'get', 'rm', 'set'].includes(what ?? '')) throw io.usage('workflow folder needs ls, get, rm or set');
      const id = await wf(args[1]);
      if (what === 'ls') {
        const path = args[2] ?? '';
        const listed = await host.workflows.folder.list(id, path, f.after ? { after: f.after } : {});
        const names = listed.entries.length ? listed.entries.map((e) => (e.dir ? `${e.name}/` : `${e.name}  ${e.size} bytes`)) : ['empty'];
        io.emit({ workflowId: id, ...listed }, [...names, ...folderTail(id, listed, path)].join('\n'));
        return 0;
      }
      if (what === 'set') {
        const name = need(args.slice(2).join(' ') || undefined, 'the folder name (none keeps none)');
        const d = await host.workflows.draft.setFolder(id, name === 'none' ? null : name);
        io.emit({ workflowId: id, ...d }, `${name === 'none' ? 'the draft keeps no lasting folder' : `the draft keeps its files in the folder ${name}`}; test it with hoppy workflow test ${id} --draft --wait`);
        return 0;
      }
      const path = need(args[2], "the path in the folder");
      if (what === 'rm') {
        const d = f.recursive ? await host.workflows.folder.delete(id, path) : await host.workflows.folder.deleteFile(id, path);
        io.emit({ workflowId: id, ...d }, deletedLine(d));
        return 0;
      }
      const saved = await saveBytes(args[3] ?? basename(path), () => host.workflows.folder.read(id, path), !!f.force, io);
      if (saved) io.emit({ workflowId: id, path, ...saved }, `saved ${saved.size} bytes to ${saved.savedTo}`);
      return 0;
    }
    case 'budget': {
      const id = await wf(args[0]);
      const field = (v                    , what        ) => (v === undefined ? undefined : v === 'default' ? null : (whole(v, what)          ));
      const run = field(f['per-run'], '--per-run');
      const dayTokens = field(f['per-day'], '--per-day');
      const dayRuns = field(f['day-runs'], '--day-runs');
      const helpers = f.helpers === undefined ? undefined : f.helpers === 'auto' ? 'auto' : /^[0-4]$/.test(f.helpers) ? (Number(f.helpers)                   ) : null;
      if (helpers === null) throw io.usage(`--helpers is auto or 0 to 4, not ${f.helpers}`);
      const set = run !== undefined || dayTokens !== undefined || dayRuns !== undefined || helpers !== undefined;
      const out = set
        ? await host.workflows.budget.set(id, {
          ...(run !== undefined || helpers !== undefined ? { perRun: { ...(run !== undefined ? { tokens: run } : {}), ...(helpers !== undefined ? { helpers } : {}) } } : {}),
          ...(dayTokens !== undefined || dayRuns !== undefined ? { perDay: { ...(dayTokens !== undefined ? { tokens: dayTokens } : {}), ...(dayRuns !== undefined ? { runs: dayRuns } : {}) } } : {}),
        })
        : { budget: await host.workflows.budget.get(id) };
      if (!('budget' in out)) {
        io.emit({ workflowId: id, pending: out.pending }, `proposed as ${out.pending.id} (${changeWords(out.pending.change)}): the raise applies only when a member confirms it in Hoppy`);
        return 0;
      }
      const budget = out.budget;
      io.emit({ workflowId: id, budget }, `per run: ${budget.perRun.tokens ?? 'default'} tokens; per day: ${budget.perDay.tokens ?? 'default'} tokens, ${budget.perDay.runs ?? 'default'} runs; helpers: ${budget.perRun.helpers ?? 'auto'}`);
      return 0;
    }
    case 'schedule': {
      const verbs = ['show', 'rm', 'pause', 'resume', 'next'];
      const scheduleLine = (s                  ) =>
        s.cron ? `${s.cron} (${s.timezone})${s.paused ? `, paused${s.pausedWhy ? `: ${s.pausedWhy}` : ''}` : ''}${s.next.length ? `; next: ${s.next.join(', ')}` : ''}` : 'no schedule: it runs by hand only';
      if (verbs.includes(args[0] ?? '')) {
        const id = await wf(args[1]);
        if (args[0] === 'next') {
          const next = await host.workflows.schedule.next(id, whole(f.limit, '--limit'));
          io.emit({ workflowId: id, next }, next.length ? next.join('\n') : 'no fires: there is no schedule, or it is paused');
          return 0;
        }
        if (args[0] === 'resume') {
          const out = await host.workflows.schedule.resume(id);
          io.emit({ workflowId: id, ...out }, 'pending' in out ? `proposed as ${out.pending.id}: it resumes only when a member confirms it in Hoppy` : `resumed: ${scheduleLine(out.schedule)}`);
          return 0;
        }
        const s = args[0] === 'show' ? await host.workflows.schedule.get(id) : args[0] === 'rm' ? await host.workflows.schedule.remove(id) : await host.workflows.schedule.pause(id);
        io.emit({ workflowId: id, schedule: s }, scheduleLine(s));
        return 0;
      }
      const id = await wf(args[0]);
      const cron = need(args.slice(1).join(' ') || undefined, 'the cron, such as "0 9 * * *"');
      if (f.overlap !== undefined && f.overlap !== 'skip' && f.overlap !== 'queue_one') throw io.usage('--overlap is skip or queue_one');
      const inputs = await inputsFor(id);
      const out = await host.workflows.schedule.set(id, { cron, ...(f.tz ? { timezone: f.tz } : {}), ...(f.overlap ? { overlap: f.overlap                         } : {}), ...(inputs ? { inputs } : {}) });
      io.emit({ workflowId: id, ...out }, 'pending' in out ? `proposed as ${out.pending.id}: nothing fires until a member confirms it in Hoppy` : `scheduled: ${scheduleLine(out.schedule)}`);
      return 0;
    }
    case 'pending': {
      if (!args[0]) {
        const page = await host.workflows.pending.listWorkspace({ cursor: f.after, limit: f.limit === undefined ? undefined : Number(f.limit) });
        io.emit(page, workspacePendingText(page));
        return 0;
      }
      const id = await wf(args[0]);
      if (args[1]) {
        const p = await host.workflows.pending.get(id, args[1]);
        io.emit({ workflowId: id, pending: p }, pendingLine(p));
        return 0;
      }
      const pending = await host.workflows.pending.list(id);
      io.emit({ workflowId: id, pending }, pending.length ? pending.map(pendingLine).join('\n') : 'nothing pending');
      return 0;
    }
    case 'estimate': {
      const id = await wf(args[0]);
      const inputs = await inputsFor(id);
      const estimate = await host.workflows.estimate(id, inputs ? { inputs } : {});
      const e = estimate                                                             ;
      io.emit({ workflowId: id, estimate }, `at most ${e.tokens?.max ?? 0} tokens and ${e.minutes?.max ?? 0} minutes a run`);
      return 0;
    }
    case 'pull': {
      const id = await wf(args[0]);
      const d = await host.workflows.draft.get(id);
      const local = args[1] ?? '-';
      if (local === '-') {
        io.emit({ workflowId: id, ...d }, JSON.stringify(d, null, 2));
        return 0;
      }
      if (!f.force && existsSync(local)) throw io.usage(`${local} exists; give --force to replace it`);
      try {
        writeFileSync(local, `${JSON.stringify(d, null, 2)}\n`, { flag: f.force ? 'w' : 'wx' });
      } catch (e) {
        if ((e                         ).code === 'EEXIST') throw io.usage(`${local} exists; give --force to replace it`);
        throw e;
      }
      io.emit({ workflowId: id, hash: d.hash, savedTo: local }, `saved the draft to ${local}; change it, then hoppy workflow push ${id} ${local}`);
      return 0;
    }
    case 'push': {
      const id = await wf(args[0]);
      const local = need(args[1], 'the spec file');
      let given                         ;
      try {
        given = JSON.parse(new TextDecoder().decode(await fileBytes(local)))                           ;
      } catch (e) {
        if ((e         ).name === 'SyntaxError') throw io.usage(`${local} is not JSON`);
        throw e;
      }
      const pulled = given && typeof given.draft === 'object' && typeof given.hash === 'string';
      const spec = (pulled ? given.draft : given)                           ;
      const d = await host.workflows.draft.set(id, spec, pulled && !f.force ? { ifHash: given.hash           } : {});
      io.emit({ workflowId: id, ...d }, `the draft is set; test it with hoppy workflow test ${id} --draft --wait`);
      return 0;
    }
    case 'sample': {
      const what = args[0];
      if (what !== 'add' && what !== 'rm') throw io.usage('workflow sample needs add or rm');
      const file = need(args[2], what === 'rm' ? 'the sample name' : 'the local file');
      if (what === 'add') checkFiles([file]);
      const id = await wf(args[1]);
      if (what === 'rm') {
        const name = file;
        await host.workflows.builder.samples.delete(id, name);
        io.emit({ workflowId: id, name, deleted: true }, `removed sample ${name}`);
        return 0;
      }
      const sample = await host.workflows.builder.samples.put(id, basename(file), await fileBytes(file, true), f.expect ? { expect: f.expect } : {});
      io.emit({ workflowId: id, sample }, `added sample ${basename(file)}`);
      return 0;
    }
  }
  throw io.usage(`workflow needs one of ${WORKFLOW_SUBCOMMANDS.join(', ')}`);
}
