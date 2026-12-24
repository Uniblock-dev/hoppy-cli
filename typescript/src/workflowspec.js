// The browser and published SDK both load this file, so it has no runtime imports.

export const BIDI = /[\u202a-\u202e\u2066-\u2069]/g;
export const plainName =    (name   )    => (typeof name === 'string' ? (name.replace(BIDI, '')     ) : name);
export const workflowDisplayName = (name        ) => plainName(name).trim();
const WORKFLOW_COMPUTER_PATTERN = 'wf-([0-9a-f]{16})(?:-(b|web|h[1-9][0-9]*))?';
export const WORKFLOW_COMPUTER_NAME = new RegExp(`^${WORKFLOW_COMPUTER_PATTERN}$`);
const WORKFLOW_COMPUTER_IN_TEXT = new RegExp(WORKFLOW_COMPUTER_PATTERN, 'gi');

export function hideComputerNames(text        )         {
  return text.replace(WORKFLOW_COMPUTER_IN_TEXT, '(computer name hidden)');
}

/**
 * The kinds of step there are: a script, a result (a model turn told the result wanted), or an
 * approval (a live run waits for a signed-in member's yes). A kind is on where the brain's switch
 * says so; apply() and problems() take the kinds that are on and default to script only, so a caller
 * that names none keeps every new kind off.
 */
export const STEP_KINDS = ['script', 'result', 'approval']         ;
                                                   
export const KINDS_ON_BY_DEFAULT                      = ['script'];
/** Feature switches shared by workflow readers. Helpers are a budget setting, never a spec field. */
export const SWITCHES = [...STEP_KINDS, 'rubric', 'each', 'helpers']         ;
                                               
const stepKindsOf = (on                   )             => STEP_KINDS.filter((k) => on.includes(k));
/** Where a result step runs: web is the web computer, which holds nothing private; model is the run computer, reaching only the model router. */
                                      
const NETWORKS                     = ['web', 'model'];
/** How a branch end keeps its files in the workflow's lasting folder: a dated copy each run, or each file replacing the newest copy. */
                                              
const KEEPS                  = ['folder', 'folder-latest'];
/** A run input: a value typed for a run (or fixed by a schedule), public because a web step may read it. */
                                                                                                        
                                               
/**
 * A result step's check: the shape check always runs; rules, when set, are what its built check
 * script tests; a rubric, when set, is judged by a second model after both.
 */
                                                       
/** The file a start step of a workflow started by run inputs gets: the inputs as JSON. */
export const INPUTS_FILE = 'inputs.json';
                                               
const SHAPES                   = ['sorter', 'editor', 'converter'];
/** The file types a step can ask for, by their extensions. Zip files are not taken yet. */
export const FILE_TYPES = {
  images: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'bmp'],
  pdfs: ['pdf'],
  docs: ['docx', 'doc', 'odt', 'rtf'],
  sheets: ['csv', 'tsv', 'xlsx', 'xls', 'ods'],
  audio: ['mp3', 'wav', 'm4a', 'flac', 'ogg'],
  text: ['txt', 'md', 'log', 'json', 'xml', 'yaml', 'yml'],
  video: ['mp4', 'mov', 'webm'],
}         ;
                                               
                                                                    
/** What the first bytes say a file is, as the run agent's prepare script reports it. */
                                                                        

export const OUT = 'out', CANT_TELL = 'cant_tell', REJECTED = 'rejected';
export const LIMITS = {
  steps: 10, groups: 8, groupName: 40, stepName: 60, instructions: 4000, accepts: 400, folder: 60,
  scriptBytes: 96 * 1024, specBytes: 1024 * 1024, actions: 20, blockBytes: 16 * 1024,
  checkRules: 2000, domains: 10, inputs: 10, inputText: 200, timeLimitMin: 120, timeLimitDefault: 15, eachItems: 50,
}         ;

/**
 * Where one branch of a step sends its files: the folder they are kept in (null keeps none), the
 * steps that take them next, and with keep, how they are also kept in the workflow's lasting folder.
 */
                                                                                                     
/** A built script. builtFrom is the step's hash when it was built; code is "" in every view. */
                                                                                          

                        
                                                                                                       
             
                 
               
               
                       
                                                                                                     
                  
                   
                
                                   
                        
                
                
                    
                                                                                       
                     
                                                                             
                   
                                                                                            
                        
                                                                                                                   
                 
  
/** With inputs, the workflow starts from inputs.json and accepts no uploads. */
                                                                                                                                              

/** Whether the builder needs sample files before it can test the draft. */
export function needsTestSamples(spec              )          {
  return !spec.inputs || (spec.inputs.length > 0 && spec.start.some((id) => spec.steps[id]?.kind !== 'result'));
}

                                                                                                                                                                               
                    
                                             
                                                                                                                                                                                
                                                                                                                                                                                   
                                         
                                                                                                      
                                                                 
                                                      
/** The block actions that propose a schedule or budgets: the reply reader makes each a settings card, and apply() never sees them. */
export const SET_TRIGGER = 'set_trigger', SET_BUDGET = 'set_budget';
/**
 * The budgets a member may set: a day takes at most 5,000,000
 * tokens, and a run no more than a day. The budget route and the builder's cards both hold to these.
 * helpersMax is the most helper computers an each step runs its items on at once.
 */
export const BUDGET_LIMITS = { tokensMin: 1_000, dayTokensMax: 5_000_000, dayRunsMax: 500, helpersMax: 4 }         ;
export const WORKFLOW_BUDGET_DEFAULTS = { manualTokens: 1_000_000, scheduledTokens: 200_000, dailyTokens: 2_000_000, dailyRuns: 48 }         ;
/** How many helpers an each step may use: auto (as many as it has items, up to helpersMax) or a whole number from 0 (one item at a time on the web computer) to helpersMax. */
                                                 
/** A settings card: a schedule (null for by hand only) or budgets, applied through its own route after Save. */
                          
                                                                                                                    
                                                                                                                                         
/**
 * A settings card from a block action, rebuilt from its own fields. goodZone says whether a time zone
 * is one the reader knows (the brain checks with Intl). Throws SpecError naming what is wrong.
 */
export function settingsCardOf(raw         , goodZone                          )               {
  const r = (raw ?? {})                           ;
  const whole = (v         , what        , min        , max        )                => {
    if (v === undefined || v === null) return null;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new SpecError(`${what} is a whole number from ${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}.`);
    return v;
  };
  const tokens = (v         , what        ) => whole(v, what, BUDGET_LIMITS.tokensMin, BUDGET_LIMITS.dayTokensMax);
  if (r.type === SET_TRIGGER) {
    if (r.schedule === null || r.schedule === undefined) return { type: SET_TRIGGER, schedule: null };
    const sch = r.schedule                           ;
    if (typeof sch !== 'object' || typeof sch.cron !== 'string' || !sch.cron.trim() || sch.cron.length > 100 || !oneLine(sch.cron)) throw new SpecError('A schedule has a cron of five fields, such as "0 9 * * *".');
    const timezone = sch.timezone ?? 'UTC';
    if (!goodZone(timezone)) throw new SpecError('A schedule\'s time zone is a name such as America/Toronto.');
    const overlap = sch.overlap ?? 'skip';
    if (overlap !== 'skip' && overlap !== 'queue_one') throw new SpecError('A schedule\'s overlap is skip or queue_one.');
    return { type: SET_TRIGGER, schedule: { cron: sch.cron.trim(), timezone: timezone          , overlap } };
  }
  if (r.type === SET_BUDGET) {
    const run = r.perRun                                              ;
    const day = r.perDay                                              ;
    return {
      type: SET_BUDGET,
      perRun: run && typeof run === 'object' ? { tokens: tokens(run.tokens, 'Tokens per run') } : null,
      perDay: day && typeof day === 'object' ? { tokens: tokens(day.tokens, 'Tokens per day'), runs: whole(day.runs, 'Runs per day', 1, BUDGET_LIMITS.dayRunsMax) } : null,
    };
  }
  throw new SpecError('That setting is not one the builder can make.');
}

/** The block action that asks the member one question; the reply reader makes it the reply's question, and apply() never sees it. */
export const ASK_MEMBER = 'ask_member';

export class SpecError extends Error {
           code        ;
  constructor(message        , code = 'bad_spec') {
    super(message);
    this.code = code;
  }
}

export const STEP_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const GROUP = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,39}$/;
const RESERVED = [OUT, CANT_TELL, REJECTED];
const oneLine = (s        ) => !/[\u0000-\u001f\u007f]/.test(s);

export function emptySpec()               {
  return { inbox: null, start: [], steps: {} };
}

/** A step's branch keys, in the order they are drawn: a sorter's groups then Can't tell, or Out; then Rejected when it says what it accepts, and always for an approval (its no). */
export function branchKeys(s                                                                      )           {
  if (s.kind === 'approval') return [OUT, REJECTED];
  const main = s.shape === 'sorter' ? [...s.groups, CANT_TELL] : [OUT];
  return s.accepts.trim() ? [...main, REJECTED] : main;
}

export function branchName(key        )         {
  if (key === OUT) return 'Out';
  if (key === CANT_TELL) return "Can't tell";
  if (key === REJECTED) return 'Rejected';
  return key;
}

const clone = (spec              )               => JSON.parse(JSON.stringify(spec))                ;

function checkName(name         )         {
  if (typeof name !== 'string' || !name.trim() || name.length > LIMITS.stepName || !oneLine(name)) {
    throw new SpecError(`A step's name is 1 to ${LIMITS.stepName} characters on one line.`);
  }
  return name.trim();
}

function checkText(text         , what        , max        , required         )         {
  if (text === undefined && !required) return '';
  if (typeof text !== 'string' || text.length > max || (required && !text.trim())) {
    throw new SpecError(`${what} is ${required ? '1' : '0'} to ${max} characters.`);
  }
  return text;
}

function checkShape(shape         )        {
  if (!SHAPES.includes(shape         )) throw new SpecError('A step sorts, edits or converts: its shape is sorter, editor or converter.');
  return shape         ;
}

function checkKind(kind         , on                   )           {
  const kinds = stepKindsOf(on);
  const k = kind === undefined ? 'script' : kind;
  if (kinds.includes(k            )) return k            ;
  throw new SpecError(kinds.length === 1 ? 'Only script steps are on for now.' : `A step's kind is ${[kinds.slice(0, -1).join(', '), kinds.at(-1)].join(' or ')}.`, 'kind_not_on');
}

const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const INPUT_NAME = /^[a-z][a-z0-9_]{0,31}$/;

function checkNetwork(network         )          {
  if (network === undefined) return 'web';
  if (!NETWORKS.includes(network           )) throw new SpecError("A step's network is web or model.");
  return network           ;
}

function checkDomains(domains         )           {
  if (domains === undefined) return [];
  if (!Array.isArray(domains)) throw new SpecError('domains is a list of site names.');
  if (domains.length > LIMITS.domains) throw new SpecError(`A step names at most ${LIMITS.domains} domains.`);
  const out = domains.map((d) => {
    const low = typeof d === 'string' ? d.trim().toLowerCase() : '';
    if (!DOMAIN.test(low)) throw new SpecError("A domain is a site's name, such as finance.yahoo.com.");
    return low;
  });
  return [...new Set(out)];
}

function checkMinutes(m         )         {
  if (m === undefined) return LIMITS.timeLimitDefault;
  if (typeof m !== 'number' || !Number.isInteger(m) || m < 1 || m > LIMITS.timeLimitMin) throw new SpecError(`A result step's time limit is 1 to ${LIMITS.timeLimitMin} minutes.`);
  return m;
}

function checkRubric(r         )         {
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new SpecError('A rubric is its words and the model that judges them: {words, model}.');
  const { words, model } = r                                        ;
  // A named model only: the trail names the judge, and auto could pick the very model that made the result.
  if (typeof model !== 'string' || model === 'auto' || !MODEL_NAME.test(model)) throw new SpecError('A rubric names the model that judges it, not auto.');
  return { words: checkText(words, "A rubric's words", LIMITS.checkRules, true).trim(), model };
}

function checkCheck(c         )        {
  if (c === undefined || c === null) return { rules: '' };
  const o = typeof c === 'object' && !Array.isArray(c) ? (c                                         ) : null;
  // A misnamed key ({rule}) or a number must not pass as a check with no rules: the member's rules would vanish.
  if (typeof c !== 'string' && (!o || (o.rules === undefined && o.rubric === undefined && Object.keys(o).length > 0))) throw new SpecError('A check is its rules as text, or {rules}.');
  const rules = typeof c === 'string' ? c : o .rules ?? '';
  const out        = { rules: checkText(rules, "A check's rules", LIMITS.checkRules, false).trim() };
  if (o?.rubric !== undefined && o.rubric !== null) out.rubric = checkRubric(o.rubric);
  return out;
}

// each: true, or left out; false is kept as left out, so a step's stored form is one of the two.
function checkEach(v         )                   {
  if (v === undefined || v === false) return undefined;
  if (v !== true) throw new SpecError('each is true or left out.');
  return true;
}

function checkMayAct(v         )          {
  if (v === undefined) return false;
  if (typeof v !== 'boolean') throw new SpecError('mayAct is true or false.');
  return v;
}

function checkInputs(list         )             {
  if (!Array.isArray(list) || list.length > LIMITS.inputs) throw new SpecError(`A workflow has at most ${LIMITS.inputs} inputs.`);
  const seen = new Set        ();
  return list.map((raw) => {
    const r = (raw && typeof raw === 'object' ? raw : {})                           ;
    const name = r.name;
    if (typeof name !== 'string' || !INPUT_NAME.test(name)) throw new SpecError("An input's name is 1 to 32 lower case letters, digits or underscores, starting with a letter.");
    if (seen.has(name)) throw new SpecError(`The input "${name}" is there twice.`);
    seen.add(name);
    const type = r.type === undefined ? 'text' : r.type;
    if (type !== 'text' && type !== 'number') throw new SpecError(`The input "${name}" is text or a number.`);
    const one = (v         , what        )         => {
      if (typeof v !== 'string' || v.length > LIMITS.inputText || !oneLine(v)) throw new SpecError(`The input "${name}" has ${what} of at most ${LIMITS.inputText} characters on one line.`);
      return v;
    };
    // A number input's default is kept as text, as stored specs have it, so a JSON number is taken in that form.
    if (r.default !== undefined && r.default !== null && typeof r.default !== 'string' && !(type === 'number' && typeof r.default === 'number')) {
      throw new SpecError(type === 'number' ? `The input "${name}" is a number, so its default is a number.` : `The input "${name}" is text, so a text input's default is text, such as "5" in quotes.`);
    }
    const dflt = r.default === undefined || r.default === null ? null : typeof r.default === 'number' ? String(r.default) : one(r.default, 'a default');
    if (type === 'number' && dflt !== null && !Number.isFinite(Number(dflt))) throw new SpecError(`The input "${name}" is a number, so its default is a number.`);
    return { name, type, default: dflt, about: r.about === undefined ? '' : one(r.about, 'a line about it') };
  });
}

function checkKeep(keep         )              {
  if (keep === null) return null;
  if (!KEEPS.includes(keep        )) throw new SpecError('A branch keeps its files in the lasting folder by day (folder) or as the newest copy (folder-latest).');
  return keep        ;
}

/** Validates and supplies defaults for step fields in the builder and pushed specs. */
export const KIND_FIELDS                                                                                = {
  script: {},
  result: {
    goal: (v) => checkText(v, "A result step's goal", LIMITS.instructions, true).trim(),
    check: checkCheck,
    network: checkNetwork,
    domains: checkDomains,
    mayAct: checkMayAct,
    timeLimitMin: checkMinutes,
    each: checkEach,
  },
  approval: {},
};
const RESULT_ONLY = ['returns', ...Object.keys(KIND_FIELDS.result)];

function resultOptionProblems(s          )           {
  const out           = [];
  if (s.network === 'model') out.push(`The step "${s.name}" works on your files with the model, which is not on yet. Only web result steps are.`);
  if (s.mayAct !== false) out.push(`The step "${s.name}" may act on sites, which needs approvals. They are not built yet.`);
  return out;
}

function setKindFields(s          , r              , adding         )       {
  for (const [f, check] of Object.entries(KIND_FIELDS[s.kind])) {
    const v = (r                           )[f];
    if (!adding && v === undefined) continue;
    const out = check(v);
    if (out === undefined) delete (s                           )[f];
    else (s                           )[f] = out;
  }
  const [problem] = resultOptionProblems(s);
  if (problem) throw new SpecError(problem);
}

function noResultFields(r              )       {
  if (RESULT_ONLY.some((f) => (r                           )[f] !== undefined)) throw new SpecError('Only a result step has a goal, returns, a check, a network, domains, mayAct, a time limit or each.');
}

const APPROVAL_KEEPS = 'An approval step passes its files on; it keeps none itself.';
const APPROVAL_SHAPE = 'An approval step passes its files on as they are: its shape is editor, with no groups, accepts or model.';
function checkApprovalShape(r                                                                           )       {
  if ((r.shape !== undefined && r.shape !== 'editor') || (typeof r.accepts === 'string' && r.accepts.trim()) || (r.groups !== undefined && (!Array.isArray(r.groups) || r.groups.length))
    || (r.model !== undefined && r.model !== 'auto')) throw new SpecError(APPROVAL_SHAPE);
}

function checkResultShape(r                                                          )       {
  if (r.shape !== undefined && r.shape !== 'converter') throw new SpecError('A result step makes new files: its shape is converter.');
  if (typeof r.accepts === 'string' && r.accepts.trim()) throw new SpecError('A result step takes what it is given; leave accepts empty.');
  if (r.groups !== undefined && (!Array.isArray(r.groups) || r.groups.length)) throw new SpecError('A result step makes new files: its shape is converter.');
}

function checkGroups(groups         , shape       )           {
  if (shape !== 'sorter') {
    if (groups !== undefined && (!Array.isArray(groups) || groups.length)) throw new SpecError('Only a sorter has groups.');
    return [];
  }
  if (!Array.isArray(groups) || groups.length < 1 || groups.length > LIMITS.groups) {
    throw new SpecError(`A sorter has 1 to ${LIMITS.groups} groups, such as Passed.`);
  }
  const seen = new Set        ();
  return groups.map((g) => {
    if (typeof g !== 'string' || !GROUP.test(g)) {
      throw new SpecError(`A group name is 1 to ${LIMITS.groupName} letters, digits, spaces, dashes or underscores, starting with a letter or digit.`);
    }
    const low = g.toLowerCase();
    if (RESERVED.includes(low) || low === "can't tell") throw new SpecError(`"${g}" is kept for the workflow's own folders. Pick another group name.`);
    if (seen.has(low)) throw new SpecError(`The group "${g}" is there twice.`);
    seen.add(low);
    return g;
  });
}

const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;

function checkModel(model         )         {
  if (model === undefined) return 'auto';
  if (typeof model !== 'string' || !MODEL_NAME.test(model)) throw new SpecError('A step\'s model is a model name, or "auto".');
  return model;
}

const FOLDER_NAME_ERROR = `A folder name is 1 to ${LIMITS.folder} characters, has no slashes and does not start with a dot.`;

function checkFolder(folder         )                {
  if (folder === null || (typeof folder === 'string' && !folder.trim())) return null;
  // The trimmed name is the one stored, so the dot rule is tested on it: " .." would be kept as "..".
  const f = typeof folder === 'string' ? folder.trim() : '';
  if (!f || f.length > LIMITS.folder || !oneLine(f) || /[/\\]/.test(f) || f.startsWith('.')) {
    throw new SpecError(FOLDER_NAME_ERROR);
  }
  return f;
}

function checkFiles(files         )                  {
  if (files === null) return null;
  const f = files                                                     ;
  if (!f || typeof f !== 'object' || typeof f.type !== 'string' || !Object.hasOwn(FILE_TYPES, f.type)) {
    throw new SpecError(`A file type is one of ${Object.keys(FILE_TYPES).join(', ')}.`);
  }
  const type = f.type            ;
  if (f.formats !== null && f.formats !== undefined && !Array.isArray(f.formats)) throw new SpecError('formats is a list of extensions, or null.');
  const formats = ((f.formats ?? [])             ).map((x) => String(x).toLowerCase().trim().replace(/^\./, '')).filter((x) => /^[a-z0-9]{1,8}$/.test(x));
  return { type, formats: formats.length ? [...new Set(formats)].sort() : null };
}

const RESERVED_STEP_IDS = ['in', 'rejected'];

function idFor(spec              , name        )         {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28).replace(/-+$/, '') || 'step';
  let id = base;
  for (let n = 2; spec.steps[id] || RESERVED_STEP_IDS.includes(id); n++) id = `${base}-${n}`;
  return id;
}

function stepOf(spec              , id         )           {
  const s = typeof id === 'string' ? spec.steps[id] : undefined;
  if (!s) throw new SpecError(typeof id === 'string' && /^[a-z0-9:-]{1,40}$/.test(id) ? `There is no step "${id}".` : 'There is no such step.');
  return s;
}

function keyOf(s          , branch        )                {
  const keys = branchKeys(s);
  const low = branch.trim().toLowerCase();
  return keys.find((k) => k.toLowerCase() === low || branchName(k).toLowerCase() === low) ?? null;
}

// Where `after` points: the inbox, or a step's branch. A plain step id means its Out branch; a sorter needs its group named.
function placeOf(spec              , after         , ref                         = (id) => id)                                                   {
  if (typeof after !== 'string' || !after.trim() || after.trim().toLowerCase() === 'inbox') return { step: null };
  const at = after.indexOf(':');
  const id = at < 0 ? after.trim() : after.slice(0, at).trim();
  const s = stepOf(spec, ref(id));
  if (at < 0) {
    if (s.shape === 'sorter') throw new SpecError(`Say which group of "${s.name}" it follows, like ${s.id}:${s.groups[0]}.`);
    return { step: s, key: OUT };
  }
  const key = keyOf(s, after.slice(at + 1));
  if (!key || key === REJECTED) throw new SpecError(/^[a-z0-9:-]{1,40}$/.test(after.slice(at + 1)) ? `"${s.name}" has no branch "${after.slice(at + 1)}" that files can go on from.` : `"${s.name}" has no such branch that files can go on from.`);
  return { step: s, key };
}

function rebranch(s          )       {
  const old = s.branches;
  s.branches = {};
  for (const k of branchKeys(s)) {
    // A step's main output is kept by default, and rejects too, so nothing vanishes until someone says it should.
    // An approval makes nothing: its files stay where the step before it kept them.
    s.branches[k] = old[k] ?? { folder: s.kind === 'approval' ? null : k === OUT ? s.name : branchName(k), next: [] };
    if (k === OUT && s.shape === 'converter') s.branches[k].files = old[k]?.files ?? null;
    else delete s.branches[k].files;
  }
}

function parentsOf(spec              , id        )                                    {
  const out                                    = [];
  for (const s of Object.values(spec.steps)) for (const [k, b] of Object.entries(s.branches)) if (b.next.includes(id)) out.push({ step: s, key: k });
  return out;
}

/**
 * Applies one action to a copy of the spec and answers the copy with a line that says what changed;
 * rename_workflow answers the new name and leaves the spec as it is. Throws SpecError for an action
 * it cannot take, leaving the spec it was given unchanged. A change to what a step does (its shape,
 * instructions, accepts, groups or files, or a result step's goal or check) clears that step's script,
 * since it was built for the old one. kinds names the step kinds that are on; script only by default.
 */
export function apply(spec              , a        , o                                                                = {})                                                      {
  const out = change(spec, a, o.added ?? {}, o.kinds ?? KINDS_ON_BY_DEFAULT);
  for (const [id, s] of Object.entries(out.spec.steps)) {
    if (s.script && spec.steps[id] && stepBasis(out.spec, id) !== stepBasis(spec, id)) s.script = null;
  }
  return out;
}

function downstream(spec              , id        , seen           = [])           {
  if (seen.includes(id) || !spec.steps[id]) return seen;
  seen.push(id);
  for (const b of Object.values(spec.steps[id].branches)) for (const n of b.next) downstream(spec, n, seen);
  return seen;
}

function dropSteps(spec              , gone          )       {
  for (const d of gone) delete spec.steps[d];
  spec.start = spec.start.filter((x) => !gone.includes(x));
  for (const s of Object.values(spec.steps)) for (const b of Object.values(s.branches)) b.next = b.next.filter((x) => !gone.includes(x));
}

function change(spec              , a        , added                        , kinds                   )                                                      {
  const next = clone(spec);
  // A step added earlier in the same change may be named by its name, since its id is made from the name and not known before.
  // An empty id marks a name two steps of the change share, which names neither.
  const ref =    (x   )             => {
    if (typeof x !== 'string' || next.steps[x.trim()] || !Object.hasOwn(added, x.trim().toLowerCase())) return x;
    const id = added[x.trim().toLowerCase()];
    if (!id) throw new SpecError('Two new steps share that name; use the step id.');
    return id;
  };
  const type = (a                             )?.type;
  switch (type) {
    case 'rename_workflow': {
      const r = a                                                ;
      if (typeof r.name !== 'string' || !r.name.trim() || r.name.length > 60 || !oneLine(r.name)) throw new SpecError('A workflow\'s name is 1 to 60 characters on one line.');
      return { line: `Renamed the workflow to "${r.name.trim()}".`, spec: next, name: r.name.trim() };
    }
    case 'add_step': {
      const r = a                                         ;
      const kind = checkKind(r.kind, kinds);
      const result = kind === 'result';
      const approval = kind === 'approval';
      if (!result) noResultFields(r);
      else checkResultShape(r);
      if (approval) checkApprovalShape(r);
      if (Object.keys(next.steps).length >= LIMITS.steps) throw new SpecError(`A workflow has at most ${LIMITS.steps} steps.`);
      const name = checkName(r.name);
      const shape = result ? 'converter' : approval ? 'editor' : checkShape(r.shape);
      const place = placeOf(next, r.after, ref);
      const s           = {
        id: idFor(next, name), kind, shape, name,
        instructions: checkText(r.instructions, "A step's instructions", LIMITS.instructions, !result),
        accepts: result || approval ? '' : checkText(r.accepts, 'What a step accepts', LIMITS.accepts, false).trim(),
        groups: result || approval ? [] : checkGroups(r.groups, shape),
        model: checkModel(r.model),
        branches: {}, script: null,
      };
      if (result) setKindFields(s, r, true);
      rebranch(s);
      if (result && r.returns !== undefined) s.branches[OUT].files = checkFiles(r.returns);
      next.steps[s.id] = s;
      if (place.step) next.steps[place.step.id].branches[place.key].next.push(s.id);
      else next.start.push(s.id);
      const where = place.step ? `after "${place.step.name}" (${branchName(place.key)})` : 'as the first step';
      return { line: `Added the step "${name}" ${where}.`, spec: next };
    }
    case 'update_step': {
      const r = a                                            ;
      const s = stepOf(next, ref(r.step));
      if (r.kind !== undefined && checkKind(r.kind, kinds) !== s.kind) throw new SpecError('A step keeps its kind. Remove it and add a new one.');
      const result = s.kind === 'result';
      if (!result) noResultFields(r);
      else checkResultShape(r);
      if (s.kind === 'approval') checkApprovalShape(r);
      if (r.name !== undefined) s.name = checkName(r.name);
      if (r.instructions !== undefined) s.instructions = checkText(r.instructions, "A step's instructions", LIMITS.instructions, !result);
      if (result) {
        setKindFields(s, r, false);
      } else if (s.kind !== 'approval') {
        if (r.shape !== undefined) s.shape = checkShape(r.shape);
        if (r.accepts !== undefined) s.accepts = checkText(r.accepts, 'What a step accepts', LIMITS.accepts, false).trim();
        if (r.groups !== undefined || r.shape !== undefined) s.groups = checkGroups(r.groups ?? (s.shape === 'sorter' ? s.groups : []), s.shape);
      }
      if (r.model !== undefined) s.model = checkModel(r.model);
      rebranch(s);
      if (result && r.returns !== undefined) s.branches[OUT].files = checkFiles(r.returns);
      for (const [k, b] of Object.entries(spec.steps[s.id].branches)) {
        if (!s.branches[k]) dropSteps(next, b.next.flatMap((n) => downstream(next, n)));
      }
      return { line: `Changed the step "${s.name}".`, spec: next };
    }
    case 'remove_step': {
      const r = a                                            ;
      const s = stepOf(next, ref(r.step));
      const gone = downstream(next, s.id);
      dropSteps(next, gone);
      return { line: gone.length > 1 ? `Removed the step "${s.name}" and the ${gone.length - 1} after it.` : `Removed the step "${s.name}".`, spec: next };
    }
    case 'set_folder': {
      const r = a                                           ;
      if (r.step === undefined) {
        const lasting = checkFolder(r.folder);
        if (lasting === null) delete next.folder;
        else next.folder = lasting;
        return { line: lasting === null ? 'The workflow keeps no lasting folder.' : `The workflow keeps its files in the folder "${lasting}".`, spec: next };
      }
      const s = stepOf(next, ref(r.step));
      if (s.kind === 'approval') throw new SpecError(APPROVAL_KEEPS);
      const key = typeof r.branch === 'string' ? keyOf(s, r.branch) : null;
      if (!key) throw new SpecError(typeof r.branch === 'string' && /^[a-z0-9:-]{1,40}$/.test(r.branch) ? `"${s.name}" has no branch "${r.branch}".` : `"${s.name}" has no such branch.`);
      const lines           = [];
      if (r.folder !== undefined || r.keep === undefined) {
        const folder = checkFolder(r.folder);
        s.branches[key].folder = folder;
        lines.push(folder === null ? `${branchName(key)} files of "${s.name}" are no longer kept in a folder.` : `${branchName(key)} files of "${s.name}" go in the folder "${folder}".`);
      }
      if (r.keep !== undefined) {
        const keep = checkKeep(r.keep);
        if (keep === null) delete s.branches[key].keep;
        else s.branches[key].keep = keep;
        lines.push(keep === null ? `${branchName(key)} files of "${s.name}" are not kept in the lasting folder.`
          : keep === 'folder' ? `${branchName(key)} files of "${s.name}" are kept in the lasting folder by day.`
            : `${branchName(key)} files of "${s.name}" replace the newest copy in the lasting folder.`);
      }
      return { line: lines.join(' '), spec: next };
    }
    case 'set_inputs': {
      const r = a                                           ;
      if (r.inputs === null) {
        delete next.inputs;
        return { line: 'The workflow takes files again.', spec: next };
      }
      next.inputs = checkInputs(r.inputs);
      next.inbox = null;
      return { line: next.inputs.length ? `The workflow starts from inputs: ${next.inputs.map((i) => i.name).join(', ')}.` : 'The workflow starts with no files and no inputs.', spec: next };
    }
    case 'set_files': {
      const r = a                                          ;
      const files = checkFiles(r.files);
      const target = typeof r.target === 'string' ? r.target.trim() : '';
      if (target.toLowerCase() === 'inbox') {
        if (next.inputs) throw new SpecError('This workflow starts from inputs, not files.');
        next.inbox = files;
        return { line: files ? `The inbox takes ${describeFiles(files)}.` : 'The inbox takes any file.', spec: next };
      }
      const s = stepOf(next, ref(target.replace(/:out$/i, '')));
      if (s.shape !== 'converter') throw new SpecError(`Only a converter says what files it makes; "${s.name}" passes on the files it is given.`);
      s.branches[OUT].files = files;
      return { line: files ? `"${s.name}" makes ${describeFiles(files)}.` : `"${s.name}" may make any file.`, spec: next };
    }
    default:
      throw new SpecError(typeof type === 'string' && /^[a-z0-9:-]{1,40}$/.test(type) ? `There is no change called "${type}".` : 'There is no such change.');
  }
}

/** A file spec in words, such as "PDFs" or "spreadsheets (csv)". */
export function describeFiles(f          )         {
  const words                           = { images: 'images', pdfs: 'PDFs', docs: 'documents', sheets: 'spreadsheets', audio: 'audio files', text: 'text files', video: 'videos' };
  return f.formats?.length ? `${words[f.type]} (${f.formats.join(', ')})` : words[f.type];
}

/** The steps in the order files reach them: depth first from the start, each once. */
export function order(spec              )           {
  const out           = [];
  const walk = (id        ) => {
    if (out.includes(id) || !spec.steps[id]) return;
    out.push(id);
    for (const k of branchKeys(spec.steps[id])) for (const n of spec.steps[id].branches[k]?.next ?? []) walk(n);
  };
  spec.start.forEach(walk);
  return out;
}

const startFiles = (spec              )                  => (spec.inputs ? { type: 'text', formats: ['json'] } : spec.inbox);

/** The files a step is given: the start's for a start step, otherwise what the branch before it sends on. */
export function filesIn(spec              , id        , seen           = [])                  {
  if (spec.start.includes(id) || seen.includes(id)) return startFiles(spec);
  const p = parentsOf(spec, id)[0];
  if (!p) return startFiles(spec);
  return filesOut(spec, p.step.id, p.key, [...seen, id]);
}

/** The files a step sends on along one branch: what a converter makes on Out, otherwise what it was given. */
export function filesOut(spec              , id        , key        , seen           = [])                  {
  const s = spec.steps[id];
  if (!s) return null;
  if (s.shape === 'converter' && key === OUT) return s.branches[OUT]?.files ?? null;
  return filesIn(spec, id, seen);
}

const extOf = (name        ) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '');
const article = (w        ) => (/^[aeiou]/i.test(w) ? 'an' : 'a');

/**
 * Why a place that takes fs refuses a file of this name whose first bytes say sniffed, in plain
 * words, or null when it takes it: its extension first, then its bytes for the types whose bytes
 * say what they are. A place with no file spec takes any file. Zips are refused before this.
 */
export function whyNot(fs                 , name        , sniffed         )                {
  if (!fs) return null;
  const allowed                    = fs.formats?.length ? fs.formats : FILE_TYPES[fs.type];
  if (!allowed.includes(extOf(name))) return `${name} is not one of the ${describeFiles(fs)} this takes.`;
  const fake = (what        ) => `${name} is named like ${article(what)} ${what}, but it is not one.`;
  if (fs.type === 'pdfs' && sniffed !== 'pdf') return fake('PDF');
  if (fs.type === 'images' && sniffed !== 'image') return fake('image');
  if (fs.type === 'audio' && sniffed !== 'audio') return fake('audio file');
  if (fs.type === 'text' && sniffed !== 'text') return fake('text file');
  return null;
}

/**
 * Why a step that uses the web cannot take what feeds it, or null. A web step holds nothing private,
 * so it may start a workflow only when the workflow starts from run inputs, and may follow only
 * another web step: uploads are private, and a script step may have read the folder.
 */
export function webInputProblem(spec              , id        )                {
  const s = spec.steps[id];
  // Only a step that is plainly a model step is let off: a missing or misspelt network counts as web.
  if (!s || s.kind !== 'result' || s.network === 'model') return null;
  const parents = parentsOf(spec, id);
  const fromStart = spec.start.includes(id) || !parents.length;
  const bad = (fromStart && !spec.inputs) || parents.some((p) => p.step.kind !== 'result' || p.step.network !== 'web');
  return bad ? `The step "${s.name}" uses the web, so it cannot read your files or the folder. Split it in two.` : null;
}

/**
 * The spec with inputs [] when it can only start with no files and no inputs: every start step uses
 * the web (as webInputProblem reads it), and it names no inputs and no file type for its inbox. A
 * web step may never take uploads, so that is the one start such a workflow can have; anything else
 * comes back as it was. The brain's doors into a draft apply it, so the builder, the SDK, the CLI and
 * MCP all get it.
 */
export function startsBare(spec              )               {
  if (spec.inputs !== undefined || spec.inbox !== null || !spec.start.length) return spec;
  const web = spec.start.every((id) => spec.steps[id]?.kind === 'result' && spec.steps[id].network !== 'model');
  return web ? { ...spec, inputs: [] } : spec;
}

/** The names on the switches list a spec uses: the kinds of its steps, then rubric when a check has one, then each when a step runs for each item. */
export const kindsIn = (spec              )           => {
  const steps = Object.values(spec.steps);
  return [...new Set(steps.map((s) => s.kind)), ...(steps.some((s) => s.check?.rubric) ? ['rubric'         ] : []), ...(steps.some((s) => s.each !== undefined) ? ['each'         ] : [])];
};

function refusedBy(check               )                {
  try {
    check();
    return null;
  } catch (e) {
    return e instanceof SpecError ? e.message : 'A field is not right.';
  }
}

// Stored and pushed specs may never have passed the builder checks.
function fieldProblems(s          )           {
  const who = `The step "${String(s.name).slice(0, LIMITS.stepName)}"`;
  const found = [
    refusedBy(() => checkName(s.name)),
    // Only the limit here: an empty one is "does not say what it does", said once below.
    typeof s.instructions === 'string' && s.instructions.length <= LIMITS.instructions ? null : refusedBy(() => checkText(s.instructions, "A step's instructions", LIMITS.instructions, s.kind !== 'result')),
    refusedBy(() => checkText(s.accepts, 'What a step accepts', LIMITS.accepts, false)),
    refusedBy(() => checkShape(s.shape)),
    s.kind === 'result' || !SHAPES.includes(s.shape) || (s.shape === 'sorter' && Array.isArray(s.groups) && !s.groups.length) ? null : refusedBy(() => checkGroups(s.groups, s.shape)),
    ...Object.values(s.branches ?? {}).map((b) => (b.folder === null || b.folder === undefined ? null : refusedBy(() => {
      if (typeof b.folder !== 'string' || checkFolder(b.folder) !== b.folder) throw new SpecError(FOLDER_NAME_ERROR);
    }))),
  ];
  return [...new Set(found.filter((m)              => m !== null))].map((m) => `${who}: ${m}`);
}

// Recheck stored fields and require the canonical form the validator returns.
function kindFieldProblems(s          )           {
  const fields = Object.hasOwn(KIND_FIELDS, s.kind) ? KIND_FIELDS[s.kind] : {};
  const found = Object.entries(fields).map(([f, check]) => refusedBy(() => {
    const v = (s                           )[f];
    if (stable(check(v)) !== stable(v)) throw new SpecError(`It has no ${f}, or one in the wrong form.`);
  }));
  return found.filter((m)              => m !== null).map((m) => `The step "${s.name}": ${m}`);
}

function resultProblems(spec              , s          , on                   )           {
  const out           = [];
  if (s.shape !== 'converter' || s.groups.length || s.accepts.trim()) out.push(`The result step "${s.name}" must be a converter that takes what it is given.`);
  const rubric = s.check?.rubric;
  if (rubric && !on.includes('rubric')) out.push(`The step "${s.name}" has a rubric check, which is not on here.`);
  if (rubric && rubric.model === s.model) out.push(`The step "${s.name}" is judged by the model that makes it; its rubric names another model.`);
  if (s.each !== undefined && !on.includes('each')) out.push(`The step "${s.name}" runs once for each item, which is not on here.`);
  out.push(...resultOptionProblems(s));
  const web = webInputProblem(spec, s.id);
  if (web) out.push(web);
  return out;
}

function approvalProblems(s          )           {
  const out           = [];
  if (s.shape !== 'editor' || s.groups.length || s.accepts.trim() || s.model !== 'auto') out.push(`The approval step "${s.name}": ${APPROVAL_SHAPE}`);
  if (Object.values(s.branches ?? {}).some((b) => (b.folder !== null && b.folder !== undefined) || b.keep !== undefined)) out.push(`The approval step "${s.name}" passes its files on; it keeps none itself.`);
  if (s.script) out.push(`The approval step "${s.name}" has a script; it runs none.`);
  return out;
}

/** Why the spec cannot be tested or saved yet, one plain line each; empty when it can. kinds names the switches that are on; script only by default. */
export function problems(spec              , o                                = {})           {
  const on = o.kinds ?? KINDS_ON_BY_DEFAULT;
  const kinds = stepKindsOf(on);
  const out           = [];
  const ids = Object.keys(spec.steps);
  if (!ids.length) out.push('Add a step first.');
  if (ids.length > LIMITS.steps) out.push(`A workflow has at most ${LIMITS.steps} steps.`);
  const reached = order(spec);
  for (const id of ids) {
    const s = spec.steps[id];
    if (!STEP_ID.test(id) || s.id !== id) out.push(`The step "${s.name}" has a bad id.`);
    if (RESERVED_STEP_IDS.includes(id)) out.push(`The step "${s.name}" has the id "${id}", which a run keeps for its own folder.`);
    if (!reached.includes(id)) out.push(`No files reach the step "${s.name}".`);
    if (!kinds.includes(s.kind)) {
      out.push(kinds.length === 1 ? `The step "${s.name}" is not a script step; only script steps are on for now.` : `The step "${s.name}" is a kind of step that is not on here.`);
    }
    out.push(...fieldProblems(s), ...kindFieldProblems(s));
    if (s.kind === 'result') out.push(...resultProblems(spec, s, on));
    else if (RESULT_ONLY.some((f) => (s                           )[f] !== undefined)) out.push(`The ${s.kind === 'approval' ? 'approval' : 'script'} step "${s.name}" has fields only a result step has.`);
    if (s.kind === 'approval') out.push(...approvalProblems(s));
    const says = s.kind === 'result' ? s.goal : s.instructions;
    if (typeof says !== 'string' || !says.trim()) out.push(`The step "${s.name}" does not say what it does.`);
    for (const [k, b] of Object.entries(s.branches)) {
      if (b.keep !== undefined && !KEEPS.includes(b.keep)) out.push(`${branchName(k)} files of "${s.name}" have a keep that is not folder or folder-latest.`);
      if (b.keep !== undefined && !spec.folder) out.push(`"${s.name}" keeps files in the lasting folder, but the workflow has no folder name yet.`);
    }
    if (s.shape === 'sorter' && !s.groups.length) out.push(`The sorter "${s.name}" has no groups.`);
    const keys = branchKeys(s);
    if (keys.some((k) => !s.branches[k]) || Object.keys(s.branches).some((k) => !keys.includes(k))) out.push(`The branches of "${s.name}" do not match its groups.`);
    for (const k of keys) for (const n of s.branches[k]?.next ?? []) if (!spec.steps[n]) out.push(`"${s.name}" sends files to a step that is not there.`);
    if (s.branches[REJECTED]?.next.length) out.push(`Rejected files of "${s.name}" cannot go on to another step.`);
    if (s.script && s.script.code.length > LIMITS.scriptBytes) out.push(`The script of "${s.name}" is over 96 KB.`);
  }
  for (const [what, check] of [['inputs', () => spec.inputs !== undefined && checkInputs(spec.inputs)], ['folder', () => spec.folder !== undefined && checkFolder(spec.folder)]]         ) {
    try {
      check();
    } catch (e) {
      out.push(e instanceof SpecError ? e.message : `The workflow's ${what} are not right.`);
    }
  }
  if (spec.inputs !== undefined && spec.inbox !== null) out.push('The workflow starts from inputs, so it takes no files.');
  for (const id of spec.start) if (!spec.steps[id]) out.push('The inbox sends files to a step that is not there.');
  if (hasLoop(spec)) out.push('The steps go round in a loop.');
  if (new TextEncoder().encode(JSON.stringify(spec)).length > LIMITS.specBytes) out.push('The workflow is over 1 MB.');
  return [...new Set(out)];
}

function hasLoop(spec              )          {
  const state = new Map               ();
  const visit = (id        )          => {
    if (state.get(id) === 1) return true;
    if (state.get(id) === 2 || !spec.steps[id]) return false;
    state.set(id, 1);
    const s = spec.steps[id];
    for (const b of Object.values(s.branches)) for (const n of b.next) if (visit(n)) return true;
    state.set(id, 2);
    return false;
  };
  return Object.keys(spec.steps).some(visit);
}

/** Whether a step still needs its script built: a script step always, a result step only for a check with rules, an approval never. */
export const needsBuild = (s          )          => (s.kind === 'approval' ? false : s.kind === 'result' ? typeof s.check?.rules === 'string' && !!s.check.rules.trim() && !s.script : !s.script);

/** The text that describes a step to its script builder. Saved script hashes depend on this format. */
export function stepBasis(spec              , id        )         {
  const s = spec.steps[id];
  if (!s) return '';
  const basis = [s.kind, s.shape, s.instructions, s.accepts, s.groups, filesIn(spec, id), s.shape === 'converter' ? filesOut(spec, id, OUT) : null];
  return JSON.stringify(s.kind === 'result' ? [...basis, s.goal ?? '', s.check?.rules ?? ''] : basis);
}

function stable(v         )         {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => (v                           )[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable((v                           )[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** The text that callers hash for a workflow spec. Undefined fields do not affect the hash. */
export function specBasis(spec              )         {
  const steps                          = {};
  for (const [id, s] of Object.entries(spec.steps)) steps[id] = { ...s, script: s.script ? s.script.sha256 : null };
  return stable({ inbox: spec.inbox, start: spec.start, steps, inputs: spec.inputs, folder: spec.folder });
}

/** The spec with every script's code emptied, as every view shows it. */
export function withoutCode(spec              )               {
  const next = clone(spec);
  for (const s of Object.values(next.steps)) if (s.script) s.script.code = '';
  return next;
}

/** Whether a file name follows the rule for uploads and samples: 1 to 128 characters, no slashes, no control characters, not starting with a dot. */
export function goodFileName(name        )          {
  return name.length >= 1 && name.length <= 128 && !/[/\\\u0000-\u001f\u007f]/.test(name) && !name.startsWith('.');
}

const DEFAULT_FOLDER = 'Kept files';

export const DEFAULT_WORKFLOW_NAME = 'New workflow';

/** A temporary title for a draft until the builder suggests a name. */
export function provisionalWorkflowName(ask        )         {
  const line = ask.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!line) return DEFAULT_WORKFLOW_NAME;
  const head = line[0].toUpperCase() + line.slice(1);
  const max = 48;
  if (head.length <= max) return head.replace(/[.!?]+$/, '') || DEFAULT_WORKFLOW_NAME;
  const cut = head.slice(0, max);
  const space = cut.lastIndexOf(' ');
  const kept = (space >= 24 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '');
  return `${kept}…`;
}

/**
 * A lasting folder name made from a workflow's name: control characters become spaces, a slash or
 * backslash a dash, leading dots go, cut to the folder limit. Always passes the folder rule and
 * goodFileName; DEFAULT_FOLDER when nothing of the name is left.
 */
function folderNameFrom(workflowName        )         {
  const f = workflowName.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[/\\]/g, '-').replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '').slice(0, LIMITS.folder).trim();
  return f && goodFileName(f) ? f : DEFAULT_FOLDER;
}

/**
 * The spec with its lasting folder named after the workflow, and the line that says so, when a
 * branch keeps files there and neither the spec nor the draft it came from (before) names a folder.
 * Otherwise the spec as it was and no line. Each workflow's folder is on its own run computer, so
 * the name cannot meet another workflow's folder.
 */
export function withFolderName(spec              , before              , workflowName        )                                              {
  const keeps = Object.values(spec.steps).some((s) => Object.values(s.branches ?? {}).some((b) => b.keep !== undefined));
  // A folder the draft had and this change took away is the caller's say; a problem shows it, never a new name.
  if (spec.folder || before.folder || !keeps) return { spec, line: null };
  const folder = folderNameFrom(workflowName);
  return { spec: { ...spec, folder }, line: `The workflow keeps its files in the folder "${folder}".` };
}
