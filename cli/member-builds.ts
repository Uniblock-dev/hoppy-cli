import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { AgentHostError, type AgentHost, type Build } from '../typescript/src/index.ts';
import { errorTraceId, withTrace } from '../typescript/src/stream.ts';
import { classify, HopscotchDown, UsageError } from './errors.ts';
import { hideTeamCredentials } from './words.ts';

export function readBuildArchive(path: string): Buffer {
  const unreadable = () => new UsageError('Give the path to a readable regular archive file.');
  let file: number;
  try {
    file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    throw unreadable();
  }
  try {
    const stat = fstatSync(file);
    if (!stat.isFile()) throw unreadable();
    checkArchiveSize(stat.size);
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(file, bytes, offset, bytes.length - offset, null);
      if (!count) throw unreadable();
      offset += count;
    }
    if (readSync(file, Buffer.alloc(1), 0, 1, null))
      throw new UsageError('The archive changed while it was being read. Try again with a finished archive.');
    return bytes;
  } catch (error) {
    if (error instanceof AgentHostError || error instanceof UsageError) throw error;
    throw unreadable();
  } finally {
    closeSync(file);
  }
}

const ARCHIVE_MAX = 200 * 1024 * 1024;
const INLINE_MAX = 25 * 1024 * 1024;

const refusalWords: Record<string, string> = {
  unauthorized: 'Sign in again or check your API key.',
  missing_scope: 'Use a key with the agents scope.',
  bad_json: 'The service could not read the build request.',
  bad_request: 'Give one build source and one target.',
  bad_repo: 'Use a public HTTPS repository on GitHub or GitLab.',
  bad_ref: 'Give a branch, tag or commit in that repository.',
  bad_dir: 'Give a folder inside the repository.',
  bad_backend: 'The build cannot run on that backend.',
  insufficient_credit: 'Add credit before starting a build.',
  operator_only: 'Only an operator can build on that backend.',
  account_suspended: 'This workspace is suspended.',
  end_user_suspended: 'This agent belongs to a suspended customer.',
  upload_not_found: 'Upload the archive again. Uploads last one hour.',
  agent_not_found: 'No such agent in this workspace.',
  too_many_builds: 'Too many builds are waiting. Try again later.',
  paused: 'Ask the workspace owner to resume spending before building.',
  disk_full: 'New builds are paused because the build disk is full.',
  bad_archive: 'Use a ZIP, tar or tar.gz archive.',
  no_dockerfile: 'Put the Dockerfile at the top of the archive.',
  too_big: 'The archive is over 200 MB.',
  not_built_yet: 'This service does not support that request yet.',
  end_user_not_found: 'No such app account in this workspace.',
  revoke_in_dashboard: 'Finish disconnecting this app in the Composio dashboard.',
  disconnect_in_progress: 'The app account is already being disconnected.',
  grant_changed: 'The connection changed. Check it before trying again.',
  pipedream_refused: 'Pipedream could not disconnect the app account.',
  composio_failed: 'Composio could not finish disconnecting. Try again.',
  composio_not_revoked: 'Composio has yet to confirm the app was disconnected.',
  composio_off: 'Composio connections are unavailable.',
  apps_unavailable: 'App connections are unavailable.',
  rate_limited: 'Too many app requests. Try again later.',
};

const badResponse = () => new AgentHostError(502, 'bad_response', 'The service sent an incomplete receipt.');

// Fixed messages keep service response details out of write errors.
export function writeRefusal(error: unknown, notFound = 'The service could not find what this request needs.'): never {
  if (error instanceof AgentHostError) {
    if (error.code === 'not_found') throw new AgentHostError(error.status, error.code, notFound, undefined, null, error.traceId);
    if (Object.hasOwn(refusalWords, error.code))
      throw new AgentHostError(error.status, error.code, refusalWords[error.code], undefined, error.retryAfter, error.traceId);
    throw new AgentHostError(error.status, 'refused', 'The service refused the request.', undefined, null, error.traceId);
  }
  if (classify(error).kind === 'retry') throw withTrace(new HopscotchDown('Could not reach the service.'), errorTraceId(error));
  throw withTrace(badResponse(), errorTraceId(error));
}

const receiptId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,200}$/.test(value)) throw badResponse();
  return hideTeamCredentials(value);
};

type BuildInput = { repo?: string; ref?: string; dir?: string; upload?: string; name?: string; agentId?: string };

/** Starts a build and returns just the build receipt. */
export async function startBuild(host: AgentHost, { repo, ref, dir, upload, name, agentId }: BuildInput, signal?: AbortSignal) {
  if ((repo === undefined) === (upload === undefined) || !(repo ?? upload)?.trim()
    || (upload !== undefined && (ref !== undefined || dir !== undefined)))
    throw new UsageError('Give one repository or upload. Ref and folder are for repositories.');
  if ((name === undefined) === (agentId === undefined) || !(name ?? agentId)?.trim())
    throw new UsageError('Give a name to create an agent or an agent ID to redeploy one.');
  if (repo) {
    const url = URL.parse(repo);
    if (!url || url.protocol !== 'https:' || !['github.com', 'gitlab.com'].includes(url.host)
      || url.username || url.password || url.search || url.hash)
      throw new AgentHostError(400, 'bad_repo', refusalWords.bad_repo);
  }
  const source = upload ? { upload } : { repo, ref, dir };
  const target = agentId ? { agentId } : { create: { name } };
  const build = await host.request<Build>('POST', '/v1/builds', { ...source, ...target }, { signal }).catch(writeRefusal);
  if (!build || !['running', 'succeeded', 'failed'].includes(build.status)) throw badResponse();
  const value = { id: receiptId(build.id), status: build.status, agentId: build.agentId === null ? null : receiptId(build.agentId) };
  return { value, text: `Build ${value.id} is ${value.status}.` };
}

// The service limits archives to 200 MB.
function checkArchiveSize(size: number): void {
  if (size > ARCHIVE_MAX) throw new AgentHostError(413, 'too_big', refusalWords.too_big);
}

/** Decodes an inline archive of at most 25 MB. */
export function inlineBuildArchive(base64: string): Buffer {
  const tooBig = () => new AgentHostError(413, 'too_big', 'Inline archives are limited to 25 MB. Use hoppy upload for a larger file.');
  if (base64.length > Math.ceil(INLINE_MAX / 3) * 4)
    throw tooBig();
  if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64))
    throw new UsageError('Give the archive bytes as base64.');
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > INLINE_MAX) throw tooBig();
  return bytes;
}

type Upload = { uploadId: string; bytes: number; files?: number };

/** Sends the supplied bytes and returns just the upload receipt. */
export async function uploadBuildFolder(host: AgentHost, name: string, bytes: Uint8Array, signal?: AbortSignal) {
  if (!/^[A-Za-z0-9._ -]+\.(?:zip|tar|tar\.gz)$/i.test(name))
    throw new UsageError('Give a ZIP, tar or tar.gz file name without a folder.');
  checkArchiveSize(bytes.length);
  const query = new URLSearchParams({ name });
  const uploaded = await host.request<Upload>('POST', `/v1/uploads?${query}`, bytes, { signal }).catch(writeRefusal);
  if (!uploaded || !Number.isSafeInteger(uploaded.bytes) || uploaded.bytes < 0) throw badResponse();
  const { files } = uploaded;
  const value = {
    uploadId: receiptId(uploaded.uploadId),
    bytes: uploaded.bytes,
    ...(typeof files === 'number' && Number.isSafeInteger(files) && files >= 0 ? { files } : {}),
  };
  return { value, text: `Uploaded ${value.bytes} bytes. Use upload ID ${value.uploadId} to start a build.` };
}
