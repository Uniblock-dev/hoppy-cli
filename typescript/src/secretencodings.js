import { readHtmlReference } from './htmlreferences.js';
import { toBase64url } from './linekeys.js';

                                                                                            

const SIMPLE_ESCAPES                         = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', a: '\x07', 0: '\0', '"': '"', "'": "'", '\\': '\\', '/': '/' };
export const HEX = /^[0-9a-fA-F]+$/;
/** How many levels of string escapes decodedViews reads, and a reader that follows them a character at a time. */
export const DECODE_LEVELS = 4;
const STRING_ESCAPE_SOURCE = String.raw`\\(?:u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|x([0-9a-fA-F]{2})|(["'\\/nrtbfva0]))`;
const STRING_ESCAPE = new RegExp(STRING_ESCAPE_SOURCE, 'g');
export const CSI_PREFIX_SOURCE = String.raw`(?:\x1b\[|\x9b)[\x30-\x3f]*[\x20-\x2f]*`;
export const CSI = new RegExp(CSI_PREFIX_SOURCE + '[@-~]', 'g');

// text read one level of string escapes back, as JSON, Go and Python write them: a backslash before
// uXXXX, UXXXXXXXX, xXX or one of n r t b f v a 0 " ' \ / is read as the character it stands for, so
// an escaped backslash reads as one backslash; any other backslash is read as written. Each character
// of the result keeps the start and end of the text it came from. Null when nothing was decoded.
function decodeOnce(text        )                                                            {
  if (!text.includes('\\')) return null;
  let out = '';
  const starts           = [];
  const ends           = [];
  const put = (piece        , start        , end        ) => {
    for (const unit of piece.split('')) {
      out += unit;
      starts.push(start);
      ends.push(end);
    }
  };
  let at = 0;
  for (const match of text.matchAll(STRING_ESCAPE)) {
    const [written, narrow, wide, byte, simple] = match;
    const code = simple ? 0 : Number.parseInt(narrow ?? wide ?? byte, 16);
    if (code > 0x10ffff) continue;
    for (; at < match.index; at++) put(text[at], at, at + 1);
    at = match.index + written.length;
    put(simple ? SIMPLE_ESCAPES[simple] : String.fromCodePoint(code), match.index, at);
  }
  if (at === 0) return null;
  for (; at < text.length; at++) put(text[at], at, at + 1);
  return { text: out, starts, ends };
}

/**
 * The text read back one, two, up to DECODE_LEVELS levels of string escapes, each level's characters
 * keeping the start and end of the original text they came from, so a secret found at any level
 * hides the original text it was written as. Empty when text holds no escape. Linear in the text per level.
 */
export function decodedViews(text        )                                                       {
  const views                                                       = [];
  let current = { text, starts: []            , ends: []             };
  for (let level = 0; level < DECODE_LEVELS; level++) {
    const next = decodeOnce(current.text);
    if (!next) break;
    // Compose with the level above, so every view points into the original text.
    const starts = level === 0 ? next.starts : next.starts.map((s) => current.starts[s]);
    const ends = level === 0 ? next.ends : next.ends.map((e) => current.ends[e - 1]);
    current = { text: next.text, starts, ends };
    views.push(current);
  }
  return views;
}

function percentByte(text                   , at        )         {
  if (text[at] !== '%' || at + 2 >= text.length || !HEX.test(text[at + 1]) || !HEX.test(text[at + 2])) return -1;
  return Number.parseInt(text[at + 1] + text[at + 2], 16);
}

const utf8Width = (byte        )         =>
  byte < 0 ? 0 : byte < 0x80 ? 1 : byte >= 0xc2 && byte <= 0xdf ? 2 : byte >= 0xe0 && byte <= 0xef ? 3 : byte >= 0xf0 && byte <= 0xf4 ? 4 : 0;

function decodePercentBytes(raw        )                     {
  try { return decodeURIComponent(raw); } catch { /* Malformed UTF-8 stays written. */ }
}

function percentDecodedView(text        )                  {
  if (!text.includes('%')) return null;
  let out = '';
  const starts           = [];
  const ends           = [];
  let changed = false;
  for (let i = 0; i < text.length;) {
    const width = utf8Width(percentByte(text, i));
    let decoded                    ;
    if (width && i + 3 * width <= text.length) {
      let bytes = 1;
      while (bytes < width && percentByte(text, i + 3 * bytes) >= 0) bytes++;
      if (bytes === width) decoded = decodePercentBytes(text.slice(i, i + 3 * width));
    }
    const end = i + (decoded === undefined ? 1 : 3 * width);
    const piece = decoded ?? text[i];
    out += piece;
    for (let unit = 0; unit < piece.length; unit++) {
      starts.push(i);
      ends.push(end);
    }
    changed ||= decoded !== undefined;
    i = end;
  }
  return changed ? { text: out, starts, ends } : null;
}

// Each reduction shortens the stack, even when a percent sign opens another code.
export function layeredPercentView(text        )                  {
  if (!text.includes('%')) return null;
  const units           = [];
  const starts           = [];
  const ends           = [];
  let changed = false;
  for (let i = 0; i < text.length; i++) {
    units.push(text[i]);
    starts.push(i);
    ends.push(i + 1);
    while (units.length >= 3) {
      let at = units.length - 3;
      let byte = percentByte(units, at);
      if (byte < 0) break;
      let width = 1;
      while (byte >= 0x80 && byte <= 0xbf && width < 4) {
        at -= 3;
        byte = percentByte(units, at);
        width++;
      }
      if (utf8Width(byte) !== width) break;
      const decoded = width === 1 ? String.fromCharCode(byte) : decodePercentBytes(units.slice(at).join(''));
      if (decoded === undefined) break;
      const first = starts[at];
      units.length = starts.length = ends.length = at;
      for (const unit of decoded.split('')) {
        units.push(unit);
        starts.push(first);
        ends.push(i + 1);
      }
      changed = true;
    }
  }
  return changed ? { text: units.join(''), starts, ends } : null;
}

const INVISIBLE_REFERENCE = /[\u00ad\u034f\u061c\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufe00-\ufe0f\ufeff\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu;

function referenceDecodedViews(text        )             {
  let out = '';
  const starts           = [];
  const ends           = [];
  let at = 0;
  const invisible                     = [];
  const copy = (end        ) => {
    out += text.slice(at, end);
    for (; at < end; at++) {
      starts.push(at);
      ends.push(at + 1);
    }
  };
  for (let amp = text.indexOf('&'); amp !== -1; amp = text.indexOf('&', amp + 1)) {
    const reference = readHtmlReference(text, amp);
    if (!reference) continue;
    copy(amp);
    const [decoded, end] = reference;
    for (const match of decoded.matchAll(INVISIBLE_REFERENCE))
      invisible.push([out.length + match.index, out.length + match.index + match[0].length]);
    out += decoded;
    for (let i = 0; i < decoded.length; i++) {
      starts.push(amp);
      ends.push(end);
    }
    at = end;
  }
  if (at === 0) return [];
  copy(text.length);
  const exact = { text: out, starts, ends };
  if (!invisible.length) return [exact];

  const visible           = { text: '', starts: [], ends: [] };
  let from = 0;
  for (const [start, end] of [...invisible, [out.length, out.length]]) {
    visible.text += out.slice(from, start);
    for (; from < start; from++) {
      visible.starts.push(starts[from]);
      visible.ends.push(ends[from]);
    }
    from = end;
  }
  return [exact, visible];
}

const sameReading = (a          , b                 ) => a.text === b?.text &&
  a.starts.every((start, i) => start === b.starts[i] && a.ends[i] === b.ends[i]);

/** Percent, string escape and character reference readings, with each character mapped to its written span. */
export function credentialViews(text        , charge                         )             {
                                                                         
  const views             = [];
  let frontier            = [{ view: { text, starts: [], ends: [] }, oneLayer: true, layered: true }];
  for (let level = 0; level < DECODE_LEVELS && frontier.length; level++) {
    const next            = [];
    for (const { view: parent, oneLayer, layered } of frontier) {
      const add = (decoded                 , oneLayer         , layered         , reference = parent.reference) => {
        if (!decoded) return;
        const view = parent.starts.length
          ? { text: decoded.text, starts: decoded.starts.map((at) => parent.starts[at]), ends: decoded.ends.map((at) => parent.ends[at - 1]) }
          : decoded;
        if (reference) view.reference = true;
        views.push(view);
        next.push({ view, oneLayer, layered });
      };
      if (parent.text.includes('%')) charge?.(parent.text.length * (Number(oneLayer) + 2 * Number(layered)));
      if (parent.text.includes('\\')) charge?.(2 * parent.text.length);
      const single = oneLayer ? percentDecodedView(parent.text) : null;
      const full = layered ? layeredPercentView(parent.text) : null;
      // A decoded percent can take the first letters of a match in the one-layer reading.
      if (single && sameReading(single, full))
        add(single, true, true);
      else {
        add(single, true, false);
        add(full, false, true);
      }
      add(decodeOnce(parent.text), oneLayer, layered);
      if (!parent.reference && parent.text.includes('&')) {
        charge?.(2 * parent.text.length);
        for (const reference of referenceDecodedViews(parent.text)) add(reference, oneLayer, layered, true);
      }
    }
    frontier = next;
  }
  return views;
}

/** What the canonical view takes out, one code point at a time: whitespace, backslashes, quotes and characters that draw nothing (Default_Ignorable_Code_Point and format characters), which a shell or a writer adds around a value without changing it. */
export const CANONICAL_DROP = /[\s\\"'`\p{Default_Ignorable_Code_Point}\p{Cf}]/u;
export const CANONICAL_MARKS = /[\\"'`\p{Default_Ignorable_Code_Point}\p{Cf}]/u;
/** The emphasis and strike marks a page takes out as it draws Markdown; CANONICAL_DROP already takes out code marks and escape backslashes. */
export const DRAWN_MARKS = /[*_~]/;
/** A first half of a surrogate pair with its second half not read. */
export const OPEN_SURROGATE = /^[\ud800-\udbff]$/;

/**
 * One level of decodeOnce read a character at a time. pending is the escape begun at this level and
 * not yet finished: empty, a backslash, or a backslash, u, U or x and fewer hex digits than it takes.
 * Answers what the level reads out and what stays pending: an escape that cannot be finished reads
 * as written, and the character that ended it is read afresh, as decodeOnce does.
 */
export function readEscape(pending        , ch        )                                 {
  if (!pending) return ch === '\\' ? ['', '\\'] : [ch, ''];
  if (pending.length === 1) {
    if (ch === 'u' || ch === 'U' || ch === 'x') return ['', pending + ch];
    return ch in SIMPLE_ESCAPES ? [SIMPLE_ESCAPES[ch], ''] : [pending + ch, ''];
  }
  const wide = pending[1] === 'u' ? 4 : pending[1] === 'U' ? 8 : 2;
  if (HEX.test(ch)) {
    const digits = pending.slice(2) + ch;
    if (digits.length < wide) return ['', pending + ch];
    const code = Number.parseInt(digits, 16);
    return code <= 0x10ffff ? [String.fromCodePoint(code), ''] : [pending + ch, ''];
  }
  const [out, next] = readEscape('', ch);
  return [pending + out, next];
}

/** Whether pending is an escape readEscape could still be waiting on. */
export function pendingEscape(pending        )          {
  if (pending === '' || pending === '\\') return true;
  const wide = pending[1] === 'u' ? 4 : pending[1] === 'U' ? 8 : pending[1] === 'x' ? 2 : 0;
  return pending[0] === '\\' && wide > 0 && pending.length - 2 < wide && (pending.length === 2 || HEX.test(pending.slice(2)));
}

/**
 * text read back through every level of string escapes (decodedViews), then with whitespace,
 * backslashes and quotes taken out, each character keeping the start and end of the original text it
 * came from. A secret written shell-escaped (printf %q), quoted in pieces, or broken at any space
 * reads the same here as its own value read this way. Linear in the text per decode level.
 */
export function canonicalView(text        )                                                     {
  return tidyView(decodedViews(text).at(-1) ?? { text });
}

export function tidyView(view                                                      , drop         = CANONICAL_DROP)           {
  let out = '';
  const starts           = [];
  const ends           = [];
  for (let i = 0; i < view.text.length;) {
    // Not codePointAt: Node 24 compiles this loop wrongly with it after a few calls, and a value is then shown.
    const pair = (view.text.charCodeAt(i) & 0xfc00) === 0xd800 && (view.text.charCodeAt(i + 1) & 0xfc00) === 0xdc00;
    const end = i + (pair ? 2 : 1);
    const point = view.text.slice(i, end);
    if (drop.test(point)) {
      i = end;
      continue;
    }
    for (; i < end; i++) {
      out += view.text[i];
      starts.push(view.starts?.[i] ?? i);
      ends.push(view.ends?.[i] ?? i + 1);
    }
  }
  return { text: out, starts, ends };
}

const LINK_SYNTAX = /\]\s*[(\[]|\]:/;
const LINK_SKIP = new RegExp(`[\\[\\]!]|${DRAWN_MARKS.source}|${CANONICAL_DROP.source}`, 'u');
/** In a pattern of linkFinder, one hex digit. */
export const HEX_DIGIT = '\uffff';

/** Whether the text holds `](`, `][`, `]` with blanks and `[`, or `]:`. A page can take brackets out only of such a text. */
export const hasLinkSyntax = (text        )          => LINK_SYNTAX.test(text);

/** The scan steps of one linkFinder call: this many for each character of the text, plus LINK_STEPS_BASE. */
const LINK_STEPS_PER_CHARACTER = 64;
const LINK_STEPS_BASE = 1_000_000;

/** The trie nodes that a scan has reached, each with the earliest start of a match that reaches it. */
class Reached {
           nodes            ;
           from            ;
  count = 0;
  constructor(size        ) {
    this.nodes = new Int32Array(size);
    this.from = new Int32Array(size).fill(-1);
  }
  add(node        , from        )       {
    const had = this.from[node];
    if (had === -1) this.nodes[this.count++] = node;
    if (had === -1 || from < had) this.from[node] = from;
  }
  addAll(other         )         {
    for (let k = 0; k < other.count; k++) this.add(other.nodes[k], other.from[other.nodes[k]]);
    return other.count;
  }
  clear()       {
    while (this.count) this.from[this.nodes[--this.count]] = -1;
  }
}

/**
 * A finder of the patterns in a text as a page can draw it, with link syntax taken out. It does not
 * decide what a renderer reads as a link. Between two characters of a pattern the text can hold
 * `[`, `]`, `!`, the drawn marks and what CANONICAL_DROP matches. It can also hold anything from
 * `](` to a later `)`, and from `][` to a later `]`. The finder reads each of these both as taken
 * out and as written. A blank line ends an address and a label. hit gets each match whose written
 * text holds a `[` or a `]`: its start, its excluded end and the index of its pattern.
 *
 * A step is one state that a character advances or copies. Text that knows only the alphabet of the
 * patterns can make each character cost a step for almost every character of the patterns. So a call
 * has a budget of LINK_STEPS_PER_CHARACTER steps for each character of the text, plus
 * LINK_STEPS_BASE. It returns the steps left. Below zero, the scan stopped early: the hits are not
 * complete, and the caller must hide the whole text. The time of the scan is linear in the text.
 */
export function linkFinder(patterns                   )                                                                                     {
  let trie                                                             ;
  const build = () => {
    const next = [new Map                ()];
    const ends = [-1];
    patterns.forEach((pattern, index) => {
      let node = 0;
      for (const unit of pattern.split('')) {
        let child = next[node].get(unit);
        if (child === undefined) {
          child = next.push(new Map()) - 1;
          ends.push(-1);
          next[node].set(unit, child);
        }
        node = child;
      }
      ends[node] = index;
    });
    return { next, ends };
  };
  return (text, hit) => {
    const { next, ends } = trie ??= build();
    let live = new Reached(next.length);
    let coming = new Reached(next.length);
    const address = new Reached(next.length);
    const label = new Reached(next.length);
    let bracket = -1;
    let blankSoFar = false;
    let at = 0;
    let left = LINK_STEPS_BASE + LINK_STEPS_PER_CHARACTER * text.length;
    const reach = (node                    , from        ) => {
      if (node === undefined) return;
      if (ends[node] !== -1 && bracket >= from) hit(from, at + 1, ends[node]);
      if (next[node].size) coming.add(node, from);
    };
    for (; at < text.length && left >= 0; at++) {
      const unit = text[at];
      if (unit === '[' || unit === ']') bracket = at;
      if (live.count) {
        const code = text.charCodeAt(at);
        const skipped = LINK_SKIP.test((code & 0xf800) !== 0xd800 ? unit : text.slice(code < 0xdc00 ? at : at - 1, code < 0xdc00 ? at + 2 : at + 1));
        const hex = HEX.test(unit);
        left -= live.count;
        for (let k = 0; k < live.count; k++) {
          const node = live.nodes[k];
          const from = live.from[node];
          if (skipped) coming.add(node, from);
          reach(next[node].get(unit), from);
          if (hex) reach(next[node].get(HEX_DIGIT), from);
        }
      }
      reach(next[0].get(unit), at);
      live.clear();
      [live, coming] = [coming, live];
      if (unit === ')') left -= live.addAll(address);
      else if (unit === ']') {
        left -= live.addAll(label);
        if (text[at + 1] === '(') left -= address.addAll(live);
        else if (text[at + 1] === '[') left -= label.addAll(live);
      }
      if (unit === '\n') {
        if (blankSoFar) {
          address.clear();
          label.clear();
        }
        blankSoFar = true;
      } else if (unit !== ' ' && unit !== '\t' && unit !== '\r') blankSoFar = false;
    }
    return left;
  };
}

const utf8 = new TextEncoder();
/** Each byte as two lower-case hex digits. */
export const hexPairs = (bytes            )           => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
/** base64url text in the standard alphabet; padding stays as written. */
export const standardBase64 = (url        )         => url.replaceAll('-', '+').replaceAll('_', '/');

/** The bytes in base64url, base64url padded, base64 and base64 padded, in that order. */
export function base64Forms(bytes            )           {
  const url = toBase64url(bytes);
  const padded = url + '='.repeat((4 - url.length % 4) % 4);
  return [url, padded, standardBase64(url), standardBase64(padded)];
}

/** The base64url characters that hold only the bytes when they start at byte offset 0 to 2 of a run; the two edge characters can hold other bits. */
export function base64Core(bytes            , offset        )         {
  const entry = new Uint8Array(bytes.length + offset);
  entry.set(bytes, offset);
  return toBase64url(entry).slice(Math.ceil(offset * 8 / 6), Math.floor(entry.length * 8 / 6));
}

/** The value as written, then in base64, base64url (both unpadded) and hex, each once. */
export function secretSpellings(value        )           {
  const bytes = utf8.encode(value);
  const url = toBase64url(bytes);
  return [...new Set([value, standardBase64(url), url, hexPairs(bytes).join('')])];
}

/** secretSpellings plus the base64 cores a value leaves at byte offsets 0 to 2 in both alphabets, the URI component and the percent bytes. */
export function rowSpellings(value        )           {
  const bytes = utf8.encode(value);
  const aligned = [0, 1, 2].map((offset) => base64Core(bytes, offset)).flatMap((core) => [core, standardBase64(core)]);
  return [...new Set([...secretSpellings(value), ...aligned, encodeURIComponent(value), hexPairs(bytes).map((pair) => '%' + pair).join('')])];
}

/** The bytes a run of hex digits spells when read from the given character offset; a trailing odd digit is dropped. */
export function hexRunBytes(run        , offset        )             {
  return Uint8Array.from(run.slice(offset).match(/../g) ?? [], (byte) => Number.parseInt(byte, 16));
}

/** What a base64 or base64url run decodes to, as a binary string, read from each of the first four character offsets. */
export function* base64RunReads(run        )                    {
  const standard = standardBase64(run);
  for (let offset = 0; offset < 4; offset++) {
    let piece = standard.slice(offset);
    if (piece.length % 4 === 1) piece = piece.slice(0, -1);
    if (piece) yield atob(piece);
  }
}
