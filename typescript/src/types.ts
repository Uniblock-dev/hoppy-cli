import type { AnsweredQuestion, MessageRecord, ReplyLayout } from './stream.ts';
import type { RunFile, WorkflowRun } from './workflows.ts';

export type AgentState = 'running' | 'paused' | 'stopped';

export type CrewHarnessId = 'claude-code' | 'codex' | 'opencode';
export type CrewHarnessName = 'Claude Code' | 'Codex' | 'OpenCode';
export type CrewHarness = { id: CrewHarnessId; name: CrewHarnessName; installed: boolean; running: number };
export type CrewMessage = { from: 'lead' | 'helper' | 'member'; text: string; at: string };
export type CrewSession = {
  id: string; name?: string; starter: string; harness: CrewHarnessId; role: string; folder: string; model?: string;
  startedFromConversationId?: string;
  status: 'Working' | 'Idle' | 'Waiting on you' | 'Done' | 'Stopped' | 'Ended' | 'Error' | 'Unknown';
  startedAt?: string;
  statusAt?: string;
  /** Omitted when preview access is missing. */
  lastMessage?: CrewMessage;
};
export type CrewList = { enabled: boolean; asleep?: true; unavailable?: true; sessions: CrewSession[]; harnesses?: CrewHarness[] };
export type CrewStart =
  | { harness: CrewHarnessName | CrewHarnessId; role?: never; folder?: never; starter?: never }
  | { harness?: CrewHarnessName | CrewHarnessId; role: string; folder?: string; starter?: string };
export type CrewSend = { text: string };
export type CrewMemberMessage = { from: 'member'; text: string; at: string };
export type CrewScreen = { text: string; at: string } | { asleep: true };
export type BoardStatus = 'todo' | 'doing' | 'done';
export type CreateBoardTask = { agentId: string; title: string; helper?: string | null; status?: BoardStatus };
export type UpdateBoardTask = Partial<CreateBoardTask> & { version?: number; resultUrl?: string | null };
export type BoardTask = {
  id: string;
  title: string;
  status: BoardStatus;
  owner: { agentId: string; name: string; helper: string | null };
  resultUrl: string | null;
  conversationId: string | null;
  conversationNumber: number | null;
  createdBy: { kind: 'member' | 'agent'; agentId: string | null };
  createdAt: string;
  updatedAt: string;
  version: number;
};

export type TeamHarnessId = CrewHarnessId;
export type TeamHarnessName = CrewHarnessName;
export type TeamHarness = CrewHarness;
export type TeamMessage = CrewMessage;
export type TeamSession = CrewSession;
export type TeamList = CrewList;
export type TeamStart = CrewStart;
export type TeamSend = CrewSend;
export type TeamMemberMessage = CrewMemberMessage;
export type TeamScreen = CrewScreen;
export type TeamMessages = { messages: TeamMessage[]; asleep?: boolean };

export type ScreenHold = { held: boolean; until: string | null } & (
  | { parts?: never; reason?: never; leaseMs?: never }
  | { parts: { browser: boolean; computer: boolean }; reason: 'asleep' | 'too_slow' | 'refused' | 'worker_unreachable' | 'handed_back' | null; leaseMs?: number }
);

export type ComputerUse = { enabled: boolean; desktopId: string | null; state: AgentState | null; shared: boolean };
export type BrowserStatus = { status: 'desktop'; message: string } | { status: 'cloud'; open: boolean } | { status: 'none' };

/** The look of a Hoppy. Every key is optional; each value is a word from the Hoppy look lists. */
export type HoppyLook = { gear?: string; eyes?: string; eyeLook?: string; mouth?: string; eyewear?: string; outfit?: string };

export type Agent = {
  id: string;
  name: string;
  image: string;
  hasComputer?: boolean;
  state: AgentState;
  working?: boolean;
  reason?: 'hold' | 'insufficient_credit' | 'fault' | null;
  lightSleepSeconds: number;
  deepSleepSeconds: number;
  crewAwakeLimitSeconds?: number;
  tokenCap?: number | null;
  tokensUsed?: number | null;
  /** The look the members chose, or null for the default. An older Brain leaves the key out. */
  look?: HoppyLook | null;
  baseAgentId: string | null;
  externalUserId: string | null;
  harness: { id: string; name: string; version: string | null } | null;
  model: string | null;
  site: { port: number; public: boolean } | null;
  size: { cpus: number; memoryMb: number; diskMb: number } | null;
  ownerId: string | null;
  payerBound?: { plan: 'Claude' | 'ChatGPT' | 'personal'; personName?: string };
  claudePlanStatus?: 'pending' | 'signed_in' | 'signed_out' | 'near_limit' | 'at_limit' | 'provider_off';
  lastActiveAt: string;
  createdAt: string;
  purpose?: string | null;
  /** On full roster rows, true when the signed-in workspace owner may choose this Hoppy during creation. False for keys. Older Brains and limited rows may omit it. */
  workflowOwnerEligible?: boolean;
};

/** The answer of agents.wake(id, { wait: 0 }). resumed is null while the wake is under way. */
export type WakeStarted = Agent & ({ stage: 'awake'; resumed: false } | { stage: 'joined' | 'resuming' | 'starting'; resumed: null });

export type CreateAgent = {
  name: string;
  payer?: 'claude_plan' | 'chatgpt_plan';
  harness?: string;
  image?: string;
  model?: string;
  instructions?: string | null;
  useDefaultInstructions?: boolean;
  env?: Record<string, string>;
  cpus?: number;
  memoryMb?: number;
  diskMb?: number;
  lightSleepSeconds?: number;
  deepSleepSeconds?: number;
  tokenCap?: number | null;
  site?: { port: number; public: boolean };
};

export type ProducedFile = { path: string; fileRef?: string; fileId?: string; size: number; modifiedAt: string };
export type ChatRetry = { messageId: string; status: 'failed'; revision: string };
/** A saved picture: its id for the pictures option of a send, and the size of its JPEG in pixels. */
export type ChatPicture = { id: string; width: number; height: number };
export type ChatReply = { messageId: string; response: string; files: ProducedFile[]; filesUnavailable?: true; agentId?: string; conversationId?: string | null; questionId?: string | null; layout?: ReplyLayout | null };
export type Resized = { agent: Agent; applied: boolean; waitingForIdle: boolean; restartBy: string | null };
export type ExecResult = { exitCode: number; stdout: string; stderr: string };
export type FileEntry = { name: string; fileRef?: string; type: 'file' | 'dir' | 'link' | 'other'; size: number; modifiedAt: string };
export type FileView = { kind: 'folder'; path: string; entries: FileEntry[] } | { kind: 'file'; path: string; bytes: Uint8Array; contentType: string };
/** A path on the agent: one that does not start with / is taken as under /data. */
export const agentPath = (path: string) => (path.startsWith('/') ? path : `/data/${path}`);
export type Conversation = { id: string; instance?: string; number?: number | null; source: string; title: string; titleSource?: 'first_message' | 'member' | 'generated'; createdAt: string; lastAt: string; messages: number; preview?: string; previewSource?: 'crew'; previewAuthor?: string; pinned?: boolean; done?: boolean; ask?: { kind: 'question' | 'approval'; question: string; options: string[] } | null; unread?: number | null; lastReplyStatus?: MessageStatus['status'] | null };
export type BossMemory = { note: string; revision: number };
export type BossTopic = { version: number; held: boolean };
export type BossHistory = {
  generation: number;
  topic?: BossTopic;
  turns: { sequence: number; role: 'member' | 'boss'; text: string; timestamp: string; requestId: string; workflowRelated?: boolean; refusedWorkflowId?: string; planId?: string; status: 'pending' | 'done' | 'interrupted'; endedAtLimit?: boolean; continuesRequestId?: string | null; continueChoice?: true; toolSteps?: BossReply['toolSteps']; billingGuidance?: true }[];
  cursor: string | null;
  memorySuggestion?: BossMemory & { requestId: string };
};
export type BossProgress = {
  requestId: string;
  status: 'pending' | 'done' | 'interrupted';
  toolSteps: { label: string; outcome: 'done' | 'card' }[];
};

type BossPlan = {
  id: string;
  expiresAt: string;
  creditNote?: string;
  reviewHash?: string;
  steps: {
    kind: 'createAgent' | 'sendFirstMessage' | 'createWorkflowDraft' | 'setSchedule' | 'pauseSchedule' | 'wakeAgent' | 'sleepAgent' | 'restartAgent' | 'sendMessage';
    label: string;
    arguments: Record<string, string>;
  }[];
};
/** One step of a Boss card: what Boss wants to do, on what, and what changes. */
export type BossCardStep = {
  title: string;
  what: string;
  target: { kind: string; displayName: string; shortId: string; workspaceName: string };
  changes?: { name: string; before: unknown; after: unknown }[];
  cost?: string | null;
  textSent?: string | null;
};
/** A card Boss put up. Nothing on it has run. */
export type BossCard = BossCardStep & { steps: BossCardStep[]; typedName?: { required: boolean; displayName: string }; undo: string; sourceNote: string | null; expiresMs: number };
export type BossCardReceipt = { outcome: 'done' | 'pending' | 'refused' | 'unconfirmed' | 'not_run'; href: string; step?: number; label?: string; target?: string; message?: string };
/** A card as read. An open one carries the revision and hash that an Allow sends back. */
export type BossCardRead = { id: string } & (
  | { state: 'open'; revision: number; hash: string; card: BossCard }
  | { state: 'running' | 'done'; receipts?: BossCardReceipt[] }
  | { state: 'cancelled' | 'expired' }
);

type BossProposal = {
  catalogVersion: string;
  operation: string;
  arguments: Record<string, unknown>;
  resolvedIds: Record<string, string>;
  displayNames: Record<string, string>;
  expiresAt: string;
};

export type BossLine = { from: 'you' | 'boss'; text: string };
export type BossApprovalMode = 'ask' | 'auto' | 'bypass';
export type BossApprovalModeReset = 'key_revoked' | 'key_expired' | 'grant_ended' | 'key_unavailable';
export type BossApprovalModeState = {
  mode: BossApprovalMode;
  bypassWarningConfirmed: boolean;
  warning: string;
  seq: number | null;
  reset?: BossApprovalModeReset;
  resetMessage?: string;
};
export type BossReply = {
  money?: true;
  topic?: BossTopic;
  visitLabel?: string;
  plan?: BossPlan;
  planId?: string;
  proposal?: BossProposal;
  /** The cards this reply put up, read with `boss.proposal`. Boss may answer a wanted change this way instead of with a plan. */
  proposalId?: string;
  proposalIds?: string[];
  workflowRelated?: boolean;
  workflowReviewId?: string;
  say: string;
  action: string;
  value: string;
  /** The approval cap used for this turn. */
  approvalMode?: BossApprovalMode;
  /** The member's effective setting when it differs from what the terminal sent or bypass was reset. */
  currentApprovalMode?: BossApprovalMode;
  reset?: BossApprovalModeReset;
  resetMessage?: string;
  requestId?: string;
  generation?: number;
  status?: 'pending' | 'busy' | 'done' | 'interrupted';
  endedAtLimit?: boolean;
  continueChoice?: true;
  cards?: (
    | { kind: 'hoppies'; total?: number; rows: { agentId: string; name: string; state: string; doing: string; lastAt: string }[] }
    | { kind: 'workflows'; rows: { workflowId: string; name: string; status: string; lastAt: string | null }[] }
    | { kind: 'connect'; channel: 'telegram' | 'slack'; agentId: string; name: string }
    | { kind: 'files'; hoppy: { name: string; id: string }; path: string; entries: { name: string; type: 'folder' | 'file'; size?: number; modified?: string }[]; more?: true }
    | { kind: 'file'; hoppy: { name: string; id: string }; path: string; size: number; text?: string; truncated?: true }
    | { kind: 'run'; workflowId: string; runId?: string; name: string; at: string; status: 'done' | 'failed' | 'running' | 'cancelled' | 'skipped'; failure: string | null }
  )[];
  steps?: { label: string; action: string; value: string }[];
  model?: string;
  toolSteps?: { label: string; outcome: 'done' | 'failed' | 'card' }[];
};
export type SearchHit = { agentId: string; agentName: string; conversationId: string; number?: number | null; conversationTitle: string; messageId: string; role: string; at: string; snippet: string };
export type MessageAuthor = { kind: 'agent'; agentId: string; name?: string } | { kind: 'member'; personId?: string; name?: string };
export type Message = { messageId: string; role: 'user' | 'agent'; text: string; requestedModel?: string | null; status: 'done' | 'failed'; at: string; files: ProducedFile[]; pictures?: ChatPicture[]; filesUnavailable?: true; stopped?: boolean; source?: string; author?: MessageAuthor; revision?: string; attempt?: number; layout?: ReplyLayout | null; answeredQuestion?: AnsweredQuestion; declinedQuestion?: MessageRecord['declinedQuestion']; reason?: string | null };
export type AccountFile = { agentId: string; agentName: string; conversationId: string | null; conversationTitle: string | null; messageId: string; from: 'sent' | 'made'; path: string; fileRef?: string; size: number | null; modifiedAt: string | null; at: string | null };
export type ChannelState = {
  kind: string;
  name: string;
  connected: boolean;
  enabled?: boolean;
  available?: boolean;
  address: string | null;
  allowed: string[];
  lastError: string | null;
  setupUrl?: string | null;
  link?: { label: string; url: string } | null;
};
export type App = { slug: string; name: string; logo: string | null; description?: string | null };
export type Share = { id: string; path: string; createdAt: string; expiresAt: string; downloads: number };
export type FileShare = Share;
export type AppTool = { name: string; description: string | null; label: 'read' | 'write' | 'destructive' };
export type AppConnectKind = 'ready' | 'link' | 'coming_soon';
export type CatalogueApp = App & { description: string | null; connect: AppConnectKind };
export type StreamTicket = { id: string; purpose: string; ticket: string; url: string; expiresAt: string; screenStart?: true };
export type AppAccount = { appAccountId: string; name: string | null; app: App; healthy: boolean; status?: string | null; createdAt: string | null; agents: string[]; allowChanges?: boolean; removalRequested?: boolean };
export type ConnectLink = { url: string; expiresAt: string | null; appAccountId: string };
export type AppConnectResult = ConnectLink | { account: AppAccount };
export type Build = {
  id: string;
  agentId: string | null;
  repo: string;
  ref: string;
  dir: string | null;
  status: 'running' | 'succeeded' | 'failed';
  image: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  log?: string;
};
export type Trigger = {
  id: string;
  type: 'cron' | 'webhook';
  source: 'user' | 'agent';
  enabled: boolean;
  hold?: { code: 'repeat_on_hold'; message: string };
  cron?: string;
  timezone?: string;
  prompt?: string;
  makerMember?: boolean;
  nextRunAt?: string | null;
  createdAt?: string;
};
export type Webhook = {
  id: string;
  url: string;
  events: string[];
  description: string;
  createdAt: string;
  lastDelivery: WebhookDelivery | null;
};
export type WebhookDelivery = {
  eventId: string;
  type: string;
  status: 'pending' | 'delivered' | 'failed';
  attempts: number;
  lastCode: number | null;
  lastError: string | null;
  createdAt: string;
  nextAttemptAt?: string;
};
export type WebhookEvent = { id: string; type: string; createdAt: string; sequence?: number; data: Record<string, unknown> };
export type Skill = {
  name: string; description?: string; source: 'built-in' | 'upload'; installedAt: string;
  bytes?: number; text?: string; textHidden?: boolean; updatedAt?: string; createdBy?: string | null; updatedBy?: string | null;
  skipped?: boolean; skippedReason?: string;
};
export type SkillApplied = { applied: boolean; appliesAtNextStart: boolean; waitingForIdle: boolean; restartBy: string | null };

export type ToolServer = { id: string; name: string; url: string; headers: string[]; tools: string[]; error: string | null; createdAt: string };
export type ApprovalRule = { toolKey: string; createdAt: string; setBy: { personId: string; name: string } | null };
export type ApprovalMode = 'ask' | 'auto' | 'bypass';
export type ApprovalPolicy = {
  mode: ApprovalMode;
  lowRisk: { name: string; label: string }[];
  bypassConfirmedAt: string | null;
  changedAt: string | null;
  changedBy: string | null;
};
export type Tools = { tools: { name: string; on: boolean }[]; off: string[] };
export type Activity = { at: string; kind: string; detail: Record<string, unknown> };
export type Step = { id?: string; at: string; tool: string; detail: string; questions?: { prompt: string; choices: string[] }[] };
export type LogLine = { at: string; stream: 'stdout' | 'stderr'; line: string; continued?: true };
export type AgentStats = {
  uptimeSeconds: number | null;
  cpuPercent: number | null;
  memoryBytes: number | null;
  memoryLimitBytes: number | null;
  netRxBytes: number | null;
  netTxBytes: number | null;
  readAt?: string;
  invocations: number;
  monthSince?: string | null;
  monthUptimePercent?: number | null;
  monthRestarts?: number | null;
  diskUsedBytes?: number | null;
  diskLimitBytes?: number | null;
};
export type WorkflowInput = { name: string; type?: 'text' | 'number'; default?: string | number | null; about?: string };
export const workflowRunEnded = (status: string) => status !== 'queued' && status !== 'running';
/** The files a run or result made, from its folders (a one-shot result's are under "result:out"). */
export const madeFiles = (run: WorkflowRun): RunFile[] =>
  Object.values((run.folders ?? {}) as Record<string, RunFile[]>).flatMap((list) => (Array.isArray(list) ? list : []));
export type WorkflowTestApproval = 'approved' | 'rejected';
/** A new batch id, as the brain wants one: 8 to 40 lowercase letters, digits or dashes. */
export const newBatchId = () => `b-${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;

export type BatchResult = { ok: true; agent: Agent } | { ok: false; error: { code: string; message: string } };
export type QuestionChoiceKind = 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';
export type PendingQuestion = {
  serverNow?: number;
  permissionSource?: 'worker' | 'sms_buy' | 'sms_held' | 'schedule_add' | 'browser_sign_in';
  questionId: string;
  prompt: string;
  fullPrompt?: string;
  questionType: string;
  expiresAt: number;
  choices?: string[];
  choiceKinds?: QuestionChoiceKind[];
  approvalScope?: string;
  askedAt?: number;
  answerFailureSeq?: number;
};
export type WaitingQuestion = Omit<PendingQuestion, 'expiresAt'> & {
  agentId: string;
  agentName: string;
  conversationId: string | null;
  messageId: string;
  askedAt: number;
  expiresAt?: number;
  kind?: 'agent_question' | 'reply_question';
  canAnswer?: boolean;
};
export type ActivitySeen = { itemIds: string[]; nextCursor: string | null };
export type FeedbackReason =
  | 'wrong_answer' | 'incomplete' | 'off_topic' | 'ignored_instructions' | 'unsafe' | 'hard_to_read' | 'too_slow' | 'other';
export type FeedbackInput = { value: 1 | -1; reasons?: FeedbackReason[] };
export type Feedback = { messageId: string; value: 1 | -1 | null; reasons: FeedbackReason[]; updatedAt: string | null };
export type BossFeedback = Omit<Feedback, 'messageId'> & { generation: number; requestId: string };

export type WaitingQuestions = { questions: WaitingQuestion[]; nextCursor: string | null };
export type FailedMessage = {
  agentId: string;
  agentName: string | null;
  status: 'failed' | 'cancelled';
  reason: string;
  line: string;
  sentAt: number;
  count: number;
  laterSuccess: boolean;
};
export type FailedMessages = { failures: FailedMessage[]; more: boolean };
export type TeamThreadMessage = {
  id: string; from: { id: string; name: string }; to: { id: string; name: string }; text: string;
  reply: string | null; error: string | null; status: 'running' | 'done' | 'failed'; depth: number; sentAt: string; endedAt: string | null;
};
export type TeamThread = { messages: TeamThreadMessage[]; nextCursor: string | null };
export type TeamThreadStarted = { leadAgentId: string; withAgentId: string; conversationId: string; messageId: string };

type RunsSource = { kind: 'hoppy' | 'workflow'; sourceId: string; name: string };
export type RunsPage = {
  shownSources?: number;
  totalSources?: number;
  schedules: (RunsSource & { id: string; cron: string; enabled: boolean; timezone: string; nextRunAt: string | null })[];
  runs: (RunsSource & {
    id: string; status: string; createdAt: string | null; resultUrl: string;
    /** Older brains can omit this flag. Treat an absent flag as false. */
    hasChat?: boolean;
    usage?: { tokens: number; activeMs?: number; settled?: boolean };
  })[];
  nextCursor: string | null;
};

export type MessageStatus = {
  runId?: string;
  agentId?: string;
  messageId: string;
  status: MessageRecord['status'];
  /** The chat for a waiting question or, for its sender, an expired question. */
  conversationId?: string | null;
  question?: PendingQuestion;
  answeredQuestion?: AnsweredQuestion;
  declinedQuestion?: MessageRecord['declinedQuestion'];
  response: string | null;
  layout?: ReplyLayout | null;
  error: string | null;
  /** Why the platform stopped the message, such as question_expired. Older responses may omit this. */
  reason?: string | null;
  failure?: MessageRecord['failure'];
  /** The cause of a failed model call: a closed-list code, the HTTP status and the duration in ms. It holds no text. */
  cause?: { code: string; status: number; durationMs: number };
  /** The code a worker sent for a failed message that shows agent_error: model_failed or question_expired. Any other code gives no field. */
  workerCode?: 'model_failed' | 'question_expired';
  terminalCursor?: string;
  files: ProducedFile[];
  filesUnavailable?: true;
};
type UsageCounts = { calls: number; failed: number; prompt_tokens: number; completion_tokens: number };
type UsageSource = UsageCounts & { source: 'platform' | 'own_key' };
/** The workspace's model calls from the local midnight of its saved usage zone, as the brain counts them. An older brain sends none. */
export type UsageToday = {
  zone: string;
  since: string;
  resetsAt: string;
  serverTime: string;
  total: UsageCounts;
  boss: UsageCounts;
  bySource: UsageSource[];
};
export type UsageZone = { usage_zone: string; changedAt: string | null; nextChangeAt: string | null };
export type Usage = {
  days: number;
  tokensAre: string;
  daily: (UsageCounts & { day: string })[];
  byAgent: { agent_id: string; calls: number }[];
  boss?: UsageCounts | null;
  bySource?: UsageSource[];
  today?: UsageToday;
};
export type AgentUsage = { days: number; since?: string; window?: 'today'; zone?: string; resetsAt?: string; serverTime?: string; tokensAre: string; models: Record<string, unknown>[]; refused?: { reason: string; calls: number }[]; unlabelled?: Record<string, unknown> | null; totals?: Record<string, unknown> | null; recentFailures: Record<string, unknown>[] | null; bySource?: (UsageSource & { cached_tokens: number; uncounted: number })[] };

export type AccountCredit = {
  balance: {
    currency: string;
    settledBalance: string;
    outstandingReservations: string;
    availableBalance: string;
    lowCreditNotice: { threshold: string; emailsEnabled: boolean; notified: boolean };
  };
  month?: { from: string; to: string; models: string; agents: string; total: string };
  automaticTopUp?: { threshold: string; amount: string; enabled: boolean; stopped: boolean };
  readAt: string;
  you: { personId: string; role: 'owner' | 'admin' | 'developer' | 'viewer' };
};

export type AccountTelemetry = { on: boolean; allowed: boolean };
export type AgentTelemetry = AccountTelemetry & { own: boolean | null; account: boolean };

export type TelemetryCall = {
  at: string;
  accountId: string;
  harness: string | null;
  model: string | null;
  servedModel: string | null;
  status: number | null;
  durationMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cachedTokens: number | null;
};

export type AgentTelemetryHistory = AgentTelemetry & {
  hours: number;
  calls: TelemetryCall[];
  totals: { calls: number; failed: number; inputTokens: number; outputTokens: number; cachedTokens: number };
};

export type TelemetryChange = {
  at: string;
  accountId: string;
  agentId: string | null;
  who: string;
  switch: 'telemetry';
  scope: 'account' | 'agent';
  old: boolean | null;
  new: boolean | null;
};

export type Caller = {
  kind: 'operator' | 'key' | 'member';
  accountId: string | null;
  role: 'admin' | 'member' | 'viewer' | null;
  scopes: string[];
  member?: Record<string, unknown> | null;
  keyId?: string;
  confirmedScreenHold?: true;
  chatPictures?: true;
};
export type MemberStatus = { personId: string; state: 'active' | 'away'; text: string | null; updatedAt: string };
export type ApiKey = { id: string; name: string; origin: 'device' | 'api'; own: boolean; prefix: string; scopes: string[]; createdAt: string; expiresAt: string | null; lastUsedAt: string | null; revokedAt: string | null };
export type KeyExpiry = { expiresInDays?: number; expiresAt?: string | Date };
export type Customer = {
  accountId: string;
  externalId: string;
  displayName: string | null;
  status: 'active' | 'suspended';
  tokenCapMonthly?: number | null;
  tokensThisMonth?: number;
  agents: { id: string; baseAgentId: string | null; state: AgentState }[];
  createdAt: string;
};
export type CustomerScope = 'chat' | 'console' | 'logs' | 'files';
export type CustomerToken = { token: string; expiresAt: string; scopes: CustomerScope[] };
export type Serving = { maxInstances: number; warmPool: number; instances: number; warmReady: number; warmStarting: number };
export type FrontDoorMessage = {
  messageId: string;
  externalUserId: string;
  agentId: string | null;
  status: 'provisioning' | 'queued' | 'replied' | 'failed';
  reply: string | null;
  error?: string | null;
  reason?: string | null;
  replayed?: boolean;
};

export type GitHubInstallation = {
  installationId: number;
  githubAccount: { login: string; id: number; type: 'User' | 'Organization' };
  githubUser: { login: string; id: number };
  boundBy: string;
  boundAt: string;
  installed: boolean;
  suspended: boolean;
  repositorySelection: 'all' | 'selected' | null;
  repositories?: string[];
  repositoriesMore?: true;
};

export type SlackDelivery = {
  id: string; agentId: string; agentName: string; teamName: string; state: 'sending' | 'failed';
  reason: string | null; retry: boolean; at: string;
};

export type SlackInstallation = { teamId: string; enterpriseId: string | null; name: string; handle: string; installedBy: string; since: string; revision: string; disconnectPending?: true };
