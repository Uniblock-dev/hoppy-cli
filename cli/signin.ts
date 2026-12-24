import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { basename, dirname, join } from 'node:path';
import { AgentHost, AgentHostError, creditPurchaseId, VERSION } from '../typescript/src/index.ts';
import { responseTraceId, tracedFetch } from '../typescript/src/stream.ts';
import { type Clock, realClock } from '../typescript/src/wire.ts';
import { HopscotchDown, UsageError } from './errors.ts';
import { helperEnvironment } from './task.ts';
import { BRAIN_LINE, devOrLocal, hoppyAppUrl, parseSavedKey } from './app.ts';
import { askLine, finish, readStdin, readUnseen, type Run } from './terminal.ts';

export const DEFAULT_URL = 'https://agents-brain-dev.hopscotchlabs.ai';
const DEFAULT_HOPSCOTCH_URL = 'https://api-test.hopscotchlabs.ai';
const DEFAULT_HOPSCOTCH_SITE = 'https://platform-test.hopscotchlabs.ai';

export class NoKeyError extends UsageError {}

export function brainUrl(given: string | undefined): string {
  return httpsOrigin(given || process.env.HOPPY_URL || DEFAULT_URL, '--url or HOPPY_URL', 'its key');
}

function httpsOrigin(raw: string, where: string, sends: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new UsageError(`${raw} is not an address; give an https address with ${where}`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new UsageError(`${u.origin} is not https; hoppy sends ${sends} only over https, or to this machine`);
  return u.origin;
}

export const keyPath = (file: string | undefined) => file || process.env.HOPPY_KEY_FILE || join(process.env.XDG_CONFIG_HOME || join(os.homedir(), '.config'), 'hoppy', 'key');

const LEFTOVER_AGE_MS = 60_000;

// Only clean stale credential files this user owns and can read exclusively.
function dropInterruptedSaves(path: string) {
  const dir = dirname(path);
  const leftover = new RegExp(`^${basename(path).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.[0-9a-f]{8}\\.tmp$`);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!leftover.test(name)) continue;
    const temp = join(dir, name);
    try {
      const s = lstatSync(temp);
      if (!s.isFile()) continue;
      if (process.platform !== 'win32' && (s.uid !== process.getuid?.() || s.mode & 0o077)) continue;
      if (Date.now() - s.mtimeMs < LEFTOVER_AGE_MS) continue;
      rmSync(temp);
    } catch {
    }
  }
}

function readSaved(file: string | undefined): { key: string; brain: string | null } {
  dropInterruptedSaves(keyPath(file));
  if (!file && process.env.HOPPY_KEY) return { key: process.env.HOPPY_KEY.trim(), brain: null };
  const path = keyPath(file);
  let fd: number | undefined;
  let k: string;
  try {
    const pathInfo = constants.O_NOFOLLOW === undefined ? lstatSync(path) : undefined;
    if (pathInfo && !pathInfo.isFile() && !pathInfo.isDirectory()) throw new UsageError(`could not read the key in ${path}; make it a regular file`);
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const info = fstatSync(fd);
    if (pathInfo && (pathInfo.dev !== info.dev || pathInfo.ino !== info.ino)) {
      throw new UsageError(`could not read the key in ${path}; make it a regular file`);
    }
    const directory = info.isDirectory();
    if (!info.isFile() && !directory) throw new UsageError(`could not read the key in ${path}; make it a regular file`);
    if (directory) throw new UsageError(`could not read the key in ${path} (EISDIR); make it a file you own with chmod 600`);
    if (process.platform !== 'win32') {
      if (info.uid !== process.getuid?.()) throw new UsageError(`could not read the key in ${path}; make it a file you own with chmod 600`);
      if (info.mode & 0o077) throw new UsageError(`${path} can be read by others; run chmod 600 ${path} first`);
    }
    k = readFileSync(fd, 'utf8');
  } catch (e) {
    if (e instanceof UsageError) throw e;
    const code = (e as NodeJS.ErrnoException).code;
    if (fd === undefined && (code === 'ENOENT' || code === 'ENOTDIR' || (code === 'EACCES' && !existsSync(path)))) {
      throw new NoKeyError(`not signed in: run hoppy login, or set HOPPY_KEY, or put the key in ${path} (chmod 600)`);
    }
    throw new UsageError(`could not read the key in ${path} (${code ?? (e as Error).message}); make it a file you own with chmod 600`);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  const { key, brain } = parseSavedKey(k, path);
  return { key, brain: brain ? brainUrl(brain) : null };
}

// A redirect could forward a secret or file past the address checks.
export const noRedirects = (f: typeof fetch): typeof fetch => (input, init) => f(input, { ...init, redirect: 'error' });

// Send a saved key only to the brain that issued it.
export function keyFor(file: string | undefined, url: string): string {
  const saved = readSaved(file);
  if (saved.brain && saved.brain !== url)
    throw new UsageError(
      `the key in ${keyPath(file)} is from ${saved.brain}, not ${url}; give --url ${saved.brain} (or set HOPPY_URL to it), or run hoppy login --force to sign in to ${url}`
    );
  return saved.key;
}

async function refusal(res: Response): Promise<AgentHostError> {
  const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  return new AgentHostError(res.status, body?.error?.code ?? 'error', body?.error?.message ?? `the brain answered ${res.status}`, undefined, null, responseTraceId(res));
}

function saveSecret(path: string, text: string) {
  const temp = `${path}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    // A private temp file protects the key during the save. Chmod corrects a restrictive umask.
    writeFileSync(temp, `${text}\n`, { mode: 0o600, flag: 'wx' });
    chmodSync(temp, 0o600);
    renameSync(temp, path);
  } catch (e) {
    rmSync(temp, { force: true });
    throw new UsageError(`could not save the key in ${path} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message}); the sign-in is used, so run hoppy login again once that is fixed`);
  }
}

// Only the issuing brain may see this key.
async function revokeKey(url: string, k: string, fetcher: typeof fetch | undefined, clock: Clock): Promise<{ refused: boolean; keyId: string | null }> {
  const host = new AgentHost({ url, apiKey: k, ...(fetcher ? { fetch: fetcher } : {}), clock }, 'cli');
  let keyId: string | null = null;
  try {
    keyId = (await host.me()).keyId ?? null;
    if (!keyId) throw new AgentHostError(501, 'not_built_yet', 'this brain does not say which key this is yet, so hoppy cannot revoke it');
    await host.keys.revoke(keyId);
    return { refused: false, keyId };
  } catch (e) {
    if (e instanceof AgentHostError && (e.status === 401 || (e.status === 404 && e.code === 'key_not_found'))) return { refused: true, keyId };
    throw e;
  }
}

type DeviceStart = { deviceCode: string; userCode: string; verifyUrl: string; verifyUrlComplete?: string; expiresIn: number; interval: number };
type Callback = {
  verifier: string;
  challenge: string;
  redirect: string;
  grant: Promise<string>;
  settle: (ok: boolean) => Promise<void>;
  close: () => void;
};

const CALLBACK_PAGE = (ok: boolean) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hoppy</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f8f4;color:#1d2a1f;font:16px/1.5 system-ui,sans-serif}
main{max-width:26rem;padding:2rem;border-radius:1rem;background:#fff;box-shadow:0 1px 3px #0002;text-align:center}h1{margin:0 0 .5rem;font-size:1.25rem;color:${ok ? '#2f7d32' : '#b3261e'}}</style></head>
<body><main><h1>Hoppy</h1><p>${ok ? 'Signed in. You can close this tab and go back to your terminal.' : 'The sign-in did not finish. Go back to your terminal to see why.'}</p></main></body></html>
`;

async function listenForGrant(): Promise<Callback | null> {
  const http = await import('node:http');
  const verifier = randomBytes(32).toString('base64url');
  let deliver: (grant: string) => void = () => {};
  const grant = new Promise<string>((resolve) => (deliver = resolve));
  let page: import('node:http').ServerResponse | null = null;
  let host = '';
  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://127.0.0.1');
    const given = u.searchParams.get('grant');
    // Require the loopback Host header to block DNS rebinding.
    if (page || req.method !== 'GET' || req.headers.host !== host || u.pathname !== '/callback' || !given) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }).end('Not found\n');
      return;
    }
    page = res;
    deliver(given.slice(0, 200));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
  } catch {
    return null;
  }
  host = `127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
  return {
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
    redirect: `http://${host}/callback`,
    grant,
    settle: (ok) =>
      new Promise<void>((resolve) => {
        if (!page || page.headersSent) return resolve();
        page
          .writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
            'referrer-policy': 'no-referrer',
          })
          .end(CALLBACK_PAGE(ok), () => resolve());
      }),
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

export function browserOpener(): [string, string[]] | null {
  if (process.env.BROWSER) return [process.env.BROWSER, []];
  if (process.env.SSH_CONNECTION || process.env.SSH_TTY) return null;
  if (process.platform === 'darwin') return ['open', []];
  // Use rundll32 because cmd start interprets the address as a command line.
  if (process.platform === 'win32') return ['rundll32', ['url.dll,FileProtocolHandler']];
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return null;
  return ['xdg-open', []];
}

export function openBrowser(opener: [string, string[]], address: string, clock: Clock = realClock): Promise<boolean> {
  let page: URL;
  try {
    page = new URL(address);
  } catch {
    return Promise.resolve(false);
  }
  // Other schemes can make the opener run a program.
  if (!/^https?:$/.test(page.protocol)) return Promise.resolve(false);
  // URL escapes quotes and spaces so rundll32 cannot read them as command syntax.
  const href = page.href;
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(opener[0], [...opener[1], href], { stdio: 'ignore', detached: true, windowsHide: true, env: helperEnvironment() });
    } catch {
      return resolve(false);
    }
    const settled = new AbortController();
    clock.sleep(3000, settled.signal).then(() => {
      child.unref();
      resolve(true);
    }, () => {});
    child.once('error', () => (settled.abort(), resolve(false)));
    child.once('exit', (code) => (settled.abort(), resolve(code === 0)));
  });
}

/** Keep the old key until the new save succeeds. */
export async function login(run: Run, url: string, file: string | undefined, force: boolean, fetcher: typeof fetch | undefined, browser: boolean, by: ByEmail, clock: Clock = realClock): Promise<number> {
  const { emit, note, outJson } = run;
  if (by.email === undefined && (by.workspace !== undefined || by.sendOnly)) throw new UsageError('--workspace and --send-only go with --email');
  if (by.email !== undefined) {
    emailAddress(by.email);
    hopscotchUrl();
  }
  const path = keyPath(file);
  dropInterruptedSaves(path);
  // A key replaced unseen keeps working with nobody holding it to revoke.
  if (existsSync(path) && !force) throw new UsageError(`already signed in with the key in ${path}; run hoppy logout first, or give --force to replace it`);
  let old: { key: string; brain: string | null } | null = null;
  let oldUnread = false;
  if (existsSync(path)) {
    try {
      old = readSaved(path);
      run.secrets.push(old.key);
    } catch {
      oldUnread = true;
    }
  }
  const call = (route: string, body: unknown) =>
    tracedFetch(fetcher ?? fetch, 'cli', `${url}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': `hoppy/${VERSION}` }, body: JSON.stringify(body) });
  const name = `hoppy on ${os.hostname()}`.slice(0, 80);
  const begin = async (body: Record<string, string>): Promise<DeviceStart> => {
    const started = await call('/v1/device', body);
    if (started.status === 401) throw new AgentHostError(401, 'unauthorized', 'this brain does not serve hoppy login yet', undefined, null, responseTraceId(started));
    if (!started.ok) throw await refusal(started);
    return (await started.json()) as DeviceStart;
  };
  const ctrlC = () => {
    process.off('SIGINT', ctrlC);
    finish(130);
  };
  process.once('SIGINT', ctrlC);
  try {
    const opener = browser ? browserOpener() : null;
    let email = by.email;
    if (email === undefined && browser && !opener && process.stdin.isTTY) email = (await askLine('Your Hopscotch email, for a sign-in code (Enter to type a code in a browser instead): ', ctrlC)).trim() || undefined;
    let callback = opener && email === undefined ? await listenForGrant() : null;
    let token = '';
    let others: HopscotchWorkspace[] = [];
    try {
      let d: DeviceStart | null = null;
      if (email !== undefined) {
        const signed = await loginByEmail(run, url, email, by, () => begin({ name }), call, fetcher, clock, ctrlC);
        if (!signed) return 0;
        token = signed.token;
        others = signed.workspaces;
      } else {
        if (opener && callback) {
          d = await begin({ name, codeChallenge: callback.challenge, redirect: callback.redirect });
          if (d.verifyUrlComplete && (await openBrowser(opener, d.verifyUrlComplete, clock))) {
            if (run.json) outJson({ userCode: d.userCode, verifyUrl: d.verifyUrl, verifyUrlComplete: d.verifyUrlComplete, expiresIn: d.expiresIn, opened: true });
            note(`Opening Hoppy in your browser to sign in...\n  If it does not open, go to ${d.verifyUrlComplete}`);
          } else {
            callback.close();
            callback = null;
            if (d.verifyUrlComplete) d = null;
          }
        }
        if (!callback) {
          d ??= await begin({ name });
          if (run.json) outJson({ userCode: d.userCode, verifyUrl: d.verifyUrl, expiresIn: d.expiresIn, opened: false });
          note(`To sign in, go to ${d.verifyUrl}\nand type this code: ${d.userCode}`);
        }
        note('Waiting for you to approve in the browser (Ctrl-C to stop)');
        token = await waitForKey(run, call, d!, callback, clock);
      }
      const dir = dirname(path);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      // Restrict the app-owned config directory. A custom path may use a shared parent.
      if (!file && !process.env.HOPPY_KEY_FILE) chmodSync(dir, 0o700);
      saveSecret(path, `${token}\n${BRAIN_LINE}${url}`);
      await callback?.settle(true);
    } finally {
      await callback?.settle(false);
      callback?.close();
    }
    if (oldUnread) note(`hoppy could not read the key that was in ${path} before, so it may still work; revoke it in Hoppy, under Settings, Signed-in terminals`);
    // A manually saved key has no verified origin, so sending it for revocation could expose it.
    if (old && !old.brain)
      note(`the key that was in ${path} before does not say which brain made it, so hoppy sent it nowhere to revoke it; it may still work, so revoke it in Hoppy, under Settings, Signed-in terminals, if you made it, or ask an owner or admin of the workspace to revoke it on the Keys page`);
    else if (old?.brain) {
      try {
        const r = await revokeKey(old.brain, old.key, fetcher, clock);
        note(r.refused ? `the key that was in ${path} before was already refused` : `revoked the key that was in ${path} before`);
      } catch (e) {
        note(`the key that was in ${path} before ${e instanceof AgentHostError ? 'still works' : 'may still work'}; revoke it in Hoppy, under Settings, Signed-in terminals`);
      }
    }
    const me = await new AgentHost({ url, apiKey: token, ...(fetcher ? { fetch: fetcher } : {}), clock }, 'cli').me();
    if (!file && process.env.HOPPY_KEY) note('HOPPY_KEY is set, and hoppy uses it ahead of the key file; unset it to use this key');
    others = others.filter((w) => w.id !== me.accountId && w.status !== 'archived');
    if (others.length) note(`you are also in ${others.map((w) => `${w.name} (${w.id})`).join(', ')}; to sign in to another, run hoppy login --email ${emailAddress(email!)} --workspace <id> --force`);
    emit({ signedIn: true, keyFile: path, accountId: me.accountId, role: me.role, scopes: me.scopes }, `Signed in${me.role ? ` as ${me.role}` : ''}.`);
    return 0;
  } finally {
    process.off('SIGINT', ctrlC);
  }
}

type ByEmail = { email?: string; workspace?: string; sendOnly: boolean };
type HopscotchWorkspace = { id: string; name: string; role: string; status: string };

const HOPSCOTCH_DOWN = 'Hopscotch cannot be reached just now; try again shortly, or run hoppy login without --email';

function emailAddress(given: string): string {
  const address = given.trim().toLowerCase();
  if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new UsageError(`${given} is not an email address`);
  return address;
}

const hopscotchUrl = () => httpsOrigin(process.env.HOPPY_HOPSCOTCH_URL || DEFAULT_HOPSCOTCH_URL, 'HOPPY_HOPSCOTCH_URL', 'your email and code');

// Service errors may echo the sign-in email or code.
async function hopscotchCall(route: string, body: unknown, fetcher: typeof fetch | undefined): Promise<{ status: number; body: any }> {
  let res: Response;
  try {
    const to = hopscotchUrl();
    // Hopscotch requires its sign-in origin when sending a code.
    const origin = to === DEFAULT_HOPSCOTCH_URL ? DEFAULT_HOPSCOTCH_SITE : to;
    // A followed redirect could send the email and code to another host.
    res = await (fetcher ?? noRedirects(fetch))(`${to}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': `hoppy/${VERSION}`, origin }, body: JSON.stringify(body) });
  } catch {
    throw new HopscotchDown(HOPSCOTCH_DOWN);
  }
  if (res.status >= 500) throw new HopscotchDown(HOPSCOTCH_DOWN);
  const answer = await res.json().catch(() => null);
  if (res.status === 404 && typeof answer?.error?.code !== 'string') throw new AgentHostError(404, 'email_sign_in_off', 'this Hopscotch does not offer email sign-in for the terminal; run hoppy login without --email');
  return { status: res.status, body: answer };
}

// Boss keeps workspace IDs out of sign-in errors.
function codeRefusal(status: number, code: unknown, workspace: string | undefined, showId: boolean): AgentHostError {
  const which = showId ? `workspace ${workspace}` : 'that workspace';
  const words: Record<string, string> = {
    code_invalid: 'That code did not work. Use the newest email, or send a new code.',
    too_many_attempts: 'Too many tries; wait a minute, then try again.',
    no_workspace: workspace === undefined ? 'This account has no workspace on Hopscotch yet.' : `${which} is closed on Hopscotch`,
    email_unverified: 'Sign in once on Hopscotch to verify your address.',
    workspace_not_found: `you are not in ${which} on Hopscotch`,
    account_reserved: 'that workspace cannot run agents',
  };
  const c = status === 429 ? 'too_many_attempts' : typeof code === 'string' && Object.hasOwn(words, code) ? code : 'refused';
  return new AgentHostError(status, c, words[c] ?? `Hopscotch refused the sign-in (${status})`);
}

async function sendCode(email: string, fetcher: typeof fetch | undefined): Promise<void> {
  const sent = await hopscotchCall('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' }, fetcher);
  if (sent.status === 429) throw new AgentHostError(429, 'too_many_codes', 'Too many codes; try again in 5 minutes.');
  if (sent.status !== 200) throw new AgentHostError(sent.status, 'refused', `Hopscotch refused to send a code (${sent.status})`);
}

const readCode = (interrupt?: (code: number) => void, signal?: AbortSignal) =>
  readUnseen('code from the email (not shown): ', interrupt, signal);

/** The pass expiry in ms. A missing value gives the fallback. A value that is not a positive number gives NaN: the caller must end that pass. */
function readExpiry(value: unknown, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  try {
    const ms = Number(value);
    return Number.isFinite(ms) && ms > 0 ? ms : NaN;
  } catch {
    return NaN;
  }
}

/** Trades the emailed code for a Hopscotch pass. The pass's expiry falls back to ten minutes on the given clock. */
export async function tradeCode(run: Run, email: string, code: string, workspace: string | undefined, fetcher: typeof fetch | undefined, clock: Clock, showId = true) {
  if (!/^\d{6}$/.test(code)) throw new UsageError('the code is the 6 digits in the email');
  const traded = await hopscotchCall('/api/agents/cli-sign-in', { email, code, ...(workspace !== undefined ? { workspace } : {}) }, fetcher);
  if (traded.status !== 200) throw codeRefusal(traded.status, traded.body?.error?.code, workspace, showId);
  const pass: unknown = traded.body?.pass;
  if (typeof pass !== 'string' || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(pass)) throw new AgentHostError(502, 'bad_answer', 'Hopscotch took the code but sent no pass');
  // Register the pass for scrubbing before handing it to the caller.
  run.secrets.push(pass);
  // Keep workspace names on one line so they cannot forge CLI output.
  const plainName = (name: string) => name.replace(/[\s\p{Cf}]+/gu, ' ').trim().slice(0, 80);
  const workspaces = Array.isArray(traded.body.workspaces)
    ? (traded.body.workspaces as HopscotchWorkspace[]).filter((w) => typeof w?.id === 'string' && typeof w?.name === 'string').map((w) => ({ ...w, id: plainName(w.id), name: plainName(w.name) }))
    : [];
  return { pass, expiresAt: readExpiry(traded.body.expiresAt, clock.now() + 600_000), workspaces };
}

export async function creditCommand(run: Run, url: string, action: string, args: string[], o: {
  email?: string; workspace?: string; amount?: string; 'acknowledge-cancellation-right'?: boolean;
  'app-url'?: string; 'key-file'?: string; 'send-only'?: boolean;
}, clock: Clock = realClock): Promise<number> {
  const { emit, note } = run;
  if (!process.stdin.isTTY || o['key-file'] !== undefined || o['send-only'])
    throw new UsageError('hoppy credit needs a signed-in member. Run it in a terminal to sign in.');
  if (!devOrLocal(url, DEFAULT_URL) || !devOrLocal(hopscotchUrl(), DEFAULT_HOPSCOTCH_URL))
    throw new UsageError('hoppy credit signs in only on development services or this machine.');
  const amount = /^(\d+)(?:\.(\d{1,2}))?$/.exec(o.amount ?? '');
  const sessionId = args[0];
  if (action === 'buy' && !amount)
    throw new UsageError('hoppy credit buy needs --amount <dollars>, with up to two decimal places.');
  if (action === 'status' && !creditPurchaseId(sessionId))
    throw new UsageError('hoppy credit status needs a valid Checkout session ID.');
  if (args.length !== (action === 'status' ? 1 : 0))
    throw new UsageError('Run hoppy help for the credit commands.');
  const origin = action === 'buy' ? new URL(hoppyAppUrl(o['app-url'])!).origin : undefined;
  const email = emailAddress(o.email ?? await askLine('Your Hopscotch email: '));
  await sendCode(email, undefined);
  note(`A sign-in code is on its way to ${email}.`);
  const { pass } = await tradeCode(run, email, (await readCode()).trim(), o.workspace, undefined, clock);
  const fetcher = noRedirects(fetch);
  const host = new AgentHost({ url, apiKey: pass, fetch: fetcher, clock });
  const retire = () => fetcher(`${url}/v1/pass/retire?scope=pass`, {
    method: 'POST', headers: { authorization: `Bearer ${pass}` }, signal: AbortSignal.timeout(3_000),
  }).then(() => {}, () => {});
  const signals = ['SIGINT', 'SIGHUP', 'SIGTERM'] as const;
  const stopListening = () => {
    for (const signal of signals) process.off(signal, interrupt);
  };
  const interrupt = () => void retire().finally(() => {
    stopListening();
    finish(130);
  });
  for (const signal of signals) process.once(signal, interrupt);
  try {
    if (action === 'buy' && amount) {
      const credit = amount[1] + '.' + (amount[2] ?? '').padEnd(2, '0');
      const answer = await host.account.startCreditPurchase({ credit, cancellationRightAcknowledged: !!o['acknowledge-cancellation-right'] }, origin);
      emit({ checkoutUrl: answer.checkoutUrl }, answer.checkoutUrl);
    } else {
      const answer = action === 'terms' ? await host.account.creditTerms() : await host.account.creditPurchaseStatus(sessionId);
      emit(answer, JSON.stringify(answer, null, 2));
    }
    return 0;
  } finally {
    await retire();
    stopListening();
  }
}

// Boss holds a member pass in memory. Limit interactive sign-in to a terminal and trusted addresses.
export async function boss(run: Run, url: string, argument: string | undefined, o: { email?: string; workspace?: string; 'key-file'?: string; script?: string }, clock: Clock = realClock): Promise<number> {
  if (argument !== undefined) throw new UsageError('hoppy boss takes no argument; run it and type your message');
  const { hide, note } = run;
  if (run.json) throw new UsageError('hoppy boss is a chat for a person, so it has no --json; for one question with a key, use hoppy ask');
  if (o.script !== undefined) return bossScript(run, url, o.script, o, clock);
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new UsageError('hoppy boss needs a real terminal for its input and its screen; it does not read piped input or write redirected output');
  const given = o.email === undefined ? undefined : emailAddress(o.email);
  const entry = new URL('./boss/chat.ts', import.meta.url);
  if (!existsSync(entry)) throw new UsageError('hoppy boss is not part of this build of hoppy');
  const { bossChat, outsideDev } = await import(entry.href);
  const refused = outsideDev([[url, DEFAULT_URL], [hopscotchUrl(), DEFAULT_HOPSCOTCH_URL]]);
  if (refused) throw new UsageError(refused);
  const fetcher = noRedirects(fetch);
  let email = given;
  return bossChat({
    url,
    fetch: fetcher,
    hide,
    keyHost: (timeout) => {
      run.key = keyFor(o['key-file'], url);
      return new AgentHost({ url, apiKey: run.key, fetch: fetcher, timeout }, 'ink');
    },
    emailGiven: given !== undefined,
    signIn: async (workspace, trade, interrupt, signal) => {
      email ??= emailAddress(await askLine('Your Hopscotch email: ', interrupt, signal));
      await sendCode(email, undefined);
      note(`A sign-in code is on its way to ${email}.`);
      const address = email;
      const code = (await readCode(interrupt, signal)).trim();
      return trade(async () => ({ ...(await tradeCode(run, address, code, workspace, undefined, clock, false)), email: address }));
    },
  }, o.workspace);
}

type TradeCode = <T extends { pass: string; expiresAt: number }>(send: () => Promise<T>) => Promise<T>;

// Scripts may sign in with a dev test account or use a saved key with Boss approval access.
async function bossScript(run: Run, url: string, file: string, o: { email?: string; workspace?: string; 'key-file'?: string }, clock: Clock): Promise<number> {
  const { hide, note } = run;
  const entry = new URL('./boss/script.ts', import.meta.url);
  if (!existsSync(entry)) throw new UsageError('hoppy boss --script is not part of this build of hoppy');
  const { parseScript, runScript, isTestAccount, stdinLine } = await import(entry.href);
  const { outsideDev } = await import(new URL('./boss/chat.ts', import.meta.url).href);
  const refused = outsideDev([[url, DEFAULT_URL], ...(o.email === undefined ? [] : [[hopscotchUrl(), DEFAULT_HOPSCOTCH_URL]])]);
  if (refused) throw new UsageError(refused);
  const email = o.email === undefined ? undefined : emailAddress(o.email);
  if (email !== undefined && !isTestAccount(email)) throw new UsageError('--script runs only as a dev test account, and --email is not one; no code was sent');
  let tasks: unknown;
  try {
    tasks = parseScript(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new UsageError(`hoppy cannot run the script ${file}: ${(e as Error).message}`);
  }
  const fetcher = noRedirects(fetch);
  if (email === undefined) {
    try {
      run.key = keyFor(o['key-file'], url);
    } catch (e) {
      if (!(e instanceof NoKeyError)) throw e;
      throw new UsageError('--script needs --email <a dev test account address>, or a saved key that may approve Boss changes');
    }
    return runScript({ url, fetch: fetcher, hide, keyHost: new AgentHost({ url, apiKey: run.key, fetch: fetcher, timeout: 180 }, 'ink') }, tasks);
  }
  return runScript({
    url,
    fetch: fetcher,
    hide,
    signIn: async (trade: TradeCode, interrupt: (code: number) => void, signal: AbortSignal) => {
      await sendCode(email, undefined);
      note(`A sign-in code is on its way to ${email}.`);
      const code = process.stdin.isTTY ? await readCode(interrupt, signal) : await stdinLine(signal);
      return trade(async () => ({ ...(await tradeCode(run, email, code.trim(), o.workspace, undefined, clock, false)), email }));
    },
  }, tasks);
}

// The temporary pass approves one workspace's device and stays in memory.
async function loginByEmail(
  run: Run,
  url: string,
  given: string,
  by: ByEmail,
  start: () => Promise<DeviceStart>,
  call: (route: string, body: unknown) => Promise<Response>,
  fetcher: typeof fetch | undefined,
  clock: Clock,
  interrupt: () => void,
): Promise<{ token: string; workspaces: HopscotchWorkspace[] } | null> {
  const { emit, note } = run;
  const email = emailAddress(given);
  const typed = !!process.stdin.isTTY;
  if (hopscotchUrl() !== DEFAULT_HOPSCOTCH_URL) note(`Hopscotch here is ${hopscotchUrl()}, from HOPPY_HOPSCOTCH_URL`);
  if (typed || by.sendOnly) {
    await sendCode(email, fetcher);
    if (by.sendOnly) {
      emit({ codeSent: true, email }, `A sign-in code is on its way to ${email}. Then: hoppy login --email ${email}, with the code on stdin.`);
      return null;
    }
    if (run.json) run.outJson({ codeSent: true, email });
    note(`A sign-in code is on its way to ${email}.`);
  }
  const code = (typed ? await readCode(interrupt) : (await readStdin()).toString('utf8').split(/\r?\n/)[0]).trim();
  const { pass, workspaces } = await tradeCode(run, email, code, by.workspace, fetcher, clock);
  const d = await start();
  // Never grant keys or customers scopes during sign-in.
  const approve = (scopes: string[]) =>
    tracedFetch(fetcher ?? noRedirects(fetch), 'cli', `${url}/v1/device/${encodeURIComponent(d.userCode)}/approve`, {
      method: 'POST',
      headers: { authorization: `Bearer ${pass}`, 'content-type': 'application/json', 'user-agent': `hoppy/${VERSION}` },
      body: JSON.stringify({ scopes }),
    });
  let approved = await approve(['read', 'agents', 'secrets']);
  for (const smaller of [['read', 'agents'], ['read']]) {
    if (approved.status !== 403) break;
    const e = await refusal(approved);
    if (e.code !== 'missing_scope') throw e;
    approved = await approve(smaller);
  }
  if (approved.status === 401) {
    const e = await refusal(approved);
    if (e.code === 'member_removed') throw e;
    throw new AgentHostError(401, e.code, 'this brain did not take the Hopscotch sign-in; run hoppy login without --email', undefined, null, e.traceId);
  }
  if (!approved.ok) throw await refusal(approved);
  return { token: await waitForKey(run, call, d, null, clock), workspaces };
}

/** Asks the brain for the key every interval it named, until it is approved, denied or expired on the given clock. */
export async function waitForKey(run: Run, call: (route: string, body: unknown) => Promise<Response>, d: DeviceStart, callback: Callback | null, clock: Clock): Promise<string> {
  let pollMs = d.interval * 1000;
  const deadline = clock.now() + d.expiresIn * 1000;
  const expired = (e?: AgentHostError) => new AgentHostError(e?.status ?? 410, 'expired', 'the code expired before it was approved; run hoppy login again', undefined, null, e?.traceId);
  for (;;) {
    const woken = new AbortController();
    const pause = clock.sleep(pollMs, woken.signal).then(() => null, () => null);
    const grant = await (callback ? Promise.race([callback.grant, pause]) : pause).finally(() => woken.abort());
    const res = grant
      ? await call('/v1/device/token', { deviceCode: d.deviceCode, grant, codeVerifier: callback!.verifier })
      : clock.now() > deadline
        ? null
        : await call('/v1/device/token', { deviceCode: d.deviceCode });
    if (!res) throw expired();
    if (res.ok) {
      const token = String(((await res.json()) as { token?: unknown }).token ?? '');
      // Register the key for scrubbing before validation can report an error.
      run.key = token;
      if (!token.startsWith('ak_')) throw new AgentHostError(502, 'bad_answer', 'the brain approved the sign-in but sent no key');
      return token;
    }
    const e = await refusal(res);
    if (!grant && (e.code === 'authorization_pending' || e.code === 'finish_in_browser')) continue;
    // The OAuth device flow requires adding five seconds after slow_down.
    if (!grant && e.code === 'slow_down') {
      pollMs += 5000;
      continue;
    }
    if (e.code === 'denied') throw new AgentHostError(e.status, e.code, 'the sign-in was denied in the browser; nothing was saved', undefined, null, e.traceId);
    if (e.code === 'expired') throw expired(e);
    throw e;
  }
}

// Keep the local key until revocation can be confirmed.
export async function logout(run: Run, urlGiven: string, file: string | undefined, fetcher: typeof fetch | undefined, clock: Clock = realClock): Promise<number> {
  const { emit, note } = run;
  const fromEnv = !file && !!process.env.HOPPY_KEY;
  const path = fromEnv ? null : keyPath(file);
  if (path && !existsSync(path)) {
    emit({ revoked: false, keyId: null, keyFile: null }, 'not signed in; nothing to do');
    return 0;
  }
  const saved = readSaved(file);
  run.key = saved.key;
  const from = saved.brain;
  // A refusal from any other brain says nothing about the brain where the key works.
  if (from && from !== urlGiven) note(`this key is from ${from}, so hoppy logs out there`);
  const url = from ?? urlGiven;
  const where = path ? `is still in ${path}` : 'is still in HOPPY_KEY';
  const remove = () => {
    if (!path) return;
    rmSync(path, { force: true });
  };
  let r: { refused: boolean; keyId: string | null };
  try {
    r = await revokeKey(url, run.key, fetcher, clock);
  } catch (e) {
    if (e instanceof AgentHostError) {
      if (e.code === 'key_maker_unknown') note(`Hoppy could not revoke this key. It ${where}. Ask a workspace admin to revoke it in Settings, Keys.`);
      else note(`the key still works and ${where}; revoke it in Hoppy, under Settings, Signed-in terminals, then delete the file${path ? '' : ' or unset HOPPY_KEY'}`);
    }
    throw e;
  }
  if (r.refused) {
    if (path && !from)
      throw new AgentHostError(
        401,
        'unauthorized',
        `this brain refuses the key, but hoppy does not know which brain made it, so it may still work on another and is kept in ${path}; run hoppy logout with HOPPY_URL set to that brain, or delete ${path} yourself`
      );
    note('the brain already refuses this key');
    remove();
    emit({ revoked: false, keyId: r.keyId, keyFile: path }, path ? `removed ${path}` : 'unset HOPPY_KEY; the key in it no longer works');
    return 0;
  }
  remove();
  emit({ revoked: true, keyId: r.keyId, keyFile: path }, path ? `revoked the key and removed ${path}` : 'revoked the key in HOPPY_KEY; unset HOPPY_KEY');
  return 0;
}
