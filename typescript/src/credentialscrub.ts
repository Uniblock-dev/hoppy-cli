// Credential matching shared by the whole-text and stream scrubbers.

import {
  CANONICAL_DROP, CANONICAL_MARKS, DRAWN_MARKS, OPEN_SURROGATE, base64Core, base64Forms, canonicalView, credentialViews, hasLinkSyntax, hexPairs, layeredPercentView, linkFinder, standardBase64, tidyView,
  type TextView,
} from './secretencodings.ts';
import {
  FILE_REPLACEMENT, SCRUB_CREDENTIALS, addCredentialSpans, addMemberShapeSpans, cleanCredentialReplacements, rawOffset, replaceScrubSpans, unreadSpan,
  type Rewrite, type ScrubSpan,
} from './credentialshapes.ts';
export { SCRUB_CREDENTIALS, MEMBER_KEY_SHAPES_SOURCE, SECRET_ENV_VALUE_SOURCE, streamTicketPattern, AGENT_TOKEN_LENGTH, liveAgentToken, openCredentialTail, cleanCredentialReplacements, cleanExitCredentials, exitCredentialSpans, extraShapeSpans, credentialSpansWith, replaceScrubSpans, scrubCredentialPatterns, rangeSpans, regexStage, screenText, screened } from './credentialshapes.ts';
export type { Screen, ScreenedHide, Stage, ScrubSpan } from './credentialshapes.ts';
export { HEX, CSI_PREFIX_SOURCE, decodedViews, credentialViews, CANONICAL_DROP, DRAWN_MARKS, OPEN_SURROGATE, tidyView, DECODE_LEVELS, readEscape, pendingEscape, canonicalView, secretSpellings, rowSpellings, hexRunBytes, base64RunReads } from './secretencodings.ts';
export { REFERENCE_CARRY_MAX, readHtmlReference, pendingReferenceStart } from './htmlreferences.ts';

/** The shortest secret value hidden: a shorter one could be an everyday word, and hiding each copy would garble the text. */
export const SCRUB_MIN = 8;
const HEX_GAP = /[-,]|[0-9a-f]\s+[0-9a-f]/;

export type ScrubWork = (units: number, hex?: boolean) => void;

/** The shortest base64 run that counts as a piece: at any alignment it holds SCRUB_MIN whole bytes. */
const BASE64_PIECE_MIN = 12;

/**
 * Whether text holds SCRUB_MIN or more characters in a row of a credential, in any case, or
 * BASE64_PIECE_MIN or more base64 characters in a row of a credential's UTF-8 bytes from any byte
 * offset, in either alphabet. An agent chooses its model name and Hopscotch chooses its error, and
 * either can repeat part of a pass or a key that the whole-credential checks would miss. The time is
 * linear in the text and the credentials.
 */
export function holdsPiece(text: string, credentials: readonly string[]): boolean {
  if (!credentials.length) return false;
  const plain = new Set<string>();
  const encoded = new Set<string>();
  for (const credential of credentials) {
    addWindows(plain, credential.toLowerCase(), SCRUB_MIN);
    for (const run of base64Runs(credential)) {
      addWindows(encoded, run, BASE64_PIECE_MIN);
      addWindows(encoded, standardBase64(run), BASE64_PIECE_MIN);
    }
  }
  const matches = (reading: string) => {
    const lower = reading.toLowerCase();
    for (let at = 0; at + SCRUB_MIN <= lower.length; at++) if (plain.has(lower.slice(at, at + SCRUB_MIN))) return true;
    for (let at = 0; at + BASE64_PIECE_MIN <= reading.length; at++)
      if (encoded.has(reading.slice(at, at + BASE64_PIECE_MIN))) return true;
    return false;
  };
  return matches(text) || credentialViews(text).some((view) => matches(view.text));
}

function addWindows(windows: Set<string>, value: string, size: number): void {
  for (let at = 0; at + size <= value.length; at++) windows.add(value.slice(at, at + size));
}

function base64Runs(credential: string): string[] {
  const bytes = new TextEncoder().encode(credential);
  return [0, 1, 2].map((shift) => base64Core(bytes, shift));
}

function quotedForms(value: string): string[] {
  const joined = value.replace(/\s+/g, '');
  return [value, JSON.stringify(value).slice(1, -1), encodeURIComponent(value), value.replace(/\r?\n/g, '\r\n'), value.replace(/\r\n/g, '\n'), ...(joined.length >= SCRUB_MIN ? [joined] : [])];
}

function bareOffsets(text: string, length: number): Uint32Array {
  const offsets = new Uint32Array(length);
  for (let i = 0, n = 0; i < text.length; i++) if (!/\s/.test(text[i])) offsets[n++] = i;
  return offsets;
}


/**
 * The text with every given secret value of at least SCRUB_MIN characters replaced by its name,
 * then any agent token, machine pass, OpenAI style key (sk-...), JSON web token or GitHub token
 * (ghs_... and the others in SCRUB_CREDENTIALS) hidden, as the
 * brain's scrub does for a reply. It recognizes plain text, string escapes, percent encoding,
 * regular and URL-safe base64, hex of the value or of its base64, one nested encoding of its hex,
 * whitespace inside a value, such as a wrapped line, and Markdown emphasis or strike marks
 * inside a value. With forTrace it seeks no hex and no
 * nested forms, so the trace screen sees what it withholds.
 */
export function scrubWith(text: string, secrets: readonly { name: string; value: string }[], forTrace = false): string {
  return prepareScrub(secrets, true, false, forTrace).clean(text);
}

export const secretReplacement = (name: string): string => `[secret ${name} hidden]`;

/** Fold case after decoding escapes. Keep UTF-16 offsets and treat both Greek sigma forms alike. */
export function foldCase(text: string): string {
  let lower = text.toLowerCase();
  if (lower.length !== text.length) {
    lower = '';
    for (const ch of text) {
      const folded = ch.toLowerCase();
      lower += folded.length === ch.length ? folded : ch;
    }
  }
  return lower.includes('ς') ? lower.replaceAll('ς', 'σ') : lower;
}

/** Wraps build to keep its result per secrets list. The result is reused only while the list holds the same names and values; anything else builds again. */
export function builtPerList<T>(build: (secrets: readonly { name: string; value: string }[]) => T) {
  const kept = new WeakMap<readonly { name: string; value: string }[], { entries: ({ name: string; value: string } | undefined)[]; built: T }>();
  return (secrets: readonly { name: string; value: string }[]): T => {
    const hit = kept.get(secrets);
    // The copy has no empty slots, so every position is compared, an emptied or newly filled one too.
    if (hit && hit.entries.length === secrets.length
      && hit.entries.every((entry, i) => entry?.name === secrets[i]?.name && entry?.value === secrets[i]?.value)) return hit.built;
    // Read by position, never through the list's iterator, and built from the same copy that is compared.
    const entries = Array.from({ length: secrets.length }, (_, i) => secrets[i] && { name: secrets[i].name, value: secrets[i].value });
    const built = build(entries.filter((entry) => entry !== undefined));
    kept.set(secrets, { entries, built });
    return built;
  };
}

/** Whether any secret of SCRUB_MIN or more characters is inside constant, in any letter case. */
function holdsSecret(constant: string, secrets: readonly { value: string }[]): boolean {
  const folded = foldCase(constant);
  return secrets.some(({ value }) => value.length >= SCRUB_MIN && folded.includes(foldCase(value)));
}

// For scrubFileText only: a plain matcher hides differently.
const fileMatcher = builtPerList((secrets) => prepareScrub(secrets, true, true));

/** Checks a file's text within a per-request match and work budget. Undefined means the text cannot be checked; limit sets another work budget and what to answer past either budget. */
export function scrubFileText(text: string, secrets: readonly { name: string; value: string }[], limit?: { work: number; over: string }): string | undefined {
  const exceeded = new Error('file scrub budget exceeded');
  let work = limit?.work ?? 24 * 1024 * 1024;
  let hexWork = 128 * 1024 * 1024;
  let matches = 4_096;
  const charge: ScrubWork = (cost, hex) => {
    if ((hex ? (hexWork -= cost) : (work -= cost)) < 0) throw exceeded;
  };
  const reserve = () => { if (--matches < 0) throw exceeded; };
  try {
    for (const secret of secrets) charge(128 * secret.value.length + 1);
    const clean = fileMatcher(secrets).clean(text, reserve, charge);
    // Even a public constant can be a saved value chosen by someone.
    if (clean.includes(FILE_REPLACEMENT) && holdsSecret(FILE_REPLACEMENT, secrets)) return;
    return clean;
  } catch (error) {
    if (error !== exceeded) throw error;
    return limit?.over;
  }
}

function hexSpellings(bytes: Uint8Array, extended: boolean) {
  const pairs = hexPairs(bytes);
  const bare = pairs.join('');
  const colon = pairs.join(':');
  if (!extended) return [bare, colon];
  const prefixed = pairs.map(pair => '0x' + pair);
  return [bare, colon, '0x' + bare, '0x' + colon, prefixed.join(''), prefixed.join(':')];
}

/** The longest saved value, in bytes, whose hex spellings are matched: a longer one would need tens of megabytes of forms. */
const HEX_VALUE_MAX = 512;

type PriorEncoding = 'none' | 'base64' | 'legacy-hex' | 'base64-and-hex';

function configuredForms(
  secrets: readonly { name: string; value: string }[],
  withCanonical: boolean,
  withDecoded: boolean,
  encoding: PriorEncoding | 'nested-hex',
  phases: readonly number[] = [1, 2],
) {
  const forms = new Map<string, string>();
  const canonicalForms = new Map<string, string>();
  const base64Cores = new Map<string, string>();
  const hexForms = new Set<string>();
  const legacyHexForms = new Set<string>();
  const hexBase64Forms = new Set<string>();
  const extended = encoding === 'base64-and-hex' || encoding === 'nested-hex';
  // Folded once here, so each call folds only the text it reads.
  for (const s of secrets) if (s.value.length >= SCRUB_MIN) {
    const decoded = withDecoded ? layeredPercentView(s.value)?.text : undefined;
    const writtenCanonical = foldCase(canonicalView(s.value).text);
    for (const value of decoded === undefined ? [s.value] : [s.value, decoded]) {
      if (value.length >= SCRUB_MIN) {
        const plain = quotedForms(value);
        if (encoding !== 'none') {
          const bytes = new TextEncoder().encode(value);
          const base64 = base64Forms(bytes);
          const start = base64[0].slice(0, Math.floor(bytes.length * 8 / 6));
          plain.push(...base64, start, standardBase64(start));
          if ((extended || encoding === 'legacy-hex') && bytes.length <= HEX_VALUE_MAX) {
            const hex = hexSpellings(bytes, extended);
            legacyHexForms.add(hex[0]);
            legacyHexForms.add(hex[1]);
            if (extended) {
              for (const spelling of new Set(base64)) {
                hex.push(...hexSpellings(new TextEncoder().encode(spelling), true));
              }
              if (encoding === 'nested-hex') for (const spelling of new Set([hex[0], hex[0].toUpperCase()])) {
                const nested = new TextEncoder().encode(spelling);
                const forms = base64Forms(nested);
                for (const form of forms) hexBase64Forms.add(foldCase(form));
                plain.push(...forms);
                hex.push(...hexSpellings(nested, true));
              }
            }
            for (const spelling of hex) hexForms.add(spelling);
            plain.push(...hex);
          }
          for (const phase of phases) {
            const core = base64Core(bytes, phase);
            if (!base64Cores.has(core)) base64Cores.set(core, s.name);
          }
        }
        for (const f of plain.map(foldCase)) if (!forms.has(f)) forms.set(f, s.name);
      }
      const c = value === s.value ? writtenCanonical : foldCase(canonicalView(value).text);
      // A qualified setting can get shorter after decoding. Its match still needs eight written characters.
      if (withCanonical && c && (c.length >= SCRUB_MIN || (value === decoded && writtenCanonical.length >= SCRUB_MIN))
          && !canonicalForms.has(c)) canonicalForms.set(c, s.name);
    }
  }
  // Longest configured value wins, with the first setting breaking ties.
  return {
    forms: [...forms].sort((a, b) => b[0].length - a[0].length),
    canonical: [...canonicalForms].sort((a, b) => b[0].length - a[0].length),
    canonicalOwn: [...canonicalForms.keys()].some((form) => !forms.has(form)),
    base64Cores,
    hexForms,
    legacyHexForms,
    hexBase64Forms,
  };
}

/** The positions of the drawn marks in the text, in order. */
function markPositions(text: string): Uint32Array {
  const isMark = (code: number) => code === 42 || code === 95 || code === 126;
  let count = 0;
  for (let i = 0; i < text.length; i++) if (isMark(text.charCodeAt(i))) count++;
  const at = new Uint32Array(count);
  for (let i = 0, k = 0; i < text.length; i++) if (isMark(text.charCodeAt(i))) at[k++] = i;
  return at;
}

/** The first index whose value is at least x, or the length when none is. */
function lowerBound(sorted: ArrayLike<number>, x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Each canonical form without the characters the page draws away (strip), longest first. Four other characters at least, so a value made of marks hides no short word. */
function drawnForms(canonical: readonly (readonly [string, string])[], strip: RegExp): [string, string][] {
  const forms = new Map<string, string>();
  for (const [form, name] of canonical) {
    const bare = form.replace(strip, '');
    if (bare.length >= SCRUB_MIN / 2 && !forms.has(bare)) forms.set(bare, name);
  }
  return [...forms].sort((a, b) => b[0].length - a[0].length);
}

function matchingBase64Core(cores: ReadonlyMap<string, string>, word: string, seam?: number): string | undefined {
  for (const [core, name] of cores) {
    const at = word.indexOf(core, seam === undefined ? 0 : Math.max(0, seam - core.length + 1));
    if (at >= 0 && (seam === undefined || at < seam)) return name;
  }
}

const BASE64_GAP = /(?<=[A-Za-z0-9+/_=-])\s+(?=[A-Za-z0-9+/_-])/g;

function joinBase64Gaps(view: TextView, charge?: (work: number) => void): TextView & { cuts: number[] } {
  charge?.(view.text.length);
  const gaps = [...view.text.matchAll(BASE64_GAP)];
  if (!gaps.length) return { ...view, cuts: [] };
  const cuts: number[] = [];
  const parts: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  const copy = (to: number) => {
    parts.push(view.text.slice(at, to));
    for (let i = at; i < to; i++) {
      starts.push(view.starts[i] ?? i);
      ends.push(view.ends[i] ?? i + 1);
    }
  };
  for (const gap of gaps) {
    copy(gap.index);
    cuts.push(starts.length);
    at = gap.index + gap[0].length;
  }
  copy(view.text.length);
  return { text: parts.join(''), starts, ends, cuts };
}

function firstCutAbove(cuts: readonly number[], at: number): number {
  let low = 0;
  let high = cuts.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (cuts[middle] > at) high = middle;
    else low = middle + 1;
  }
  return low;
}

function base64CoreSpans(text: string, decoded: readonly TextView[], cores: ReadonlyMap<string, string>, replacement: (name: string) => string,
  reserve?: () => void, charge?: (work: number) => void, seams?: readonly number[]): ScrubSpan[] {
  const spans: ScrubSpan[] = [];
  let shortest = Infinity;
  let longest = 0;
  for (const core of cores.keys()) {
    shortest = Math.min(shortest, core.length);
    longest = Math.max(longest, core.length);
  }
  for (const read of [{ text, starts: [], ends: [] }, ...decoded]) {
    let nextSeam = 0;
    const view = seams ? { ...read, cuts: [] } : joinBase64Gaps(read, charge);
    for (const match of view.text.matchAll(/[a-zA-Z0-9+/_-]{10,}={0,2}/g)) {
      const start = match.index;
      const end = start + match[0].length;
      charge?.(match[0].length * cores.size);
      if (match[0].length < shortest) continue;
      if (seams) {
        while (nextSeam < seams.length && seams[nextSeam] <= start) nextSeam++;
        if (nextSeam === seams.length) break;
        if (seams[nextSeam] >= end) continue;
      }
      const word = match[0].replaceAll('+', '-').replaceAll('/', '_');
      if (seams) {
        while (nextSeam < seams.length && seams[nextSeam] < end) {
          const i = nextSeam++;
          const cut = seams[i] - start;
          const from = Math.max(0, cut - longest + 1);
          const name = matchingBase64Core(cores, word.slice(from, cut + longest - 1), cut - from);
          if (name === undefined) continue;
          reserve?.();
          spans.push({
            start: Math.max(start, seams[i - 1] ?? start),
            end: Math.min(end, seams[i + 1] ?? end),
            priority: 0,
            replacement: replacement(name),
          });
        }
        continue;
      }
      const inside = firstCutAbove(view.cuts, start);
      if (view.cuts[inside] === undefined || view.cuts[inside] >= end) {
        const name = matchingBase64Core(cores, word);
        if (name === undefined) continue;
        reserve?.();
        spans.push({ start: view.starts[start] ?? start, end: view.ends[end - 1] ?? end, priority: 0, replacement: replacement(name) });
        continue;
      }
      for (const [core, name] of cores) for (let at = word.indexOf(core); at !== -1; at = word.indexOf(core, at + 1)) {
        const from = start + at;
        const to = from + core.length;
        const before = view.cuts[firstCutAbove(view.cuts, from) - 1];
        const after = view.cuts[firstCutAbove(view.cuts, to - 1)];
        const lo = before !== undefined && before > start ? before : start;
        const hi = after !== undefined && after < end ? after : end;
        reserve?.();
        spans.push({ start: view.starts[lo] ?? lo, end: view.ends[hi - 1] ?? hi, priority: 0, replacement: replacement(name) });
      }
    }
  }
  return spans;
}

const BASE64_WORDS_MAX = 4_096;

/**
 * Prepares a finder of the base64 words that hold a secret value of at least SCRUB_MIN characters at
 * any byte offset, in the standard or URL alphabet. Each span covers a whole word of the given text
 * and carries the value's replacement. Given sorted seams in raw text, only cores crossing a seam
 * match, and each span covers the word on either side up to the next seams. Past BASE64_WORDS_MAX
 * matches, one empty span covers the text.
 */
export function prepareBase64Words(secrets: readonly { name: string; value: string }[]) {
  const { base64Cores } = configuredForms(secrets, false, true, 'base64', [0, 1, 2]);
  return (text: string, seams?: readonly number[]): ScrubSpan[] => {
    if (!base64Cores.size) return [];
    const over = new Error('too many base64 words');
    let left = BASE64_WORDS_MAX;
    try {
      return base64CoreSpans(text, seams ? [] : credentialViews(text), base64Cores, secretReplacement,
        () => { if (--left < 0) throw over; }, undefined, seams);
    } catch (error) {
      if (error !== over) throw error;
      return [{ start: 0, end: text.length, priority: -2, replacement: '' }];
    }
  };
}

export type PercentScans = Map<string, Map<string, { start: number; end: number }[]>>;

/**
 * Prepare the same forms and raw matches for whole text and for choosing a stream boundary. With
 * canonical (the default), each secret's canonical form is also sought in the text's canonical view;
 * false leaves it out, only so a test can compare the two. Unless preview, base64 words that start
 * off a three byte boundary are hidden too; offsetBase64 false leaves them to a caller that reads them itself.
 */
export function prepareScrub(secrets: readonly { name: string; value: string }[], withCanonical = true, preview = false, forTrace = false, offsetBase64 = true, members = false) {
  const { forms: sorted, canonical, canonicalOwn, base64Cores, hexForms, legacyHexForms, hexBase64Forms } = configuredForms(secrets, withCanonical, true, forTrace ? 'base64' : 'nested-hex', preview ? [0, 1, 2] : offsetBase64 ? [1, 2] : []);
  const drawn = drawnForms(canonical, /[*_~]/g);
  const linkForms = drawnForms(canonical, /[*_~[\]]/g);
  const findLinked = linkFinder(linkForms.map(([form]) => form));
  const indexed = sorted.map(([value, name], priority) => ({
    value, name, priority, hex: hexForms.has(value), hexBase64: hexBase64Forms.has(value),
  }));
  const hex = indexed.filter(form => form.hex);
  const hexBase64 = indexed.filter(form => form.hexBase64 && !form.hex);
  const ordinary = indexed.filter(form => !form.hex && !form.hexBase64);
  const ordinaryWork = 1 + ordinary.length;
  const separated = hex.filter(({ value }) => !value.includes(':')).map(form => ({
    form,
    pairs: form.value.match(/(?:0x)?[0-9a-f]{2}/g)!,
  }));
  const hexMinimum = hex.at(-1)?.value.length ?? Infinity;
  const replace = preview ? () => FILE_REPLACEMENT : secretReplacement;
  const percentForms = (variants: typeof sorted, base: number): { value: string; name: string; priority: number; spellings?: string[][] }[] =>
    variants.flatMap(([value, name], index) => value.includes('%') ? [{ value, name, priority: base + index }] : []);
  const writtenPercent = percentForms(sorted, 0);
  const tidiedPercent = percentForms(canonical, sorted.length + SCRUB_CREDENTIALS.length);
  const searchForms = (folded: string, bare: string, charge: ScrubWork | undefined, space: RegExp,
    search: (form: typeof indexed[number], within: string, offset: number, spaced: boolean) => void) => {
    for (const form of ordinary) {
      const spaced = space.test(form.value);
      search(form, spaced ? folded : bare, 0, spaced);
    }
    if (hex.length) for (const { 0: run, index } of bare.matchAll(/[0-9a-f:x]+/g)) {
      if (run.length < hexMinimum || !/[0-9a-f]{2}/.test(run)) continue;
      charge?.(run.length * hex.length, true);
      for (const form of hex) search(form, run, index, false);
    }
    if (hexBase64.length) for (const { 0: run, index } of bare.matchAll(/[a-z0-9+/_=-]+/g)) {
      if (run.length < hexBase64.at(-1)!.value.length) continue;
      charge?.(run.length * hexBase64.length, true);
      for (const form of hexBase64) search(form, run, index, false);
    }
  };
  const searchSeparated = (folded: string, bare: string, charge: ScrubWork | undefined,
    hit: (form: typeof indexed[number], start: number, end: number) => void) => {
    if (!separated.length || !HEX_GAP.test(folded)) return;
    for (const { 0: run, index } of bare.matchAll(/[0-9a-f:x,-]+/g)) {
      if (run.length <= hexMinimum || !/[:,-]/.test(run)) continue;
      const compact = run.replace(/[:,-]/g, '');
      if (compact.length < hexMinimum) continue;
      charge?.(run.length * separated.length, true);
      const source = Array.from(run.matchAll(/[0-9a-fx]/g), ({ index }) => index);
      for (const { form, pairs } of separated) {
        for (let start = compact.indexOf(form.value); start !== -1; start = compact.indexOf(form.value, start + 1)) {
          charge?.(form.value.length, true);
          let cursor = start;
          let valid = true;
          let marked = 0;
          let newMark = false;
          for (const pair of pairs) {
            if (source[cursor + pair.length - 1] - source[cursor] !== pair.length - 1) {
              valid = false;
              break;
            }
            cursor += pair.length;
            if (cursor === start + form.value.length) break;
            const gap = source[cursor] - source[cursor - 1] - 1;
            if (gap > 1) {
              valid = false;
              break;
            }
            if (gap) {
              marked++;
              newMark ||= run[source[cursor] - 1] !== ':';
            }
          }
          if (valid && marked && (newMark || marked < pairs.length - 1)) {
            hit(form, index + source[start], index + source[cursor - 1] + 1);
          }
        }
      }
    }
  };
  const matches = (text: string, reserve?: () => void, charge?: ScrubWork, scans: PercentScans = new Map()) => {
    const spans: ScrubSpan[] = [];
    if (preview) charge?.(text.length * ordinaryWork);
    // A wrapped value has whitespace anywhere in it, so a form without any is sought in the text without any.
    const folded = foldCase(text);
    const bare = folded.replace(/\s+/g, '');
    let offsets: Uint32Array | undefined;
    searchForms(folded, bare, charge, /\s/, ({ value, name, priority }, within, offset, spaced) => {
      for (let start = within.indexOf(value); start !== -1; ) {
        let end = start + value.length;
        // The rightmost overlapping copy covers every intervening copy of this value.
        for (let last = start; ; ) {
          const next = within.lastIndexOf(value, end - 1);
          if (next === last) break;
          last = next;
          end = next + value.length;
        }
        reserve?.();
        if (spaced) spans.push({ start, end, priority, replacement: replace(name) });
        else {
          offsets ??= bareOffsets(text, bare.length);
          spans.push({ start: offsets[offset + start], end: offsets[offset + end - 1] + 1, priority, replacement: replace(name) });
        }
        start = within.indexOf(value, end);
      }
    });
    searchSeparated(folded, bare, charge, ({ name, priority }, start, end) => {
      reserve?.();
      offsets ??= bareOffsets(text, bare.length);
      spans.push({ start: offsets[start], end: offsets[end - 1] + 1, priority, replacement: replace(name) });
    });
    // Escapes and percent codes are longer than what they spell, so a decoded match must hide their written span.
    const decodedCredentials = credentialViews(text, preview || forTrace ? charge : undefined);
    if (base64Cores.size) for (const span of base64CoreSpans(text, decodedCredentials, base64Cores, replace, reserve, charge)) spans.push(span);
    for (const decoded of decodedCredentials) {
      if (preview) charge?.(decoded.text.length * ordinaryWork);
      const foldedDecoded = foldCase(decoded.text);
      const bareDecoded = foldedDecoded.replace(/\s+/g, '');
      let bareAt: Uint32Array | undefined;
      searchForms(foldedDecoded, bareDecoded, charge, /\s/, ({ value, name, priority }, within, offset, spaced) => {
        // Overlapping copies too: the spans merge, so none leaves a tail of another.
        for (let start = within.indexOf(value); start !== -1; start = within.indexOf(value, start + 1)) {
          reserve?.();
          let first = offset + start;
          let last = first + value.length - 1;
          if (!spaced) {
            bareAt ??= bareOffsets(decoded.text, bareDecoded.length);
            [first, last] = [bareAt[first], bareAt[last]];
          }
          spans.push({ start: decoded.starts[first], end: decoded.ends[last], priority, replacement: replace(name) });
        }
      });
      searchSeparated(foldedDecoded, bareDecoded, charge, ({ name, priority }, start, end) => {
        reserve?.();
        bareAt ??= bareOffsets(decoded.text, bareDecoded.length);
        spans.push({ start: decoded.starts[bareAt[start]], end: decoded.ends[bareAt[end - 1]], priority, replacement: replace(name) });
      });
    }
    const percentSpan = (view: { text: string; starts?: number[]; ends?: number[] }, start: number, end: number, name: string, priority: number) => {
      const first = view.starts?.[start] ?? start;
      const last = view.ends?.[end - 1] ?? end;
      if (last - first < SCRUB_MIN) return;
      reserve?.();
      spans.push({ start: first, end: last, priority, replacement: replace(name) });
    };
    const matchPercent = (view: { text: string; starts?: number[]; ends?: number[] }, patterns: typeof writtenPercent) => {
      const folded = percentCase(view.text);
      let byForm = scans.get(folded);
      if (!byForm) scans.set(folded, byForm = new Map());
      for (const entry of patterns) {
        if (entry.value.length > folded.length) continue;
        let found = byForm.get(entry.value);
        if (!found) {
          const offsets: { start: number; end: number }[] = [];
          const spellings = entry.spellings ??= percentSpellings(entry.value);
          percentMatches(folded, spellings, (start, end) => {
            if (preview) reserve?.();
            offsets.push({ start, end });
          }, charge);
          byForm.set(entry.value, found = offsets);
        }
        // Equal view text can point at different written spans.
        for (const { start, end } of found) percentSpan(view, start, end, entry.name, entry.priority);
      }
    };
    if (writtenPercent.length) for (const view of [{ text }, ...decodedCredentials]) {
      if (!view.text.includes('%')) continue;
      matchPercent(view, writtenPercent);
      // Read the tidied spelling as well, since a literal backslash can also start a valid escape.
      if (tidiedPercent.length && CANONICAL_DROP.test(view.text)) matchPercent(tidyView(view), tidiedPercent);
    }
    addCredentialSpans(text, spans, sorted.length, reserve, charge, false, decodedCredentials, !preview);
    if (members) addMemberShapeSpans(text, spans, sorted.length, reserve, charge, decodedCredentials);
    // A file is shown as written, so only other text is read as a page draws it.
    const marked = !preview && [{ text }, ...decodedCredentials].some((view) => DRAWN_MARKS.test(view.text));
    const linked = !preview && [{ text }, ...decodedCredentials].some((view) => hasLinkSyntax(view.text));
    // With no mark, backslash or quote in the text, and every canonical form also searched as a bare form, the bare search above found them all.
    if (canonical.length && (marked || linked || canonicalOwn || CANONICAL_MARKS.test(text) || decodedCredentials.some((view) => CANONICAL_MARKS.test(view.text)))) {
      charge?.(text.length * (1 + canonical.length + (marked ? drawn.length : 0) + (linked ? linkForms.length : 0)) + (marked ? text.length : 0));
      const marks = marked ? markPositions(text) : undefined;
      // What the other views hide, merged and in order, so a match they already cover adds nothing.
      const hidden: [number, number][] = [];
      for (const { start, end } of spans.toSorted((x, y) => x.start - y.start)) {
        const last = hidden.at(-1);
        if (last && start <= last[1]) last[1] = Math.max(last[1], end);
        else hidden.push([start, end]);
      }
      const covered = (first: number, last: number) => {
        let lo = 0;
        let hi = hidden.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (hidden[mid][0] <= first) lo = mid + 1;
          else hi = mid - 1;
        }
        return hi >= 0 && hidden[hi][1] >= last;
      };
      // A drawn match counts only where a mark breaks its own written text, so words that merely spell a value stay.
      const seek = (view: TextView, sought: typeof canonical, base: number, broken: boolean) => {
        const folded = foldCase(view.text);
        const counts = (from: number, length: number) => view.ends[from + length - 1] - view.starts[from] >= SCRUB_MIN &&
          (!broken || (marks !== undefined && marks[lowerBound(marks, view.starts[from])] < view.ends[from + length - 1]));
        for (const [index, [value, name]] of sought.entries())
          for (let start = folded.indexOf(value); start !== -1; ) {
            let end = start + value.length;
            const first = view.starts[start];
            if (!counts(start, value.length)) {
              if (!broken || !marks) {
                start = folded.indexOf(value, start + 1);
                continue;
              }
              const mark = marks[lowerBound(marks, first)];
              if (mark === undefined) break;
              start = folded.indexOf(value, Math.max(start + 1, lowerBound(view.ends, mark + 1) - value.length + 1));
              continue;
            }
            for (let next = folded.indexOf(value, start + 1); next !== -1 && next < end; next = folded.indexOf(value, next + 1)) {
              if (counts(next, value.length)) end = next + value.length;
            }
            const last = view.ends[end - 1];
            if (!covered(first, last)) {
              reserve?.();
              // After every other form: a raw match names the form it was written in.
              spans.push({ start: first, end: last, priority: sorted.length + SCRUB_CREDENTIALS.length + base + index, replacement: replace(name) });
            }
            start = folded.indexOf(value, end);
          }
      };
      let unread = false;
      for (const decoded of [{ text, starts: [] as number[], ends: [] as number[] }, ...decodedCredentials]) {
        if (linked && !unread && hasLinkSyntax(decoded.text)) {
          const found: ScrubSpan[] = [];
          unread = findLinked(foldCase(decoded.text), (from, to, index) => {
            const start = decoded.starts[from] ?? from;
            const end = decoded.ends[to - 1] ?? to;
            const span = found[index];
            if (span && start <= span.end) {
              span.start = Math.min(span.start, start);
              span.end = Math.max(span.end, end);
            } else if (end - start >= SCRUB_MIN && !covered(start, end)) {
              reserve?.();
              spans.push(found[index] = { start, end, priority: sorted.length + SCRUB_CREDENTIALS.length + canonical.length + drawn.length + index, replacement: replace(linkForms[index][1]) });
            }
          }) < 0;
          if (unread) {
            reserve?.();
            spans.push(unreadSpan(text));
          }
        }
        const drawnHere = marked && DRAWN_MARKS.test(decoded.text);
        if (!drawnHere && !canonicalOwn && !CANONICAL_MARKS.test(decoded.text)) continue;
        if (preview) charge?.(decoded.text.length * (2 + canonical.length));
        const clean = canonicalView(decoded.text);
        const escaped = decoded.starts.length
          ? { text: clean.text, starts: clean.starts.map((at) => decoded.starts[at]), ends: clean.ends.map((at) => decoded.ends[at - 1]) }
          : clean;
        // An inserted backslash can look like an escape and consume the next letter.
        const readings = decoded.text.includes('\\') ? [escaped, tidyView(decoded)] : [escaped];
        for (const view of readings) {
          // With only a drawn mark in the text, the bare search above found every canonical form.
          if (canonicalOwn || CANONICAL_MARKS.test(decoded.text)) seek(view, canonical, 0, false);
          if (drawnHere) seek(tidyView(view, DRAWN_MARKS), drawn, canonical.length, true);
        }
      }
    }
    return spans;
  };
  const rewrite = (text: string, spans: ScrubSpan[], reserve?: () => void, charge?: (work: number) => void, first?: Rewrite[], second?: Rewrite[]) => {
    if (preview) for (const span of spans) span.replacement = replace('');
    const scrubbed = replaceScrubSpans(text, spans, first, reserve);
    // Any replacement can introduce the word boundary a following credential needs.
    if (!spans.length) return scrubbed;
    return cleanCredentialReplacements(scrubbed, reserve, second, charge, preview, members);
  };
  return {
    forms: sorted,
    /** The base64 cores of the saved values, in the URL alphabet and the standard spelling. */
    cores: [...base64Cores.keys()].flatMap((core) => [core, standardBase64(core)]).filter((core, i, all) => all.indexOf(core) === i),
    hexForms,
    hexBase64Forms,
    legacyHexForms,
    /** Each secret's canonical form (canonicalView of its value), longest first, with its name. */
    canonical,
    /** The canonical forms without DRAWN_MARKS, longest first. */
    drawn,
    priorForms: (withDecoded: boolean, encoding: PriorEncoding = 'none') =>
      configuredForms(secrets, withCanonical, withDecoded, encoding),
    matches,
    clean(text: string, reserve?: () => void, charge?: ScrubWork, scans?: PercentScans): string {
      return rewrite(text, matches(text, reserve, charge, scans), reserve, charge);
    },
    project(text: string, spans: ScrubSpan[], reserve?: () => void, charge?: ScrubWork) {
      const first: Rewrite[] = [];
      const second: Rewrite[] = [];
      const projected = rewrite(text, spans, reserve, charge, first, second);
      return {
        text: projected,
        rawSpan(start: number, end: number) {
          return {
            start: rawOffset(first, rawOffset(second, start, false), false),
            end: rawOffset(first, rawOffset(second, end, true), true),
          };
        },
      };
    },
  };
}


// Percent spellings fold case by UTF-16 unit so the written offsets stay valid.
function percentCase(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const upper = ch.toUpperCase();
    out += upper.length === 1 && !(ch.charCodeAt(0) >= 128 && upper.charCodeAt(0) < 128) ? upper : ch;
  }
  return out;
}

// Decoding the whole input can erase a literal percent code in the value.
function percentSpellings(value: string): string[][] {
  const encoder = new TextEncoder();
  return [...value].reverse().map((ch) => {
    const options = new Set([percentCase(ch)]);
    for (const letter of [ch, ch.toUpperCase(), ch.toLowerCase()]) {
      if ([...letter].length !== 1) continue;
      const bytes = [...encoder.encode(letter)];
      let encodings = [''];
      for (const byte of bytes) {
        const hex = byte.toString(16).toUpperCase().padStart(2, '0');
        encodings = encodings.flatMap((prefix) => [prefix + '%' + hex, prefix + '%25' + hex]);
      }
      for (const encoding of encodings) options.add(encoding);
    }
    return [...options];
  });
}

function percentMatches(text: string, spellings: string[][], match: (start: number, end: number) => void, charge?: (work: number) => void): void {
  // Read the spelling from the end so an ambiguous percent sign never causes backtracking.
  let ends = new Uint32Array(text.length + 1);
  let nextEnds = new Uint32Array(text.length + 1);
  let offsets: number[] = [];
  for (const spelling of spellings[0]) {
    charge?.(text.length);
    for (let at = text.indexOf(spelling); at !== -1; at = text.indexOf(spelling, at + 1)) {
      if (!ends[at]) offsets.push(at);
      ends[at] = Math.max(ends[at], at + spelling.length);
    }
  }
  for (let i = 1; offsets.length && i < spellings.length; i++) {
    const options = spellings[i];
    charge?.(offsets.length * options.length);
    const next: number[] = [];
    for (const at of offsets) {
      for (const spelling of options) {
        const from = at - spelling.length;
        if (from < 0 || !text.startsWith(spelling, from)) continue;
        if (!nextEnds[from]) next.push(from);
        nextEnds[from] = Math.max(nextEnds[from], ends[at]);
      }
      ends[at] = 0;
    }
    offsets = next;
    [ends, nextEnds] = [nextEnds, ends];
  }
  for (const from of offsets) match(from, ends[from]);
}
