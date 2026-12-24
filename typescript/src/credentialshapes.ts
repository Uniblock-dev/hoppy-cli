import { CANONICAL_DROP, CSI, DECODE_LEVELS, DRAWN_MARKS, HEX_DIGIT, canonicalView, credentialViews, decodedViews, hasLinkSyntax, linkFinder, tidyView, type TextView } from './secretencodings.ts';

export const FILE_REPLACEMENT = '[secret hidden]';

export type ScrubSpan = { start: number; end: number; priority: number; replacement: string };

/**
 * The span that hides a whole text that linkFinder could not read within its budget. Its priority wins
 * over every other span, so no secret name labels it. No other span that prepareScrub's matches
 * returns has a priority below zero.
 */
export const unreadSpan = (text: string): ScrubSpan => ({ start: 0, end: text.length, priority: -2, replacement: FILE_REPLACEMENT });

export const SCRUB_CREDENTIALS = [
  // anyCase: the prefix and the alphabet in either letter case. Only the agent token: it is hex, so a
  // reader lower cases a capital copy back into the token, while a case-changed base64 or
  // alphanumeric token is not that token.
  { prefix: 'agt_', minimum: [48], alphabet: '[0-9a-f]', exact: true, wordStart: false, anyCase: true, replacement: '[agent token hidden]' },
  { prefix: 'amp_', minimum: [1, 1], alphabet: '[A-Za-z0-9_-]', exact: false, wordStart: false, anyCase: false, replacement: '[machine pass hidden]' },
  { prefix: 'sk-', minimum: [20], alphabet: '[A-Za-z0-9_-]', exact: false, wordStart: true, anyCase: false, replacement: '[key hidden]' },
  { prefix: 'eyJ', minimum: [8, 8, 1], alphabet: '[A-Za-z0-9_-]', exact: false, wordStart: true, anyCase: false, replacement: '[token hidden]' },
  // GitHub's tokens: a prefix, then 36 or more letters and digits (a fine-grained one, 82 letters,
  // digits and underscores). Letters and digits only, so a snake_case name after the prefix is left
  // alone. A classic 40-hex token is not sought: it reads exactly as a commit id, which git prints
  // everywhere. The older format would match too much ordinary text.
  ...(['ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_'] as const).map((prefix) =>
    ({ prefix, minimum: [36], alphabet: '[A-Za-z0-9]', exact: false, wordStart: false, anyCase: false, replacement: '[GitHub token hidden]' }) as const),
  { prefix: 'github_pat_', minimum: [82], alphabet: '[A-Za-z0-9_]', exact: false, wordStart: false, anyCase: false, replacement: '[GitHub token hidden]' },
  // GitHub's stateless tokens (installation tokens among them): a prefix, the App id, an
  // underscore and a signed JWT, so three base64url parts joined by two dots, about 520 characters.
  // Three parts of 8 or more are asked for, so a file or branch name such as ghp_notes.md, or a
  // snake_case name with no dots, is still left alone; GitHub's own looser pattern
  // (ghs_[A-Za-z0-9._-]{36,}) would hide those too.
  ...(['ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_'] as const).map((prefix) =>
    ({ prefix, minimum: [8, 8, 8], alphabet: '[A-Za-z0-9_-]', exact: false, wordStart: false, anyCase: false, replacement: '[GitHub token hidden]' }) as const),
  // Other providers' keys, appended so the rows above keep their numbers in saved stream state.
  ...(['xoxb-', 'xoxp-', 'xoxa-', 'xoxr-'] as const).map((prefix) =>
    ({ prefix, minimum: [20], alphabet: '[A-Za-z0-9-]', exact: false, wordStart: true, anyCase: false, replacement: '[Slack token hidden]' }) as const),
  { prefix: 'xapp-[0-9]-A', minimum: [1, 1, 64], alphabet: '[A-Fa-f0-9]', exact: 'bounded', wordStart: true, anyCase: false, replacement: '[Slack token hidden]',
    fields: { separator: '-', alphabets: ['[A-Z0-9]', '[0-9]'] } },
  ...(['sk_live_', 'sk_test_', 'rk_live_', 'rk_test_'] as const).map((prefix) =>
    ({ prefix, minimum: [24], alphabet: '[A-Za-z0-9]', exact: false, wordStart: true, anyCase: false, replacement: '[Stripe key hidden]' }) as const),
  { prefix: 'whsec_', minimum: [32], alphabet: '[A-Za-z0-9+/]', exact: false, wordStart: true, anyCase: false, replacement: '[Stripe key hidden]' },
  // AWS key ids are base32: capitals and 2 to 7, exactly 20 characters with the prefix.
  ...(['AKIA', 'ASIA'] as const).map((prefix) =>
    ({ prefix, minimum: [16], alphabet: '[A-Z2-7]', exact: 'bounded', wordStart: true, anyCase: false, replacement: '[AWS key hidden]' }) as const),
  { prefix: 'AIza', minimum: [35], alphabet: '[A-Za-z0-9_-]', exact: 'bounded', wordStart: true, anyCase: false, replacement: '[Google key hidden]' },
  { prefix: 'npm_', minimum: [36], alphabet: '[A-Za-z0-9]', exact: false, wordStart: true, anyCase: false, replacement: '[npm token hidden]' },
  { prefix: 'xoxc-', minimum: [1, 1, 1, 20], alphabet: '[A-Fa-f0-9]', exact: false, wordStart: true, anyCase: false, replacement: '[Slack token hidden]',
    fields: { separator: '-', alphabets: ['[0-9]', '[0-9]', '[0-9]'] } },
  { prefix: 'xoxe-1-', minimum: [146], alphabet: '[A-Za-z0-9]', exact: false, wordStart: true, anyCase: false, replacement: '[Slack token hidden]' },
  { prefix: 'xoxs-', minimum: [1, 1, 1, 10], alphabet: '[A-Fa-f0-9]', exact: false, wordStart: true, anyCase: false, replacement: '[Slack token hidden]',
    fields: { separator: '-', alphabets: ['[0-9]', '[0-9]', '[0-9]'] } },
] as const;

export const MEMBER_KEY_SHAPES_SOURCE = String.raw`(?:(?<![A-Za-z0-9])|(?<=\x1b\[[0-9;]*[A-Za-z]))(?:ak|ses)_[A-Za-z0-9_-]{4,}|ak_[0-9a-f]{48}|ses_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]`;

// Spell out JavaScript's whitespace so every copy of the rule reads the same characters.
export const SECRET_ENV_VALUE_SOURCE = String.raw`\b([A-Z][A-Z0-9_]*_(?:TOKEN|KEY|SECRET)=["']?)(?!\[[a-zA-Z0-9_ ]*hidden\])[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff<>"']+`;
const SECRET_ENV_VALUE = new RegExp(SECRET_ENV_VALUE_SOURCE, 'g');
const STREAM_TICKET = /(?:\b(?:https?|wss?):\/\/[^\s"'<>]{1,2048}[?&]ticket=)?(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,4006}\.[A-Za-z0-9_-]{86}(?![A-Za-z0-9_-])/g;
export const streamTicketPattern = (): RegExp => new RegExp(STREAM_TICKET);

// A machine pass is amp_, then base64url of its claims' JSON, a dot and the signature
// (signPass in machine-pass.ts). JSON of an object starts with {" and a key's first letter, which
// base64url writes as eyJ. When those letters follow amp_, the pass can start inside a word.
const PASS_CLAIMS = 'eyJ';


const AGENT_TOKEN_RULE = SCRUB_CREDENTIALS.findIndex((rule) => rule.prefix === 'agt_');
const SLACK_APP_RULE = SCRUB_CREDENTIALS.findIndex((rule) => rule.prefix === 'xapp-[0-9]-A');
export const AGENT_TOKEN_LENGTH = SCRUB_CREDENTIALS[AGENT_TOKEN_RULE].prefix.length + SCRUB_CREDENTIALS[AGENT_TOKEN_RULE].minimum[0];
const AGENT_TOKEN_START = /^a(?:g(?:t(?:_[0-9a-f]*)?)?)?$/;
const DRAWN_AGENT_TOKEN_START = /^a(?:g(?:t[0-9a-f]*)?)?$/;
const DRAWN_AGENT_TOKEN = /agt[0-9a-f]{48}/gi;
const DRAWN_DROP = new RegExp(`${DRAWN_MARKS.source}|${CANONICAL_DROP.source}`, 'u');
const DRAWN_AGENT_START = new RegExp(`a(?:${DRAWN_DROP.source})*g(?:${DRAWN_DROP.source})*t`, 'iu');
const findLinkedAgentToken = linkFinder([`agt${HEX_DIGIT.repeat(SCRUB_CREDENTIALS[AGENT_TOKEN_RULE].minimum[0])}`]);

/**
 * How many characters at the end of folded, fewer than a whole token, could start an agent token:
 * the longest tail that is a, ag, agt, or agt_ and hex digits. Zero when there is none.
 * With drawn, folded is a reading with the marks taken out, so the token has no underscore.
 */
export function liveAgentToken(folded: string, end = folded.length, drawn = false): number {
  const length = AGENT_TOKEN_LENGTH - (drawn ? 1 : 0);
  for (let at = Math.max(0, end - length + 1); at < end; at++)
    if (folded[at] === 'a' && (drawn ? DRAWN_AGENT_TOKEN_START : AGENT_TOKEN_START).test(folded.slice(at, end))) return end - at;
  return 0;
}

const OPEN_REACH = 1024;
const OPEN_LAST = /[A-Za-z0-9_.+/-]$/;
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

type OpenRule = { pattern: RegExp; full: number | null };
const OPEN_RULES: readonly OpenRule[] = [
  ...SCRUB_CREDENTIALS.map((rule): OpenRule => {
    const fields = 'fields' in rule ? rule.fields : undefined;
    const classes = [rule.alphabet, ...(fields ? [escaped(fields.separator), ...fields.alphabets] : rule.minimum.length > 1 ? ['\\.'] : [])];
    const union = `[${classes.map((part) => (part.startsWith('[') ? part.slice(1, -1).replace(/-$/, '\\-') : part)).join('')}]`;
    const prefix = rule.prefix.includes('[') ? rule.prefix : escaped(rule.prefix);
    const long = rule.exact !== false && !fields;
    const length = rule.prefix.replace(/\[[^\]]*\]/g, 'x').length + rule.minimum.reduce((sum, n) => sum + n, 0);
    return {
      pattern: new RegExp(`${rule.wordStart ? '(?<![A-Za-z0-9])' : ''}${prefix}${union}*$`, rule.anyCase ? 'i' : ''),
      full: long ? length : null,
    };
  }),
  { pattern: /(?<![A-Za-z0-9])ak_[0-9a-f]*$/, full: 3 + 48 },
  { pattern: /(?<![A-Za-z0-9])ses_[A-Za-z0-9_-]*$/, full: 4 + 43 },
];

/**
 * How many characters at the end of text are the start of a credential that more characters can
 * still complete: a whole key prefix, then characters of its alphabet up to the end of the text. Zero
 * when the last word cannot grow into a key. A bare a, s or e is not a start. Reads the last 1024 characters.
 */
export function openCredentialTail(text: string): number {
  if (!OPEN_LAST.test(text)) return 0;
  const tail = text.slice(-OPEN_REACH);
  let longest = liveAgentToken(tail) > 1 ? liveAgentToken(tail) : 0;
  for (const { pattern, full } of OPEN_RULES) {
    const found = pattern.exec(tail);
    if (found && (full === null || found[0].length < full)) longest = Math.max(longest, found[0].length);
  }
  return longest;
}

/**
 * Adds the spans of each credential shape in the text and in its readings. With drawn, an agent
 * token that drawn marks break is hidden too, from its first to its last written character.
 */
export function addCredentialSpans(text: string, spans: ScrubSpan[], firstPriority: number, reserve?: () => void, charge?: (work: number) => void, wholeWords = false, readings?: readonly TextView[], drawn = false): void {
  addShapeSpans(text, undefined, spans, firstPriority, reserve, charge, wholeWords);
  const raw: TextView = { text, starts: [], ends: [] };
  const coded: readonly TextView[] = readings ?? [...decodedViews(text), ...credentialViews(text).filter((view) => view.reference)];
  for (const reading of [raw, ...coded]) {
    if (reading !== raw) addShapeSpans(reading.text, reading, spans, firstPriority, reserve, charge, wholeWords,
      readings || reading.reference ? undefined : SLACK_APP_RULE);
    if (!/[\x1b\x9b]/.test(reading.text)) continue;
    charge?.(reading.text.length);
    const controls = new Set<number>();
    const view: TextView = { text: '', starts: [], ends: [] };
    let at = 0;
    const copy = (end: number) => {
      view.text += reading.text.slice(at, end);
      for (; at < end; at++) {
        view.starts.push(reading.starts[at] ?? at);
        view.ends.push(reading.ends[at] ?? at + 1);
      }
    };
    for (const match of reading.text.matchAll(CSI)) {
      copy(match.index);
      controls.add(view.text.length);
      at = match.index + match[0].length;
    }
    if (!controls.size) continue;
    copy(reading.text.length);
    addShapeSpans(view.text, view, spans, firstPriority, reserve, charge, wholeWords, SLACK_APP_RULE, controls);
  }
  if (!readings) return;
  // The tidied reading joins words, so only the agent token, exact hex of a fixed length, is sought there.
  for (const reading of [raw, ...readings]) {
    // Tidying changes nothing without these marks, and spells no agt_ without an underscore or an escape that reads as one.
    if (!/[\s\\"'`]/.test(reading.text) || !/[_\\]/.test(reading.text)) continue;
    charge?.(reading.text.length * (2 + (reading.text.includes('\\') ? DECODE_LEVELS : 0)));
    const clean = canonicalView(reading.text);
    const view = reading.starts.length
      ? { text: clean.text, starts: clean.starts.map((at) => reading.starts[at]), ends: clean.ends.map((at) => reading.ends[at - 1]) }
      : clean;
    const tidied: ScrubSpan[] = [];
    addShapeSpans(view.text, view, tidied, firstPriority, reserve, charge, wholeWords, AGENT_TOKEN_RULE);
    for (const span of tidied) if (!endsInWordOpening(text, span)) spans.push(span);
  }
  if (!drawn) return;
  for (const reading of [raw, ...readings]) {
    if (!hasLinkSyntax(reading.text)) continue;
    charge?.(reading.text.length * 2);
    const left = findLinkedAgentToken(reading.text.replace(/[A-Z]/g, (letter) => letter.toLowerCase()), (from, to) => {
      const start = reading.starts[from] ?? from;
      const end = reading.ends[to - 1] ?? to;
      if (endsInWordOpening(text, { start, end })) return;
      reserve?.();
      spans.push({ start, end, priority: firstPriority + AGENT_TOKEN_RULE, replacement: SCRUB_CREDENTIALS[AGENT_TOKEN_RULE].replacement });
    });
    if (left >= 0) continue;
    reserve?.();
    spans.push(unreadSpan(text));
    break;
  }
  for (const reading of [raw, ...readings]) {
    if (!DRAWN_MARKS.test(reading.text) || !DRAWN_AGENT_START.test(reading.text)) continue;
    charge?.(reading.text.length * 2);
    const view = tidyView(reading, DRAWN_DROP);
    for (const { index, 0: found } of view.text.matchAll(DRAWN_AGENT_TOKEN)) {
      const start = view.starts[index];
      const end = view.ends[index + found.length - 1];
      if (!DRAWN_MARKS.test(text.slice(start, end)) || endsInWordOpening(text, { start, end })) continue;
      reserve?.();
      spans.push({ start, end, priority: firstPriority + AGENT_TOKEN_RULE, replacement: SCRUB_CREDENTIALS[AGENT_TOKEN_RULE].replacement });
    }
  }
}

// Whether a match found by joining words ends on the first one to three letters of a written word
// that goes on past it. Those letters are the start of the next word ("done" after 47 digits), not
// the token's last digits, so the plain text reads as it does today.
function endsInWordOpening(text: string, { start, end }: { start: number; end: number }): boolean {
  if (end >= text.length || !/[\p{L}\p{N}]/u.test(text[end])) return false;
  let word = end;
  while (word > start && end - word < 4 && !/\s/.test(text[word - 1])) word--;
  return word > start && end - word < 4 && /\s/.test(text[word - 1]);
}

const WORD_CHAR = /[A-Za-z0-9_]/;

/**
 * Where each match of SCRUB_CREDENTIALS[index] lies in text, exactly as its pattern reads it: the
 * leftmost start, every part greedy, and after a match with a separator the search going on just
 * past its first separator. Found in one forward pass: each part is the whole run of
 * alphabet characters where it starts, read from a table of run ends built once. A regular
 * expression with an open ended part retried from every start in a long word and scanned the rest
 * of it each time, so its cost grew with the square of the word. With wholeWords, amp_ inside a
 * longer word starts a pass only before eyJ, as cleanExitCredentials needs.
 */
export function shapeMatches(text: string, index: number, wholeWords = false): [number, number][] {
  return [...shapeMatchesIn(text, index, wholeWords, new Map())];
}

// runs holds the run tables of this one text, shared across its rules. It stays private: a table
// built for another text would give wrong matches, and only addShapeSpans knows both come from one text.
function* shapeMatchesIn(text: string, index: number, wholeWords: boolean, runs: Map<string, Int32Array>, controls?: ReadonlySet<number>): Iterable<[number, number]> {
  const rule = SCRUB_CREDENTIALS[index];
  const fields = 'fields' in rule ? rule.fields : undefined;
  const prefix = new RegExp(rule.prefix, rule.anyCase ? 'gi' : 'g');
  const runEnd = (from: number, alphabet: string) => {
    const key = alphabet + (rule.anyCase ? 'i' : '');
    let table = runs.get(key);
    if (!table) {
      const member = new RegExp(alphabet, rule.anyCase ? 'i' : '');
      table = new Int32Array(text.length + 1);
      table[text.length] = text.length;
      for (let i = text.length - 1; i >= 0; i--) table[i] = member.test(text[i]) ? table[i + 1] : i;
      runs.set(key, table);
    }
    return table[from];
  };
  for (let hit = prefix.exec(text); hit; hit = prefix.exec(text)) {
    const start = hit.index;
    const opensWord = start === 0 || !WORD_CHAR.test(text[start - 1]) || controls?.has(start);
    const may = wholeWords && rule.prefix === 'amp_' ? opensWord || text.startsWith(PASS_CLAIMS, prefix.lastIndex) : !rule.wordStart || opensWord;
    let end = -1;
    let firstSeparator = -1;
    if (may) {
      let from = prefix.lastIndex;
      for (const [part, least] of rule.minimum.entries()) {
        const stop = runEnd(from, fields?.alphabets[part] ?? rule.alphabet);
        const last = part === rule.minimum.length - 1;
        if (stop - from < least || (last && rule.exact === 'bounded' && stop - from !== least)) break;
        const partEnd = rule.exact === true ? from + least : stop;
        if (last) {
          end = partEnd;
          break;
        }
        if (text[partEnd] !== (fields?.separator ?? '.')) break;
        if (firstSeparator === -1) firstSeparator = partEnd;
        from = partEnd + 1;
      }
    }
    // A failed start goes on past its prefix, as the prefix search already does: no prefix can start inside itself.
    if (end === -1) continue;
    yield [start, end];
    // Starts in the first part cannot extend this match. A later part can start a new credential.
    prefix.lastIndex = firstSeparator === -1 ? end : firstSeparator + 1;
  }
}

function addShapeSpans(text: string, view: TextView | undefined, spans: ScrubSpan[], firstPriority: number, reserve: (() => void) | undefined, charge: ((work: number) => void) | undefined, wholeWords: boolean, onlyRule?: number, controls?: ReadonlySet<number>): void {
  const at = (start: number, end: number) => (view ? { start: view.starts[start], end: view.ends[end - 1] } : { start, end });
  if (charge && onlyRule === undefined) {
    // Each start is charged the rest of its word, more than the one-pass reader now spends: the
    // stream's frame budget is set against this count, so a word crowded with starts pauses it as before.
    for (const [word] of text.matchAll(/\S+/g)) {
      for (const _start of word.matchAll(/amp_|sk-|eyJ|gh[pousr]_|github_pat_|xox[bparcs]-|xoxe-1-|xapp-[0-9]-|[sr]k_(?:live|test)_|whsec_|AKIA|ASIA|AIza|npm_/g)) charge(word.length);
    }
  }
  const runs = new Map<string, Int32Array>();
  for (const [index, rule] of SCRUB_CREDENTIALS.entries()) {
    if (onlyRule !== undefined && index !== onlyRule) continue;
    for (const [start, end] of shapeMatchesIn(text, index, wholeWords, runs, controls)) {
      reserve?.();
      spans.push({ ...at(start, end), priority: firstPriority + index, replacement: rule.replacement });
    }
  }
  if (onlyRule !== undefined) return;
  for (const match of text.matchAll(STREAM_TICKET)) {
    reserve?.();
    spans.push({ ...at(match.index, match.index + match[0].length), priority: firstPriority + SCRUB_CREDENTIALS.length + 1, replacement: '[ticket hidden]' });
  }
  // The value after a secret-shaped environment name (`env` or `declare -x` output), never a replacement already made.
  for (const match of text.matchAll(SECRET_ENV_VALUE)) {
    reserve?.();
    spans.push({ ...at(match.index + match[1].length, match.index + match[0].length), priority: firstPriority + SCRUB_CREDENTIALS.length, replacement: '[secret hidden]' });
  }
}

/** Hide credential-shaped text in or immediately after a replacement, as written or in its decoded and tidied readings. */
export function cleanCredentialReplacements(text: string, reserve?: () => void, edits?: Rewrite[], charge?: (work: number) => void, preview = false, members = false): string {
  const spans: ScrubSpan[] = [];
  const readings = credentialViews(text, preview ? charge : undefined);
  charge?.(text.length * readings.length);
  addCredentialSpans(text, spans, 0, reserve, charge, false, readings);
  if (members) addMemberShapeSpans(text, spans, 0, reserve, charge, readings);
  if (preview) for (const span of spans) span.replacement = FILE_REPLACEMENT;
  return replaceScrubSpans(text, spans, edits, reserve);
}

/**
 * Hides credential-shaped text in words anyone wrote: a log line or an error message, where the
 * letters amp_ also sit inside ordinary names such as timestamp_ms. Hides machine passes inside
 * words when their claims start with eyJ. Reads character references, plus string escapes and CSI for Slack app keys.
 * Caller ranges in the original text are merged with these matches and use [hidden]. Pass a marker to use it for every match.
 */
export function cleanExitCredentials(text: string, ranges: Iterable<readonly [number, number]> = [], marker?: string): string {
  const spans = credentialSpansWith(text, ranges);
  if (marker !== undefined) for (const span of spans) span.replacement = marker;
  return replaceScrubSpans(text, spans);
}

/** The spans cleanExitCredentials replaces: each credential match, and each caller range as [hidden]. */
export function credentialSpansWith(text: string, ranges: Iterable<readonly [number, number]>): ScrubSpan[] {
  const spans = exitCredentialSpans(text);
  for (const [start, end] of ranges) spans.push({ start, end, priority: -1, replacement: '[hidden]' });
  return spans;
}

/** Returns credential replacement spans in the original text. */
export function exitCredentialSpans(text: string, priority = 0): ScrubSpan[] {
  const spans: ScrubSpan[] = [];
  addCredentialSpans(text, spans, priority, undefined, undefined, true);
  return spans;
}

// Forms a member never sees, hidden by these patterns: a member key, an sk- key after _ or a colour code, an unsigned JWT
// and a machine pass.
const MEMBER_SHAPES = [
  new RegExp(MEMBER_KEY_SHAPES_SOURCE, 'g'),
  /(?:(?<![A-Za-z0-9])|(?<=\x1b\[[0-9;]*[A-Za-z]))sk-[A-Za-z0-9_-]{20,}/g,
  // The lookahead leaves the middle of a GitHub token to its own rule, so the dot after that token stays.
  /(?:(?<![A-Za-z0-9_-])|(?<=\x1b\[[0-9;]*[A-Za-z]))(?!(?<=gh[pousr]_[A-Za-z0-9_-]{8,}\.)eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{8,})eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
  /amp_(?:eyJ)[A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)?/g,
];

// The amp_ rule also reads file names such as amp_notes.md, so member output takes a machine pass from MEMBER_SHAPES only.
const PASS_RULE = SCRUB_CREDENTIALS.findIndex((rule) => rule.prefix === 'amp_');

/** Finds what one rule hides in a text, as spans of that text. */
export type Stage = (text: string) => ScrubSpan[];

/** stages replay a fixed screen: each reads what the one before it left. extra rules only add to what the stages hide. */
export type Screen = { stages: readonly Stage[]; extra: readonly Stage[] };

/** A hider that hands over its screen, so that a caller can add stages to it. */
export type ScreenedHide = ((text: string) => string) & { screen: () => Screen };

export const rangeSpans = (ranges: Iterable<readonly [number, number]>): ScrubSpan[] =>
  Array.from(ranges, ([start, end]) => ({ start, end, priority: 0, replacement: '[hidden]' }));

export const regexStage = (pattern: RegExp): Stage => (text) =>
  rangeSpans(Array.from(text.matchAll(pattern), (match) => [match.index, match.index + match[0].length] as const));

function memberShapeSpans(text: string): ScrubSpan[] {
  const spans = exitCredentialSpans(text).filter((span) => span.priority < SCRUB_CREDENTIALS.length && span.priority !== PASS_RULE);
  for (const span of spans) span.replacement = '[hidden]';
  // A push that spreads a large array overflows the call stack.
  for (const span of extraShapeSpans(text)) spans.push(span);
  return spans;
}

/** The spans of the shapes that only member output hid before: member keys, sk- keys after _ or a colour code, unsigned JWTs and machine passes. Replacement [hidden]. */
export function extraShapeSpans(text: string): ScrubSpan[] {
  const spans: ScrubSpan[] = [];
  for (const shape of MEMBER_SHAPES) for (const span of regexStage(shape)(text)) spans.push(span);
  return spans;
}

const MEMBER_STARTS = /ak_|ses_/g;

/**
 * Adds the spans of extraShapeSpans for the text and for each reading that addCredentialSpans reads, at written offsets.
 * They rank after every other credential rule, so a rule that names the shape keeps its replacement.
 */
export function addMemberShapeSpans(text: string, spans: ScrubSpan[], firstPriority: number, reserve?: () => void, charge?: (work: number) => void, readings?: readonly TextView[]): void {
  const raw: TextView = { text, starts: [], ends: [] };
  const coded: readonly TextView[] = readings ?? [...decodedViews(text), ...credentialViews(text).filter((view) => view.reference)];
  for (const view of [raw, ...coded]) {
    if (charge) for (const [word] of view.text.matchAll(/\S+/g)) for (const _start of word.matchAll(MEMBER_STARTS)) charge(word.length);
    for (const found of extraShapeSpans(view.text)) {
      reserve?.();
      const written = view === raw ? found : { ...found, start: view.starts[found.start], end: view.ends[found.end - 1] };
      spans.push({ ...written, priority: firstPriority + SCRUB_CREDENTIALS.length + 2 });
    }
  }
}

const ISSUED_LENGTH_KEYS = new RegExp(String.raw`[aA][gG][tT]_[0-9a-fA-F]{48}|ak_[0-9a-f]{48}|ses_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]`, 'g');

/**
 * Hides the credentials of issued lengths first, then the member shapes in the rest of the text.
 * A key of an exact length hides in place, so a credential joined right after it opens a word again.
 * It adds spans only: the other rules keep their original spans.
 */
function issuedLengthSpans(text: string): ScrubSpan[] {
  const spans: ScrubSpan[] = [];
  let rest = '';
  let at = 0;
  for (const match of text.matchAll(ISSUED_LENGTH_KEYS)) {
    spans.push({ start: match.index, end: match.index + match[0].length, priority: Number.MAX_SAFE_INTEGER, replacement: '[hidden]' });
    rest += text.slice(at, match.index) + ' '.repeat(match[0].length);
    at = match.index + match[0].length;
  }
  if (!spans.length) return spans;
  return [...spans, ...memberShapeSpans(rest + text.slice(at))];
}

/**
 * The one screen for member output in the SDK, the CLI and MCP. It hides member keys, machine passes, every other
 * SCRUB_CREDENTIALS shape and each match of each screen's stages and extra rules, in one replacement of text.
 * It leaves NAME_TOKEN= values and stream tickets unless a stage or an extra rule finds them.
 */
export function screenText(text: string, ...screens: Screen[]): string {
  // Security: the stages must run on the same texts as before, and every other rule may only add spans.
  const spans: ScrubSpan[] = [];
  for (const screen of screens) addScreenSpans(text, screen, spans);
  return replaceScrubSpans(text, spans);
}

function addScreenSpans(text: string, { stages, extra }: Screen, spans: ScrubSpan[]): void {
  const layers: Rewrite[][] = [];
  let shown = text;
  const written = (offset: number, end: boolean) => layers.reduceRight((at, edits) => rawOffset(edits, at, end), offset);
  const add = (found: ScrubSpan[], priority: (span: ScrubSpan) => number) => {
    for (const span of found) {
      // A removal never wins over a marker that covers the same text.
      spans.push({ start: written(span.start, false), end: written(span.end, true), priority: span.replacement ? priority(span) : Infinity, replacement: span.replacement });
    }
  };
  const addRules = () => {
    for (const rule of [memberShapeSpans, issuedLengthSpans, ...extra]) add(rule(shown), () => Number.MAX_SAFE_INTEGER);
  };
  addRules();
  for (const [rank, stage] of stages.entries()) {
    const found = stage(shown);
    if (!found.length) continue;
    add(found, (span) => (stages.length - rank) * 1000 + span.priority);
    const edits: Rewrite[] = [];
    shown = replaceScrubSpans(shown, found, edits);
    layers.push(edits);
  }
  if (layers.length) addRules();
}

export const screened = (screen: () => Screen): ScreenedHide => Object.assign((text: string) => screenText(text, screen()), { screen });

/** Hides matches of global patterns using the original written spans in each credential reading. */
export function scrubCredentialPatterns(text: string, patterns: readonly (readonly [RegExp, string])[]): string {
  if (!patterns.length) return text;
  const spans: ScrubSpan[] = [];
  for (const view of [{ text, starts: [], ends: [] }, ...credentialViews(text)]) {
    for (const [priority, [pattern, replacement]] of patterns.entries()) for (const match of view.text.matchAll(pattern)) {
      if (!match[0].length) continue;
      const start = match.index;
      const end = start + match[0].length;
      spans.push({ start: view.starts[start] ?? start, end: view.ends[end - 1] ?? end, priority, replacement });
    }
  }
  return replaceScrubSpans(text, spans);
}

export type Rewrite = { start: number; end: number; outputStart: number; outputEnd: number };

export function rawOffset(edits: readonly Rewrite[], offset: number, end: boolean): number {
  let low = 0;
  let high = edits.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (edits[mid].outputStart < offset) low = mid + 1;
    else high = mid;
  }
  if (!low) return offset;
  const edit = edits[low - 1];
  if (offset < edit.outputEnd) return end ? edit.end : edit.start;
  return offset - (edit.outputEnd - edit.end);
}

export function replaceScrubSpans(text: string, spans: ScrubSpan[], edits?: Rewrite[], reserve?: () => void): string {
  // Merge overlapping raw ranges before replacing anything, so no match can leave a fragment of another.
  spans.sort((a, b) => a.start - b.start);
  let cursor = 0;
  let output = '';
  for (let i = 0; i < spans.length; ) {
    const first = spans[i++];
    let end = first.end;
    let winner = first;
    while (i < spans.length && spans[i].start < end) {
      const next = spans[i++];
      end = Math.max(end, next.end);
      if (next.priority < winner.priority) winner = next;
    }
    output += text.slice(cursor, first.start);
    const outputStart = output.length;
    output += winner.replacement;
    if (edits) {
      reserve?.();
      edits.push({ start: first.start, end, outputStart, outputEnd: output.length });
    }
    cursor = end;
  }
  return output + text.slice(cursor);
}
