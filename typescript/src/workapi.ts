import { type ChatEvent, LiveReader, sendBody, starting } from './stream.ts';
import { readResultTrail, readRunTrail } from './trail.ts';
import { type BatchView, type BudgetChange, type BuilderMilestone, type BuilderMilestoneEvent, type BuilderRecord, type BuilderView, type ComputerState, type DraftView, type FileAt, type FolderDeleted, type FolderView, type ResultPage, type RunPage, type Sample, type ScheduleSettings, type SetupComputer, type TemplateInfo, type TrailRow, type VersionSummary, type WorkflowBudget, type WorkflowPending, type WorkflowRun, type WorkflowRunBegun, type WorkflowRunCost, type WorkflowSchedule, type WorkflowSpec, type WorkflowSummary, type WorkflowView, type WorkspacePendingPage, cleanBuilder, cleanFolder, cleanRun, cleanSample, cleanTrail, cleanView } from './workflows.ts';
import { type Build, type CreateAgent, type RunsPage, type StreamTicket, type Trigger, type Webhook, type WebhookDelivery, type WorkflowInput, type WorkflowTestApproval, newBatchId, workflowRunEnded } from './types.ts';
import { AgentHostError, CHECK_MS, type Inner, pollEvery, q, readBytes, seg, serverEvents, waitMs } from './wire.ts';
import type { Hoppy } from './index.ts';

export function workApi(this: Hoppy, p: Inner) {
  const now = () => p.clock().now();
  const pause = (ms: number, signal?: AbortSignal) => p.clock().sleep(ms, signal);
  const sleep = (ms: number) => pause(ms);
  const builderMessage = (id: string, messageId: string, opts?: { deadline: number; signal?: AbortSignal }) =>
    this.request<BuilderRecord>('GET', `/v1/workflows/${seg(id)}/builder/messages/${seg(messageId)}`, undefined, opts);
  const readBuilderRecord = async (id: string, messageId: string, record: BuilderRecord, deadline: number, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const started = now();
    if (started >= deadline) return record;
    const readDeadline = Math.min(deadline, started + p.timeout() * 1000);
    return builderMessage(id, messageId, { deadline: readDeadline, signal }).catch((error: unknown) => {
      if (readDeadline === deadline && !signal?.aborted && now() >= deadline && error instanceof Error &&
        (error.name === 'TimeoutError' || ('timedOut' in error && error.timedOut === true))) return record;
      throw error;
    });
  };
  const tickets = {
    /**
     * A one-use ticket. A signed-in member can wake the agent, which can take up to 90 s.
     * API keys receive 403 key_screen_not_allowed for 'screen' and 403 session_required for 'screen_awake'.
     * 'screen_awake' never wakes the agent and answers 409 agent_asleep.
     */
    create: (agentId: string, input: { purpose: 'terminal' } | { purpose: 'screen' | 'screen_awake' } | { purpose: 'file'; path: string; watch: true }) =>
      this.request<StreamTicket>('POST', `/v1/agents/${seg(agentId)}/tickets`, input, { timeout: 120 }),
    /** Ends a ticket: one not opened yet can no longer be, and a stream open with it closes. */
    revoke: (agentId: string, ticketId: string) =>
      this.request<{ revoked: boolean; streamsClosed: number }>('DELETE', `/v1/agents/${seg(agentId)}/tickets/${seg(ticketId)}`),
  };

  const runs = {
    list: (opts: { limit?: number; cursor?: string } = {}) =>
      this.request<RunsPage>('GET', `/v1/runs${q({ limit: opts.limit, cursor: opts.cursor })}`),
  };

  const workflows = {
    templates: async () => {
      const r = await this.request<{ templates: TemplateInfo[]; builder?: unknown }>('GET', '/v1/workflow-templates');
      return { templates: r.templates, builder: typeof r.builder === 'boolean' ? r.builder : null };
    },
    list: async () => (await this.request<{ workflows: WorkflowSummary[] }>('GET', '/v1/workflows')).workflows,
    /** Requires agents scope. A signed-in workspace owner can send an eligible ownerAgentId. API keys omit it. A refused owner choice returns 403 owner_not_hoppy. */
    create: async (input: { name?: string; template?: string; ownerAgentId?: string } = {}) => cleanView(await this.request<WorkflowView>('POST', '/v1/workflows', input)),
    get: async (id: string, opts: { runs?: 'active' } = {}) => cleanView(await this.request<WorkflowView>('GET', `/v1/workflows/${seg(id)}${q({ runs: opts.runs })}`)),
    rename: async (id: string, name: string) => cleanView(await this.request<WorkflowView>('PATCH', `/v1/workflows/${seg(id)}`, { name })),
    /** Names the Hoppy responsible for the workflow. A member's change applies (the view); a key's waits for a member as a pending change of kind owner. */
    setOwner: async (id: string, ownerAgentId: string): Promise<WorkflowView | { pending: WorkflowPending }> => {
      const r = await this.request<WorkflowView | { pending: WorkflowPending }>('PATCH', `/v1/workflows/${seg(id)}`, { ownerAgentId });
      return 'pending' in r ? r : cleanView(r);
    },
    /** Cancels its runs and removes its computers, files and records. */
    delete: (id: string) => this.request<null>('DELETE', `/v1/workflows/${seg(id)}`),
    setup: async (id: string, computer?: SetupComputer) => cleanView(await this.request<WorkflowView>('POST', `/v1/workflows/${seg(id)}/setup${q({ computer })}`)),
    test: async (id: string, opts: { approval?: WorkflowTestApproval } = {}) =>
      cleanRun((await this.request<{ run: WorkflowRun }>('POST', `/v1/workflows/${seg(id)}/test`, opts.approval ? { approval: opts.approval } : undefined)).run),
    files: {
      /** Sends one file of a batch (raw bytes, at most 25 MB); the same name again in the batch replaces it. Then runs.start with the batch. */
      upload: (id: string, batch: string, name: string, data: Uint8Array | string) =>
        this.request<BatchView>(
          'PUT',
          `/v1/workflows/${seg(id)}/files${q({ batch, name })}`,
          typeof data === 'string' ? new TextEncoder().encode(data) : data,
          { retry: true }
        ),
      download: async (id: string, file: FileAt) => {
        const f = (file ?? {}) as { run?: string; path?: string; sample?: string; example?: string };
        return readBytes(this.request<Response>('GET', `/v1/workflows/${seg(id)}/files${q({ run: f.run, path: f.path, sample: f.sample, example: f.example })}`, undefined, { raw: true }));
      },
    },
    runs: {
      /** Starts the newest saved version, or refuses if expectedVersion differs. The same idempotencyKey within a day returns the original run. */
      start: async (id: string, input: ({ batch: string } | { inputs?: Record<string, string | number> }) & { expectedVersion?: number }, opts: { idempotencyKey?: string } = {}) =>
        cleanRun((await this.request<{ run: WorkflowRun }>('POST', `/v1/workflows/${seg(id)}/runs`, input ?? {}, opts.idempotencyKey ? { headers: { 'Idempotency-Key': opts.idempotencyKey } } : {})).run),
      list: async (id: string, limit?: number) => ((await this.request<{ runs: WorkflowRun[] }>('GET', `/v1/workflows/${seg(id)}/runs${q({ limit })}`)).runs ?? []).map(cleanRun),
      /** Reads a run and its trail with read or agents scope. Viewer responses omit cost. Logs, trail notes and tool calls require agents. */
      get: async (id: string, run: string, opts: { since?: number } = {}): Promise<RunPage> => {
        const page = await this.request<RunPage>('GET', `/v1/workflows/${seg(id)}/runs/${seg(run)}${q({ since: opts.since })}`);
        return { ...page, run: cleanRun(page.run), trail: (page.trail ?? []).map(cleanTrail) };
      },
      cancel: async (id: string, run: string) => cleanRun((await this.request<{ run: WorkflowRun }>('POST', `/v1/workflows/${seg(id)}/runs/${seg(run)}/cancel`)).run),
      cost: async (id: string, run: string): Promise<WorkflowRunCost> => {
        const { cost, credit } = await this.request<{ cost: Omit<WorkflowRunCost, 'credit'>; credit?: WorkflowRunCost['credit'] }>(
          'GET', `/v1/workflows/${seg(id)}/runs/${seg(run)}/cost`,
        );
        return credit === undefined ? cost : { ...cost, credit };
      },
      trail: (id: string, run: string, opts: { since?: number } = {}): Promise<TrailRow[]> =>
        readRunTrail((since) => this.workflows.runs.get(id, run, { since }), opts.since),
      /** Polls until the run ends or throws run_timeout. Set throwOnTimeout: false to receive the latest run. */
      wait: async (id: string, run: WorkflowRun, opts: { timeoutMs?: number; pollMs?: number; signal?: AbortSignal; throwOnTimeout?: boolean } = {}): Promise<WorkflowRun> => {
        const deadline = now() + waitMs(opts.timeoutMs, 1_800_000);
        const pollMs = pollEvery(opts.pollMs);
        while (!workflowRunEnded(run.status)) {
          if (now() >= deadline) {
            if (opts.throwOnTimeout === false) return run;
            throw new AgentHostError(202, 'run_timeout', `run ${run.id} is still ${run.status}; read it with workflows.runs.get to keep waiting`);
          }
          await pause(Math.min(pollMs, Math.max(deadline - now(), 0)), opts.signal);
          run = (await this.workflows.runs.get(id, run.id)).run;
        }
        return run;
      },
      begin: async (
        id: string,
        input: { files: { name: string; data: Uint8Array | string }[]; batch?: string } | { inputs: Record<string, string | number> } | { batch: string },
        opts: { idempotencyKey?: string; expectedVersion?: number; waitSeconds?: number; pollMs?: number; signal?: AbortSignal; onStarted?: (run: WorkflowRun) => void; onCostError?: (error: unknown) => void } = {}
      ): Promise<WorkflowRunBegun> => {
        const given = (input ?? {}) as { files?: { name: string; data: Uint8Array | string }[]; inputs?: Record<string, string | number>; batch?: string };
        const byFiles = Array.isArray(given.files) && given.files.length > 0;
        const byInputs = given.inputs !== undefined;
        if ([byFiles, byInputs, !byFiles && typeof given.batch === 'string'].filter(Boolean).length !== 1 || (byInputs && given.batch !== undefined))
          throw new TypeError('runs.begin takes one of files (at least one), inputs or a batch already sent');
        const waiting = opts.waitSeconds !== undefined;
        const deadline = now() + waitMs(opts.waitSeconds === undefined ? 0 : opts.waitSeconds * 1000, 0);
        const pollMs = pollEvery(opts.pollMs);
        const go = <T>(fn: () => Promise<T>) => (waiting ? whileStarting(fn, deadline, pollMs, opts.signal) : fn());
        const batch = byFiles ? (given.batch ?? newBatchId()) : given.batch;
        if (byFiles) for (const f of given.files!) await go(() => this.workflows.files.upload(id, batch!, f.name, f.data));
        const keyed = opts.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : {};
        let run = await go(() => this.workflows.runs.start(id, { ...(batch !== undefined ? { batch } : { inputs: given.inputs! }), expectedVersion: opts.expectedVersion }, keyed));
        opts.onStarted?.(run);
        const at = batch !== undefined ? { batch } : {};
        if (!waiting) return { run, trail: [], cost: null, ended: workflowRunEnded(run.status), ...at };
        run = await this.workflows.runs.wait(id, run, { timeoutMs: Math.max(deadline - now(), 0), pollMs, signal: opts.signal, throwOnTimeout: false });
        if (!workflowRunEnded(run.status)) return { run, trail: [], cost: null, ended: false, ...at };
        const trail = await this.workflows.runs.trail(id, run.id);
        const cost = run.cost ?? (await this.workflows.runs.cost(id, run.id).catch((error: unknown) => {
          opts.onCostError?.(error);
          return null;
        }));
        return { run, trail, cost, ended: true, ...at };
      },
    },
    folder: {
      /** List 1,000 names. Use a directory's pathRef as path when present. For more, use nextAfter or the last name as after. */
      list: async (id: string, path = '', opts: { after?: string } = {}) =>
        cleanFolder(await this.request<FolderView>('GET', `/v1/workflows/${seg(id)}/folder${q({ path: path || undefined, after: opts.after || undefined })}`)),
      read: async (id: string, path: string) => readBytes(this.request<Response>('GET', `/v1/workflows/${seg(id)}/folder/file${q({ path })}`, undefined, { raw: true })),
      /** Deletes path: a file, or a folder with everything under it (never the top). Frees the bytes at once; cannot be undone. */
      delete: (id: string, path: string) => this.request<FolderDeleted>('DELETE', `/v1/workflows/${seg(id)}/folder${q({ path })}`),
      /** Deletes one file; a folder is refused 409 is_folder. Cannot be undone. */
      deleteFile: (id: string, path: string) => this.request<FolderDeleted>('DELETE', `/v1/workflows/${seg(id)}/folder/file${q({ path })}`),
    },
    /** Null means the default budget. An API key can lower it. A signed-in member must confirm an increase. */
    budget: {
      get: async (id: string) => (await this.request<{ budget: WorkflowBudget }>('GET', `/v1/workflows/${seg(id)}/budget`)).budget,
      set: (id: string, change: BudgetChange) => this.request<{ budget: WorkflowBudget } | { pending: WorkflowPending }>('PUT', `/v1/workflows/${seg(id)}/budget`, change),
    },
    /** Runs the newest saved version. A schedule proposed by a key waits for a signed-in member to confirm. */
    schedule: {
      get: async (id: string) => (await this.request<{ schedule: WorkflowSchedule }>('GET', `/v1/workflows/${seg(id)}/schedule`)).schedule,
      set: (id: string, s: ScheduleSettings) =>
        this.request<{ schedule: WorkflowSchedule } | { pending: WorkflowPending }>('PUT', `/v1/workflows/${seg(id)}/schedule`, s),
      remove: async (id: string) => (await this.request<{ schedule: WorkflowSchedule }>('DELETE', `/v1/workflows/${seg(id)}/schedule`)).schedule,
      pause: async (id: string) => (await this.request<{ schedule: WorkflowSchedule }>('POST', `/v1/workflows/${seg(id)}/schedule/pause`)).schedule,
      resume: (id: string) => this.request<{ schedule: WorkflowSchedule } | { pending: WorkflowPending }>('POST', `/v1/workflows/${seg(id)}/schedule/resume`),
      next: async (id: string, n?: number) => (await this.request<{ next: string[] }>('GET', `/v1/workflows/${seg(id)}/schedule/next${q({ n })}`)).next ?? [],
    },
    /** Confirming, approving or rejecting a pending change requires a signed-in member. */
    pending: {
      listWorkspace: (opts: { limit?: number; cursor?: string } = {}) =>
        this.request<WorkspacePendingPage>('GET', `/v1/workflows/pending${q(opts)}`),
      list: async (id: string) => (await this.request<{ pending: WorkflowPending[] }>('GET', `/v1/workflows/${seg(id)}/pending`)).pending ?? [],
      get: async (id: string, pendingId: string) => (await this.request<{ pending: WorkflowPending }>('GET', `/v1/workflows/${seg(id)}/pending/${seg(pendingId)}`)).pending,
      confirm: async (id: string, pendingId: string): Promise<WorkflowPending | null> =>
        (await this.request<{ pending: WorkflowPending | null }>('POST', `/v1/workflows/${seg(id)}/pending/${seg(pendingId)}/confirm`)).pending,
      reject: async (id: string, pendingId: string): Promise<WorkflowPending | null> =>
        (await this.request<{ pending: WorkflowPending | null }>('POST', `/v1/workflows/${seg(id)}/pending/${seg(pendingId)}/reject`)).pending,
      /** Pass change.argsHash to approve exactly what the member read. A changed approval returns 409. */
      approve: async (id: string, pendingId: string, argsHash: string): Promise<WorkflowPending | null> =>
        (await this.request<{ pending: WorkflowPending | null }>('POST', `/v1/workflows/${seg(id)}/pending/${seg(pendingId)}/confirm`, { argsHash })).pending,
    },
    /** A draft spec can be set with ifHash to reject an outdated write. Saving requires a passed draft test. */
    draft: {
      get: (id: string) => this.request<DraftView>('GET', `/v1/workflows/${seg(id)}/draft`),
      set: (id: string, spec: WorkflowSpec | Record<string, unknown>, opts: { ifHash?: string } = {}) =>
        this.request<DraftView>('PUT', `/v1/workflows/${seg(id)}/draft`, { spec, ...(opts.ifHash ? { ifHash: opts.ifHash } : {}) }),
      /** Applies edit to a fresh copy. Tries up to three times if the draft changes. */
      change: async (id: string, edit: (spec: Record<string, unknown>) => Record<string, unknown> | void) => {
        for (let attempt = 1; ; attempt++) {
          const d = await this.workflows.draft.get(id);
          const copy = structuredClone(d.draft) as unknown as Record<string, unknown>;
          const spec = edit(copy) ?? copy;
          try {
            return await this.workflows.draft.set(id, spec, { ifHash: d.hash });
          } catch (e) {
            if (!(e instanceof AgentHostError) || e.code !== 'draft_changed' || attempt >= 3) throw e;
          }
        }
      },
      setInputs: (id: string, inputs: WorkflowInput[] | null) =>
        this.workflows.draft.change(id, (spec) => {
          if (inputs === null) return void delete spec.inputs;
          spec.inputs = inputs.map((i) => ({ name: i.name, type: i.type ?? 'text', default: i.default ?? null, about: i.about ?? '' }));
          spec.inbox = null;
        }),
      setFolder: (id: string, name: string | null) =>
        this.workflows.draft.change(id, (spec) => {
          if (name === null) delete spec.folder;
          else spec.folder = name;
        }),
      setKeep: (id: string, step: string, branch: string, keep: 'folder' | 'folder-latest' | null) =>
        this.workflows.draft.change(id, (spec) => {
          const b = ((spec.steps as Record<string, { branches?: Record<string, Record<string, unknown>> }> | undefined)?.[step]?.branches ?? {})[branch];
          if (!b) throw new AgentHostError(400, 'bad_spec', `the draft has no step ${step} with a branch ${branch}`);
          if (keep === null) delete b.keep;
          else b.keep = keep;
        }),
    },
    /** What a run of the newest saved version may use at most, in units (no dollars). */
    estimate: async (id: string, input: { inputs?: Record<string, string | number> } = {}) =>
      (await this.request<{ estimate: Record<string, unknown> }>('POST', `/v1/workflows/${seg(id)}/estimate`, input ?? {})).estimate,
    versions: {
      list: async (id: string) => (await this.request<{ versions: VersionSummary[] }>('GET', `/v1/workflows/${seg(id)}/versions`)).versions,
      get: async (id: string, n: number) => (await this.request<{ version: Record<string, unknown> }>('GET', `/v1/workflows/${seg(id)}/versions/${seg(String(n))}`)).version,
      /** Saves the draft as the next version. Returns 409 if the current draft did not pass a test. */
      save: async (id: string) => (await this.request<{ version: VersionSummary }>('POST', `/v1/workflows/${seg(id)}/versions`)).version,
      restore: async (id: string, n: number) => cleanBuilder(await this.request<BuilderView>('POST', `/v1/workflows/${seg(id)}/versions/${seg(String(n))}/restore`)),
    },
    builder: {
      get: async (id: string) => cleanBuilder(await this.request<BuilderView>('GET', `/v1/workflows/${seg(id)}/builder`)),
      wake: (id: string) => this.request<{ computer: ComputerState }>('POST', `/v1/workflows/${seg(id)}/builder/wake`),
      /** Sends 1 to 4000 characters. Waits by default and returns the latest record on timeout. Reuse messageId to retry. Set retry to false to check receipt before replaying the POST. */
      send: async (id: string, message: string, opts: { messageId?: string; timezone?: string; wait?: boolean; retry?: boolean; pollMs?: number; timeoutMs?: number; signal?: AbortSignal } = {}) => {
        const messageId = opts.messageId ?? crypto.randomUUID();
        const started = await this.request<BuilderRecord>('POST', `/v1/workflows/${seg(id)}/builder/messages`, sendBody({ message, ...(opts.timezone ? { timezone: opts.timezone } : {}) }, messageId), { retry: opts.retry ?? true, signal: opts.signal });
        if (opts.wait === false) return started;
        const deadline = now() + (opts.timeoutMs ?? 600_000);
        let r = started;
        while (r.status === 'running' && now() < deadline) {
          await pause(Math.min(opts.pollMs ?? CHECK_MS, Math.max(deadline - now(), 0)), opts.signal);
          r = await readBuilderRecord(id, messageId, r, deadline, opts.signal);
        }
        return r;
      },
      stream: (id: string, message: string, opts: { messageId?: string; timezone?: string; signal?: AbortSignal } = {}): LiveReader =>
        p.workflowLive(id, { messageId: opts.messageId, signal: opts.signal, send: opts.timezone ? { message, timezone: opts.timezone } : { message } }),
      attach: (id: string, messageId: string, opts: { signal?: AbortSignal } = {}): LiveReader => p.workflowLive(id, { messageId, signal: opts.signal }),
      message: (id: string, messageId: string) => builderMessage(id, messageId),
      events: async (id: string, messageId: string, opts: { lastEventId?: string; signal?: AbortSignal } = {}): Promise<AsyncIterable<ChatEvent | BuilderMilestoneEvent | { id: string; name: 'done' | 'failed' }>> =>
        serverEvents(
          await this.request<Response>('GET', `/v1/workflows/${seg(id)}/builder/messages/${seg(messageId)}/events`, undefined, {
            raw: true,
            signal: opts.signal,
            timeout: null,
            headers: { Accept: 'text/event-stream', ...(opts.lastEventId ? { 'Last-Event-ID': opts.lastEventId } : {}) },
          }),
          p.key(), opts.signal,
        ),
      /** Follows an accepted message through events, then checks its record until the deadline. */
      follow: async (id: string, first: BuilderRecord, opts: { deadline: number; signal?: AbortSignal; pollMs?: number; onMilestone?: (milestone: BuilderMilestone) => void }): Promise<BuilderRecord> => {
        const { deadline, signal, pollMs = CHECK_MS, onMilestone } = opts;
        let last: BuilderMilestone | undefined;
        const report = (stage?: BuilderMilestone) => {
          if (!stage || stage === last) return;
          last = stage;
          onMilestone?.(stage);
        };
        report(first.milestone);
        if (first.status !== 'running' || now() >= deadline) return first;
        const stop = new AbortController();
        const timer = new AbortController();
        pause(Math.max(deadline - now(), 0), timer.signal).then(() => stop.abort(), () => {});
        const cut = signal ? AbortSignal.any([signal, stop.signal]) : stop.signal;
        try {
          for await (const event of await this.workflows.builder.events(id, first.messageId, { signal: cut })) {
            if ('kind' in event && event.kind === 'builder.milestone') report(event.milestone);
          }
        } catch {
        } finally {
          timer.abort();
        }
        let record = await readBuilderRecord(id, first.messageId, first, deadline, signal);
        if (record !== first) report(record.milestone);
        while (record.status === 'running' && now() < deadline && !signal?.aborted) {
          await pause(Math.min(pollMs, Math.max(deadline - now(), 0)), signal);
          record = await readBuilderRecord(id, first.messageId, record, deadline, signal);
          report(record.milestone);
        }
        if (record.status === 'running' && now() >= deadline && last && last !== record.milestone) {
          return { ...record, milestone: last };
        }
        return record;
      },
      sendAndFollow: async (id: string, message: string, opts: { timeoutMs: number; signal?: AbortSignal; pollMs?: number; onMilestone?: (milestone: BuilderMilestone) => void }): Promise<BuilderRecord> => {
        const deadline = now() + opts.timeoutMs;
        const first = await this.workflows.builder.send(id, message, { wait: false, signal: opts.signal });
        return this.workflows.builder.follow(id, first, { deadline, signal: opts.signal, pollMs: opts.pollMs, onMilestone: opts.onMilestone });
      },
      draft: async (id: string, op: 'apply' | 'discard' | 'undo', proposal?: string) =>
        cleanBuilder(await this.request<BuilderView>('POST', `/v1/workflows/${seg(id)}/draft`, { op, ...(proposal ? { proposal } : {}) })),
      samples: {
        /** A sample file the builder tests the draft on (at most 5 of 25 MB); expect names the sorter group it should end in. */
        put: async (id: string, name: string, data: Uint8Array | string, opts: { expect?: string } = {}) =>
          cleanSample((
            await this.request<{ sample: Sample }>(
              'PUT',
              `/v1/workflows/${seg(id)}/samples${q({ name, expect: opts.expect })}`,
              typeof data === 'string' ? new TextEncoder().encode(data) : data,
              { retry: true }
            )
          ).sample),
        delete: (id: string, name: string) => this.request<null>('DELETE', `/v1/workflows/${seg(id)}/samples/${seg(name)}`),
      },
      test: async (id: string, opts: { fix?: boolean; approval?: WorkflowTestApproval } = {}) =>
        cleanRun((await this.request<{ run: WorkflowRun }>('POST', `/v1/workflows/${seg(id)}/builder/test`, { fix: !!opts.fix, ...(opts.approval ? { approval: opts.approval } : {}) })).run),
      /** Tests a draft with optional samples, then saves it if it passes. A timed-out run continues. */
      testAndSave: async (
        id: string,
        opts: { samples?: { name: string; data: Uint8Array | string; expect?: string }[]; fix?: boolean; approval?: WorkflowTestApproval; pollMs?: number; timeoutMs?: number; signal?: AbortSignal } = {}
      ) => {
        const deadline = now() + (opts.timeoutMs ?? 1_800_000);
        const pollMs = opts.pollMs ?? CHECK_MS;
        for (const s of opts.samples ?? []) await whileStarting(() => this.workflows.builder.samples.put(id, s.name, s.data, s.expect ? { expect: s.expect } : {}), deadline, pollMs, opts.signal);
        let run = await whileStarting(() => this.workflows.builder.test(id, { fix: opts.fix, ...(opts.approval ? { approval: opts.approval } : {}) }), deadline, pollMs, opts.signal);
        run = await this.workflows.runs.wait(id, run, { timeoutMs: Math.max(deadline - now(), 0), pollMs, signal: opts.signal });
        const passed = run.status === 'done' && run.passed !== false;
        return { run, version: passed ? await this.workflows.versions.save(id) : null };
      },
    },
    /** Starts a paid run with files or inputs and waits for it. Reuse idempotencyKey to retry safely. */
    runAndWait: async (
      id: string,
      input: { files: { name: string; data: Uint8Array | string }[] } | { inputs: Record<string, string | number> },
      opts: { pollMs?: number; timeoutMs?: number; signal?: AbortSignal; idempotencyKey?: string } = {}
    ) => {
      const files = (input as { files?: { name: string; data: Uint8Array | string }[] } | undefined)?.files;
      const inputs = (input as { inputs?: Record<string, string | number> } | undefined)?.inputs;
      const byFiles = Array.isArray(files) && files.length > 0;
      if (!byFiles && (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)))
        throw new TypeError('runAndWait needs at least one file, or inputs for a workflow started by run inputs');
      const deadline = now() + (opts.timeoutMs ?? 1_800_000);
      const pollMs = opts.pollMs ?? CHECK_MS;
      const batch = newBatchId();
      if (byFiles) for (const f of files) await whileStarting(() => this.workflows.files.upload(id, batch, f.name, f.data), deadline, pollMs, opts.signal);
      const idempotencyKey = opts.idempotencyKey ?? `run-${batch}`;
      let run = await whileStarting(() => this.workflows.runs.start(id, byFiles ? { batch } : { inputs: inputs! }, { idempotencyKey }), deadline, pollMs, opts.signal);
      run = await this.workflows.runs.wait(id, run, { timeoutMs: Math.max(deadline - now(), 0), pollMs, signal: opts.signal });
      return { run, trail: await this.workflows.runs.trail(id, run.id) };
    },
  };

  const results = {
    /** Starts a paid result. The same idempotencyKey within a day returns the first result. */
    create: async (input: { goal: string; inputs?: Record<string, string | number>; check?: { rules: string }; returns?: { type: string; formats?: string[] | null } }, opts: { idempotencyKey?: string } = {}) =>
      cleanRun((await this.request<{ result: WorkflowRun }>('POST', '/v1/results', input, opts.idempotencyKey ? { headers: { 'Idempotency-Key': opts.idempotencyKey } } : {})).result),
    list: async (limit?: number) => ((await this.request<{ results: WorkflowRun[] }>('GET', `/v1/results${q({ limit })}`)).results ?? []).map(cleanRun),
    /** A startup timeout or lost disk can leave a failed result. Its error explains what happened. */
    get: async (id: string, opts: { since?: number } = {}): Promise<ResultPage> => {
      const page = await this.request<ResultPage>('GET', `/v1/results/${seg(id)}${q({ since: opts.since })}`);
      return { ...page, result: cleanRun(page.result), trail: (page.trail ?? []).map(cleanTrail) };
    },
    cancel: async (id: string) => cleanRun((await this.request<{ result: WorkflowRun }>('POST', `/v1/results/${seg(id)}/cancel`)).result),
    /** Stops a pending or running result before deleting it. Deletion can finish after disk loss. Removing the last result removes its run computers. */
    delete: (id: string) => this.request<null>('DELETE', `/v1/results/${seg(id)}`),
    /** One file it made, by its path in folders (such as result/out/banks.csv), or in/inputs.json. Only the newest 10 results keep their files (410 not_kept). Disk loss returns 410 files_lost. */
    file: async (id: string, path: string) => readBytes(this.request<Response>('GET', `/v1/results/${seg(id)}/files${q({ path })}`, undefined, { raw: true })),
    whole: async (id: string): Promise<ResultPage> => {
      const first = await this.results.get(id);
      return readResultTrail(first, (since) => this.results.get(id, { since }));
    },
    /** Reads until the result ends, then returns its trail. A timeout throws result_timeout with the result ID. */
    follow: async (id: string, opts: { pollMs?: number; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<ResultPage> => {
      const deadline = now() + (opts.timeoutMs ?? 1_800_000);
      for (;;) {
        const r = await this.results.get(id);
        if (workflowRunEnded(r.result.status)) return readResultTrail(r, (since) => this.results.get(id, { since }));
        if (now() >= deadline) throw new AgentHostError(202, 'result_timeout', `result ${id} is still ${r.result.status}; read it with results.get to keep waiting`);
        await pause(Math.min(opts.pollMs ?? CHECK_MS, Math.max(deadline - now(), 0)), opts.signal);
      }
    },
  };

  async function whileStarting<T>(fn: () => Promise<T>, deadline: number, pollMs: number, signal?: AbortSignal): Promise<T> {
    for (;;) {
      try {
        return await fn();
      } catch (e) {
        if (!(e instanceof AgentHostError && starting(e)) || now() + pollMs > deadline) throw e;
        await pause(pollMs, signal);
      }
    }
  }

  const builds = {
    fromRepo: (input: { repo: string; ref?: string; dir?: string } & ({ create: Partial<CreateAgent> & { name: string } } | { agentId: string })) =>
      this.request<Build>('POST', '/v1/builds', input),
    fromFolder: async (
      archive: Uint8Array | ArrayBuffer | Blob,
      input: { name?: string } & ({ create: Partial<CreateAgent> & { name: string } } | { agentId: string })
    ) => {
      const { name, ...target } = input;
      const up = await this.request<{ uploadId: string }>('POST', `/v1/uploads${q({ name: name ?? 'upload.zip' })}`, archive);
      return this.request<Build>('POST', '/v1/builds', { upload: up.uploadId, ...target });
    },
    get: (id: string) => this.request<Build>('GET', `/v1/builds/${seg(id)}`),
    list: async (agentId?: string) => (await this.request<{ builds: Build[] }>('GET', `/v1/builds${q({ agentId })}`)).builds,
    /** Waits for a build to finish; onLog hears each new piece of its log. Throws when it failed. */
    wait: async (id: string, opts: { onLog?: (text: string) => void; pollMs?: number } = {}) => {
      let shown = 0;
      for (;;) {
        const b = await this.request<Build>('GET', `/v1/builds/${seg(id)}`);
        if (opts.onLog && b.log && b.log.length > shown) opts.onLog(b.log.slice(shown));
        shown = b.log?.length ?? shown;
        if (b.status === 'failed') throw new AgentHostError(200, 'build_failed', b.error ?? 'the build failed');
        if (b.status === 'succeeded') return b;
        await sleep(opts.pollMs ?? 1000);
      }
    },
  };

  const schedules = {
    list: async (agentId: string) => (await this.request<{ triggers: Trigger[] }>('GET', `/v1/agents/${seg(agentId)}/triggers`)).triggers,
    create: (agentId: string, input: { type: 'cron'; cron: string; prompt: string; timezone?: string } | { type: 'webhook'; prompt?: string }) =>
      this.request<Trigger & { url?: string }>('POST', `/v1/agents/${seg(agentId)}/triggers`, input),
    delete: (agentId: string, triggerId: string) => this.request<null>('DELETE', `/v1/agents/${seg(agentId)}/triggers/${seg(triggerId)}`),
    update: (agentId: string, triggerId: string, changes: { cron?: string; prompt?: string; enabled?: boolean }) =>
      this.request<Trigger>('PATCH', `/v1/agents/${seg(agentId)}/triggers/${seg(triggerId)}`, changes),

    /** Pauses or enables a trigger. Enabling skips missed runs. Agent-published schedules return 404. */
    setEnabled: (agentId: string, triggerId: string, enabled: boolean) =>
      this.request<Trigger>('PATCH', `/v1/agents/${seg(agentId)}/triggers/${seg(triggerId)}`, { enabled }),
    /** Gives a webhook trigger a new secret: its new url is in this answer only, and the old url stops working. */
    rotate: (agentId: string, triggerId: string) =>
      this.request<Trigger & { url: string }>('POST', `/v1/agents/${seg(agentId)}/triggers/${seg(triggerId)}/rotate`),
  };

  const webhooks = {
    list: async () => (await this.request<{ webhooks: Webhook[] }>('GET', '/v1/webhooks')).webhooks,
    get: (id: string) => this.request<Webhook>('GET', `/v1/webhooks/${seg(id)}`),
    create: (input: { url: string; events?: string[]; description?: string }) => this.request<Webhook & { secret: string }>('POST', '/v1/webhooks', input),
    delete: (id: string) => this.request<null>('DELETE', `/v1/webhooks/${seg(id)}`),
    test: (id: string) => this.request<{ eventId: string }>('POST', `/v1/webhooks/${seg(id)}/test`),
    deliveries: async (id: string) => (await this.request<{ deliveries: WebhookDelivery[] }>('GET', `/v1/webhooks/${seg(id)}/deliveries`)).deliveries,
  };
  return { tickets, runs, workflows, results, builds, schedules, webhooks };
}
