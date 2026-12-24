import { AgentHostError, type AgentHost, type GitHubInstallation } from '../typescript/src/index.ts';
import { realClock, type Clock } from '../typescript/src/wire.ts';
import { hoppyAppUrl } from './app.ts';
import { UsageError } from './errors.ts';

export { DEFAULT_APP_URL } from './app.ts';

/** Default wait in seconds, matching the lifetime of a GitHub install link. */
const CONNECT_SECONDS = 600;
export const POLL_MS = 10_000;

type GitHubStart = { url: string; expiresAt: string } | { url: null; connectorsPage: string | null; reason: 'session_required' | 'no_app_url' };

/** The page where a signed-in member installs the GitHub App, or null when no Hoppy address is set. */
export function connectorsPage(given?: string): string | null {
  const appUrl = hoppyAppUrl(given);
  return appUrl ? `${appUrl}/live/connectors` : null;
}

/** One installation as a line of text. */
export function installationLine(i: GitHubInstallation): string {
  const repos = !i.installed ? 'not installed'
    : i.suspended ? 'suspended'
    : i.repositorySelection === 'all' ? 'all repositories'
    : i.repositories ? `${i.repositories.length}${i.repositoriesMore ? '+' : ''} repositories`
    : 'selected repositories';
  return `${i.installationId}  ${i.githubAccount.login} (${i.githubAccount.type})  ${repos}`;
}

/** Asks the brain for GitHub's install link. A key gets the configured Connectors page instead, never the caller's returnTo. */
export async function startConnect(host: AgentHost, page: string | null, returnTo: string | null = page): Promise<GitHubStart> {
  if (!returnTo) return { url: null, connectorsPage: null, reason: 'no_app_url' };
  try {
    const link = await host.github.allowLink(returnTo);
    return { url: link.url, expiresAt: link.expiresAt };
  } catch (e) {
    if (e instanceof AgentHostError && e.code === 'session_required') return { url: null, connectorsPage: page, reason: 'session_required' };
    throw e;
  }
}

/** Tells the member where to finish installing the app. */
export const nextStep = (s: GitHubStart) => s.url !== null
  ? `Open ${s.url} to install the Hoppy GitHub App and pick its repositories. GitHub then sends you back to Hoppy, which finishes it.`
  : `${s.reason === 'session_required' ? 'This brain lets only a member signed in to Hoppy start a GitHub install, not a key. ' : ''}${s.connectorsPage
    ? `Open ${s.connectorsPage}, press GitHub and install the App there.`
    : 'Open Connectors in your Hoppy app, press GitHub and install the App.'}`;

/** Waits for a new installation or binding time. Returns null at the deadline. */
async function waitForInstall(host: AgentHost, before: Set<string>, seconds: number, pollMs: number, clock: Clock): Promise<GitHubInstallation | null> {
  const end = clock.now() + seconds * 1000;
  for (;;) {
    const { installations } = await host.github.installations();
    const found = installations.find((i) => !before.has(`${i.installationId}@${i.boundAt}`));
    if (found) return found;
    const left = end - clock.now();
    if (left <= 0) return null;
    await clock.sleep(Math.min(pollMs, left));
  }
}

/** Reads an installation id as GitHub writes it. */
export function installationId(given: string | number | undefined): number {
  const n = typeof given === 'number' ? given : /^[1-9][0-9]{0,15}$/.test(given ?? '') ? Number(given) : NaN;
  if (!Number.isSafeInteger(n) || n < 1) throw new UsageError(`${given ?? 'the installation id'} is not a GitHub installation id; hoppy github list shows them`);
  return n;
}

export type GitHubFlags = { 'app-url'?: string; 'no-open'?: boolean; yes?: boolean; 'return-to'?: string; timeout?: string };
export type GitHubIo = {
  emit: (value: unknown, text: string, githubInstallUrl?: string) => void;
  open?: (url: string) => Promise<boolean>;
  ask?: (question: string) => Promise<boolean>;
  note?: (text: string) => void;
  pollMs?: number;
  clock?: Clock;
};

/** hoppy github list, connect and disconnect. */
export async function githubCommand(host: AgentHost, sub: string | undefined, rest: string[], o: GitHubFlags, io: GitHubIo): Promise<number> {
  const { emit } = io;
  if (sub === 'list') {
    if (rest.length) throw new UsageError('github list takes no argument');
    const { installations, disconnected } = await host.github.installations();
    emit({ installations, ...(disconnected ? { disconnected } : {}) },
      installations.map(installationLine).join('\n') || (disconnected ? 'GitHub was disconnected.' : 'no GitHub installations'));
    return 0;
  }
  if (sub === 'disconnect') {
    if (rest.length !== 1) throw new UsageError('github disconnect takes one installation id');
    const id = installationId(rest[0]);
    if (!o.yes) {
      if (!io.ask) throw new UsageError('github disconnect asks first; with no terminal, pass --yes');
      if (!(await io.ask(`Disconnect GitHub installation ${id}? Hoppies can no longer clone through it. [y/N] `))) {
        emit({ removed: null }, 'Nothing disconnected.');
        return 1;
      }
    }
    const removed = await host.github.remove(id);
    emit(removed, `Disconnected installation ${removed.removed}. To remove the App from GitHub as well, open ${removed.uninstallUrl}`);
    return 0;
  }
  if (sub !== 'connect') throw new UsageError('github needs one of connect, list, disconnect');
  if (rest.length) throw new UsageError('github connect takes no argument');
  const seconds = o.timeout === undefined ? CONNECT_SECONDS : Number(o.timeout);
  if (!Number.isInteger(seconds) || seconds < 0) throw new UsageError('--timeout takes whole seconds, 0 or more');
  const page = connectorsPage(o['app-url']);
  // Rebinding a GitHub account can reuse the installation id.
  const before = new Set((await host.github.installations()).installations.map((i) => `${i.installationId}@${i.boundAt}`));
  const start = await startConnect(host, page, o['return-to'] ?? page);
  const target = start.url ?? start.connectorsPage;
  const opened = target && !o['no-open'] && io.open ? await io.open(target) : false;
  emit({ ...start, opened }, `${nextStep(start)}${opened ? '\nOpened it in your browser.' : ''}`, start.url ?? undefined);
  if (seconds === 0) return 0;
  io.note?.(`waiting up to ${seconds} s for the install to finish; Ctrl-C stops waiting`);
  const found = await waitForInstall(host, before, seconds, io.pollMs ?? POLL_MS, io.clock ?? realClock);
  if (!found) {
    throw new AgentHostError(408, 'github_connect_timeout',
      `No new GitHub installation showed within ${seconds} s. If the app is already installed, choose Link an existing installation in Hoppy Connectors, then run hoppy github list.`);
  }
  emit({ installation: found }, `GitHub connected: ${installationLine(found)}`);
  return 0;
}
