import { plainName, type WorkflowSpec } from './workflowspec.ts';
import { RUN_STATUSES } from './rules.ts';

export type { WorkflowSpec };
export { BIDI, plainName } from './workflowspec.ts';

export type RunMode = 'run' | 'test';
export { RUN_STATUSES };
export type RunStatus = (typeof RUN_STATUSES)[number];
export type RunPhase = 'queued' | 'agent' | 'prepare' | 'build' | 'steps' | 'keep' | 'done';
export type TrailStatus = 'ok' | 'rejected' | 'unsure' | 'error';
export type TrailRow = { seq: number; item: string; file: string; step: string; branch: string; status: TrailStatus; note: string; outputs: string[]; at: string; tools?: { at: string; tool: string; detail: string }[] };
export type RunFile = { name: string; path: string; size: number; note: string | null };
export type RunExpected = { matched: number; of: number };
export type StepLog = { ok: boolean; log: string };
export type StepProgress = { state: 'building' | 'running' | 'waiting' | null; files: number; look: number };
export type WorkflowRun = {
  id: string; workflowId: string; mode: RunMode; on: 'run' | 'build'; input: 'batch' | 'samples' | 'examples' | 'params';
  version: number | null; specHash: string; status: WorkflowRunStatus; phase: RunPhase;
  now: string;
  /** A failed one-shot result can report a startup timeout or lost files here. */
  error: string | null;
  createdAt: string; startedAt: string | null; finishedAt: string | null;
  items: number; seq: number; look: number;
  counts: Record<string, number>;
  expected: RunExpected | null;
  progress: Record<string, StepProgress>;
  steps: Record<string, StepLog>;
  folders: Record<string, RunFile[]>;
  /** False when the run files are no longer kept, including after confirmed result disk loss. */
  kept: boolean;
  passed: boolean;
  cost?: WorkflowRunCost;
  inputs?: Record<string, string | number>;
};
export type RunCost = { tokens: number; activeMs: number; settled: boolean; credit?: { amount: string; currency: string } };
export type RunPage = { run: WorkflowRun; trail: TrailRow[]; more: boolean };
export type WorkflowRunBegun = { run: WorkflowRun; trail: TrailRow[]; cost: WorkflowRunCost | null; ended: boolean; batch?: string };
export const SETUP_COMPUTERS = ['run', 'build'] as const;
export type SetupComputer = (typeof SETUP_COMPUTERS)[number];
export type ComputerState = { state: 'none' | 'starting' | 'ready' | 'failed'; error: string | null; agentId: string | null };
export type Computers = { run: ComputerState; build: ComputerState; web?: ComputerState };
export type VersionSummary = { n: number; tested: boolean; testedOn: 'template' | 'samples'; createdAt: string; createdBy: string | null; steps: number };
export type Version = VersionSummary & { spec: WorkflowSpec };
export type WorkflowScheduleSummary = { cron: string; timezone: string; paused: boolean; pausedWhy: PausedWhy | null; nextAt: string | null };
export type WorkflowSummary = { schedule?: WorkflowScheduleSummary | null; id: string; name: string; template: string | null; createdAt: string; updatedAt: string; savedVersion: number | null; owner?: { id: string; name: string } | null; lastRun: { id: string; status: RunStatus; at: string } | null };
export type WorkflowView = { workflow: WorkflowSummary; spec: WorkflowSpec | null; versions: VersionSummary[]; moreActive?: boolean; computers: Computers; runs: WorkflowRun[]; limits: Record<string, number> };
export type BatchView = { batch: string; files: number; bytes: number; names: string[] };
export type TemplateInfo = { id: string; name: string; line: string; spec: WorkflowSpec; examples: { name: string; size: number; expect: string | null }[] };

export type Proposal = { messageId: string; spec: WorkflowSpec; lines: string[]; name: string | null; at: string };
export type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string; choices: string[] | null; lines: string[] | null; refused: string | null; at: string; cards?: SettingsCard[] | null };
export type SettingsCard =
  | { type: 'set_trigger'; schedule: { cron: string; timezone: string; overlap: Overlap } | null }
  | { type: 'set_budget'; perRun: { tokens: number | null } | null; perDay: { tokens: number | null; runs: number | null } | null };
export type Sample = { name: string; size: number; expect: string | null; example: boolean; at: string };
export type BuilderView = {
  draft: WorkflowSpec; proposal: Proposal | null; chat: ChatMessage[]; pending: string | null; canUndo: boolean; samples: Sample[]; computer: ComputerState;
  lastTest: { runId: string; status: RunStatus; passed: boolean; specHash: string } | null; dirty: boolean; testedNow: boolean; tries: Record<string, number>;
};
export type BuilderMilestone = 'request_prepared' | 'drafting' | 'reply_checked';
export type BuilderMilestoneEvent = { id: string; kind: 'builder.milestone'; milestone: BuilderMilestone };
export const BUILDER_MILESTONE_LABELS: Record<BuilderMilestone, string> = {
  request_prepared: 'Prepared the builder request.',
  drafting: 'Writing the plan.',
  reply_checked: 'Checked the builder reply.',
};
export type BuilderRecord = { messageId: string; status: 'running' | 'done' | 'failed'; response: string | null; error?: string | null; files: []; chat: ChatMessage | null; proposal: Proposal | null; milestone?: BuilderMilestone };

export type FileAt = { run: string; path: string } | { sample: string } | { example: string };

export type FolderEntry = { name: string; dir: boolean; size: number; modifiedAt: string; pathRef?: string };
export type FolderView = { path: string; entries: FolderEntry[]; used: number; quota: number; total: number; more: boolean; nextAfter?: string };
export type FolderDeleted = { path: string; files: number; bytes: number; used: number; quota: number };

export type WorkflowHelpers = 'auto' | 0 | 1 | 2 | 3 | 4;
export type WorkflowBudget = { perRun: { tokens: number | null; helpers?: WorkflowHelpers }; perDay: { tokens: number | null; runs: number | null } };
export type BudgetChange = { perRun?: { tokens?: number | null; helpers?: WorkflowHelpers | null }; perDay?: { tokens?: number | null; runs?: number | null } };

export type Overlap = 'skip' | 'queue_one';
export type ScheduleSettings = { cron: string; timezone?: string; overlap?: Overlap; inputs?: Record<string, string | number> };
export type PausedWhy = 'bad_runs' | 'day_budget' | 'account_held' | 'member_left' | 'not_saved' | 'by_hand';
export type Schedule = WorkflowSchedule;
export type WorkflowSchedule = {
  cron: string | null; timezone: string; overlap: Overlap; inputs: Record<string, unknown>;
  paused: boolean; pausedWhy: PausedWhy | null; confirmedBy: string | null; nextAt: string | null;
  badRuns: number; budgetDays: number; skippedOverlap: number; skippedHold: number; next: string[];
};

export type PendingKind = 'schedule' | 'hook' | 'budget' | 'act' | 'approval' | 'owner';
export type PendingState = 'pending' | 'confirmed' | 'rejected' | 'dropped';
export type PendingChange = {
  id: string; kind: PendingKind; change: unknown; keyId: string | null; state: PendingState; createdAt: string; decidedBy: string | null; decidedAt: string | null;
};

export type DraftView = { draft: WorkflowSpec; hash: string };

export type ResultPage = { result: WorkflowRun; trail: TrailRow[]; more: boolean };

export const WORKFLOW_RUN_STATUSES = RUN_STATUSES;
export type WorkflowRunStatus = RunStatus;
export type WorkflowRunCost = Omit<RunCost, 'credit'> & {
  credit?:
    | { status: 'settled'; models: string; computer: string; browser: string; total: string }
    | { status: 'pending' }
    | { status: 'unavailable' };
};
export type WorkflowRunTrail = RunPage;
export type WorkflowMadeFile = RunFile;
export type WorkflowFile = FileAt;
export type WorkflowFolder = FolderView;
export type WorkflowFolderDeleted = FolderDeleted;
export type WorkflowPending = PendingChange;
export type WorkspacePendingPage = {
  pending: (Pick<WorkflowPending, 'id' | 'kind' | 'createdAt'> & { workflowId: string; workflowName: string; state: 'pending' })[];
  nextCursor: string | null;
};
export type WorkflowBuilder = BuilderView;
export type WorkflowBuilderMessage = BuilderRecord;

export const cleanRun = (r: WorkflowRun): WorkflowRun =>
  r && {
    ...r,
    folders: Object.fromEntries(
      Object.entries(r.folders ?? {}).map(([k, files]) => [k, (Array.isArray(files) ? files : []).map((f) => ({ ...f, name: plainName(f.name), path: plainName(f.path), note: f.note === null || f.note === undefined ? f.note : plainName(f.note) }))])
    ),
  };
export const cleanTrail = (t: TrailRow): TrailRow => t && { ...t, file: plainName(t.file), note: plainName(t.note) };
export const cleanSample = (s: Sample): Sample => s && { ...s, name: plainName(s.name) };
export const cleanView = (v: WorkflowView): WorkflowView => v && { ...v, runs: (v.runs ?? []).map(cleanRun) };
export const cleanBuilder = (b: BuilderView): BuilderView => b && { ...b, samples: (b.samples ?? []).map(cleanSample) };
export const cleanFolder = (f: FolderView): FolderView => f && { ...f, path: plainName(f.path ?? ''), entries: (f.entries ?? []).map((e) => ({ ...e, name: plainName(e.name) })) };
