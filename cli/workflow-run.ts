import { newBatchId, type AgentHost, type WorkflowRun, type WorkflowRunCost } from '../typescript/src/index.ts';
import { classify, UsageError } from './errors.ts';

type FileInput = { name: string; data: Uint8Array | string };
type Inputs = Record<string, string | number>;
type RunInput = {
  files?: (FileInput | (() => Promise<FileInput>))[];
  inputs?: Inputs;
  batch?: string;
};

/** Starts a run and optionally waits. Reuses one idempotency key across retries to prevent double charges. */
export async function beginRun(host: AgentHost, workflowId: string, input: RunInput, opts: { idempotencyKey?: string; expectedVersion?: number; waitSeconds?: number; pollMs?: number; onStarted?: (run: WorkflowRun) => void; usage?: (message: string) => Error }) {
  const usage = opts.usage ?? ((message: string) => new UsageError(message));
  const hasBatch = input.batch !== undefined;
  if ((hasBatch || input.files?.length) && Object.keys(input.inputs ?? {}).length)
    throw usage('run_workflow takes one of files, inputs or batch');
  if (input.batch === '') throw usage('--batch takes the batch id that workflow put gave, not an empty one');

  const files: FileInput[] = [];
  for (const file of input.files ?? []) files.push(typeof file === 'function' ? await file() : file);
  const batch = files.length ? (input.batch ?? newBatchId()) : input.batch;
  // Named batches run once. A generated key could present an old run as a new start.
  const idempotencyKey = opts.idempotencyKey ?? (hasBatch ? undefined : `run-${batch ?? newBatchId()}`);
  let costError: string | undefined;
  const begun = await host.workflows.runs.begin(
    workflowId,
    files.length ? { files, batch: batch! } : hasBatch ? { batch: batch! } : { inputs: input.inputs ?? {} },
    {
      ...(idempotencyKey ? { idempotencyKey } : {}),
      expectedVersion: opts.expectedVersion, waitSeconds: opts.waitSeconds, pollMs: opts.pollMs ?? 2000, onStarted: opts.onStarted,
      onCostError: (error) => { costError = costReadError(error); },
    },
  );
  return { ...begun, idempotencyKey, ...(costError ? { costError } : {}) };
}

const costReadError = (error: unknown) => classify(error).status === 404 ? undefined : 'the cost could not be read';

/** Reads cost separately so the caller can still show a run whose cost is unavailable. */
export async function readRunCost(host: AgentHost, workflowId: string, runId: string): Promise<{ cost: WorkflowRunCost | null; costError?: string }> {
  try {
    return { cost: await host.workflows.runs.cost(workflowId, runId) };
  } catch (error) {
    const costError = costReadError(error);
    return { cost: null, ...(costError ? { costError } : {}) };
  }
}
