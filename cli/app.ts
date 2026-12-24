import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UsageError } from './errors.ts';

/** Hoppy's app address when neither --app-url nor HOPPY_APP_URL names one. */
export const DEFAULT_APP_URL = 'https://hoppy-git-main-uniblock.vercel.app';

/** Checks whether Node started this module as the program entry point. */
export function invokedDirectly(moduleUrl: string): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

/** The Hoppy web address, with an optional override and no trailing slash. */
export function hoppyAppUrl(given?: string): string | null {
  const raw = given || process.env.HOPPY_APP_URL || DEFAULT_APP_URL;
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    // Keep the raw address out of errors because it can contain a password.
    throw new UsageError('--app-url or HOPPY_APP_URL is not an address; give an http or https address');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new UsageError(`--app-url or HOPPY_APP_URL takes an http or https address, not ${url.protocol}`);
  if (url.username || url.password) throw new UsageError('--app-url or HOPPY_APP_URL takes an address with no user name or password in it');
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** True for the named development service or a service on this machine. */
export function devOrLocal(address: string, dev: string): boolean {
  return address === dev || ['localhost', '127.0.0.1', '[::1]'].includes(new URL(address).hostname);
}

export const BRAIN_LINE = 'brain=';

export function parseSavedKey(text: string, name: string): { key: string; brain: string | null } {
  const [key, binding, ...extra] = text.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!key) throw new UsageError(`${name} is empty; put the key in it`);
  if (extra.length || (binding && (!binding.startsWith(BRAIN_LINE) || binding.length === BRAIN_LINE.length))) {
    throw new UsageError(`${name} holds more than a key and the brain it came from; put only the key in it, or run hoppy login --force`);
  }
  return { key, brain: binding ? binding.slice(BRAIN_LINE.length) : null };
}
