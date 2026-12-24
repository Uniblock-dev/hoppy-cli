import { stripTerminalControls } from './hidden.js';

const BOLD = '\x1b[1m';
const BOLD_OFF = '\x1b[22m';
const DIM = '\x1b[2m';
const CODE = '\x1b[36m';
const CODE_OFF = '\x1b[39m';
const RESET = '\x1b[0m';

const FENCE = /^\s*(`{3,}|~{3,})/;
const EMPTY_NUMBERED_ITEM = /^ {0,3}\d{1,9}[.)][ \t]*\r?$/;
const TABLE_RULE = /^\|(?:\s*:?-+:?\s*\|)+$/;
const COLUMN_GAP = '  ';
const MIN_COLUMN = 6;

export class Markdown {
           #width        ;
  #buf = '';
  #fence                  = null;
  #fenceMark = '';
  #table                                              = null;
  #lineStart = true;
  #col = 0;
  #indent = 0;
  #heading = false;
  #bold = false;
  #code = 0;
  #word = '';
  #plain = '';
  #wordLen = 0;
  #spaces = '';
  #cont = false;
           #hide                          ;
           #fences         ;
           #cellWidth                          ;

  /** With `fences` false a code block is drawn indented and dim, without its fence lines. */
  constructor(width        , hide                           = (text) => text, fences = true, cellWidth = terminalWidth) {
    this.#width = Math.max(20, width);
    this.#hide = hide;
    this.#fences = fences;
    this.#cellWidth = cellWidth;
  }

  /** Resets layout after an unrelated terminal line, such as a tool update. */
  newLine() {
    this.#col = 0;
  }

  /** Returns the part of an incoming reply that is ready to display. */
  push(text        )         {
    this.#buf += text;
    return this.#drain(false);
  }

  /** Displays the pending word once the caller knows it is complete. */
  flush()         {
    if (this.#fence || this.#lineStart) return '';
    const s = this.#flushWord();
    if (s) this.#cont = true;
    return s;
  }

  /** Flushes the remaining reply, including any open code block, and closes styles. */
  end()         {
    let s = this.#drain(true);
    if (this.#fence) s += this.#showFence(null);
    if (this.#table) s += this.#showTable();
    s += this.#flushWord() + this.#closeStyles();
    this.#lineStart = true;
    this.#indent = 0;
    this.#spaces = '';
    return s;
  }

  #drain(final         )         {
    let out = '';
    while (this.#buf) {
      if (this.#fence) {
        const nl = this.#buf.indexOf('\n');
        if (nl < 0 && !final) break;
        const line = nl < 0 ? this.#buf : this.#buf.slice(0, nl);
        this.#buf = nl < 0 ? '' : this.#buf.slice(nl + 1);
        const close = line.trim();
        if (close.length >= this.#fenceMark.length && close === close[0].repeat(close.length) && close.startsWith(this.#fenceMark)) out += this.#showFence(line);
        else this.#fence.push(line);
        continue;
      }
      if (this.#lineStart) {
        const nl = this.#buf.indexOf('\n');
        const head = nl < 0 ? this.#buf : this.#buf.slice(0, nl);
        if (head.trimStart().startsWith('|')) {
          if (nl < 0 && !final) break;
          if (this.#table) {
            const row = tableRow(head);
            if (row) {
              this.#table.rows.push(row);
              this.#buf = nl < 0 ? '' : this.#buf.slice(nl + 1);
              continue;
            }
          } else if (nl >= 0 && head.trimEnd().endsWith('|')) {
            const next = this.#buf.indexOf('\n', nl + 1);
            if (next < 0 && !final) break;
            const separator = this.#buf.slice(nl + 1, next < 0 ? undefined : next).trim();
            if (TABLE_RULE.test(separator)) {
              const rule = separator.slice(1, -1).split('|').map((cell) => cell.trim());
              const header = tableRow(head);
              if (header?.length === rule.length) {
                this.#table = { rows: [header], rule };
                this.#buf = next < 0 ? '' : this.#buf.slice(next + 1);
                continue;
              }
            }
          }
        }
        if (this.#table) {
          if (nl < 0 && !final && !head.trim()) break;
          out += this.#showTable();
          continue;
        }
        if (nl < 0 && !final && !lineStartReady(head)) break;
        if (EMPTY_NUMBERED_ITEM.test(head)) {
          this.#buf = nl < 0 ? '' : this.#buf.slice(nl + 1);
          continue;
        }
        const fence = FENCE.exec(head);
        if (fence) {
          this.#fence = [head];
          this.#fenceMark = fence[1];
          this.#buf = nl < 0 ? '' : this.#buf.slice(nl + 1);
          continue;
        }
        out += this.#startLine(head, nl >= 0);
        continue;
      }
      const c = this.#buf[0];
      if (c === '\n') {
        out += this.#flushWord() + this.#closeStyles() + '\n';
        this.#buf = this.#buf.slice(1);
        this.#lineStart = true;
        this.#col = 0;
        this.#indent = 0;
        this.#spaces = '';
        this.#cont = false;
        continue;
      }
      if (c === '`') {
        const run = /^`+/.exec(this.#buf) [0];
        if (run.length === this.#buf.length && !final) break;
        this.#buf = this.#buf.slice(run.length);
        if (!this.#code) {
          this.#code = run.length;
          this.#word += CODE;
        } else if (run.length === this.#code) {
          this.#code = 0;
          this.#word += CODE_OFF;
        } else this.#add(run);
        continue;
      }
      if (c === '*' && !this.#code) {
        if (this.#buf === '*' && !final) break;
        if (this.#buf.startsWith('**')) {
          this.#buf = this.#buf.slice(2);
          this.#bold = !this.#bold;
          this.#word += this.#bold ? BOLD : BOLD_OFF + (this.#heading ? BOLD : '');
          continue;
        }
      }
      if ((c === ' ' || c === '\t') && !this.#code) {
        out += this.#flushWord();
        this.#spaces += c;
        this.#buf = this.#buf.slice(1);
        continue;
      }
      this.#add(c);
      this.#buf = this.#buf.slice(1);
    }
    if (final) out += this.#flushWord();
    return out;
  }

  #add(text        ) {
    this.#word += text;
    this.#plain += text;
    this.#wordLen += text.length;
  }

  #startLine(head        , whole         )         {
    this.#lineStart = false;
    this.#col = 0;
    let m                        ;
    if (whole && /^\s*([-*_])(\s*\1){2,}\s*$/.test(head)) {
      this.#buf = this.#buf.slice(head.length);
      this.#lineStart = true;
      this.#buf = this.#buf.startsWith('\n') ? this.#buf.slice(1) : this.#buf;
      return `${DIM}${'─'.repeat(Math.min(this.#width, 40))}${RESET}\n`;
    }
    if ((m = /^#{1,6}[ \t]+/.exec(head))) {
      this.#buf = this.#buf.slice(m[0].length);
      this.#heading = true;
      this.#indent = 0;
      return BOLD;
    }
    if ((m = /^([ \t]*)[-*+][ \t]+/.exec(head))) {
      this.#buf = this.#buf.slice(m[0].length);
      const mark = `${m[1]}• `;
      this.#indent = this.#col = mark.length;
      return `${m[1]}${DIM}•${RESET} `;
    }
    if ((m = /^([ \t]*)(\d+[.)])[ \t]+/.exec(head))) {
      this.#buf = this.#buf.slice(m[0].length);
      this.#indent = this.#col = m[0].length;
      return m[0];
    }
    if ((m = /^>[ \t]?/.exec(head))) {
      this.#buf = this.#buf.slice(m[0].length);
      this.#indent = this.#col = 2;
      return `${DIM}│${RESET} `;
    }
    const lead = /^[ \t]*/.exec(head) [0];
    this.#indent = lead.length;
    return '';
  }

  #flushWord()         {
    if (!this.#word) return '';
    let s = '';
    const glued = this.#cont && !this.#spaces;
    this.#cont = false;
    if (this.#wordLen && !glued && this.#col > this.#indent && this.#col + this.#spaces.length + this.#wordLen > this.#width) {
      s = `\n${' '.repeat(this.#indent)}`;
      this.#col = this.#indent;
    } else {
      s = this.#spaces;
      this.#col += this.#spaces.length;
    }
    // Stripping Markdown syntax can uncover a credential.
    const hidden = this.#hide(this.#plain);
    if (hidden !== this.#plain) s += `${CODE_OFF}${BOLD_OFF}${hidden}${this.#code ? CODE : ''}${this.#bold || this.#heading ? BOLD : ''}`;
    else s += this.#word;
    this.#col += this.#wordLen;
    this.#word = '';
    this.#plain = '';
    this.#wordLen = 0;
    this.#spaces = '';
    return s;
  }

  #closeStyles()         {
    let s = '';
    if (this.#code) s += CODE_OFF;
    if (this.#bold || this.#heading) s += BOLD_OFF;
    this.#code = 0;
    this.#bold = false;
    this.#heading = false;
    return s;
  }

  #showTable()         {
    const { rows, rule } = this.#table ;
    this.#table = null;
    const measure = this.#cellWidth;
    const clean = (text        ) => stripTerminalControls(this.#hide(text));
    const widths = rule.map(() => 1);
    const cells = rows.map((row) => rule.map((_, column) => {
      const plain = stripTerminalControls(row[column] ?? '');
      const text = clean(plain).replace(/\t/g, ' ').trim();
      widths[column] = Math.max(widths[column], measure(text));
      return text;
    }));

    let room = this.#width - COLUMN_GAP.length * (widths.length - 1);
    if (room < MIN_COLUMN * widths.length) {
      const [header, ...body] = cells;
      const wrap = (text        ) => wrapCell(text, this.#width, measure).map(clean).join('\n');
      if (!body.length) return `${BOLD}${wrap(header.join(COLUMN_GAP))}${BOLD_OFF}\n`;
      return body.map((row) => row.map((text, i) => wrap(`${header[i]}: ${text}`.trimEnd())).join('\n')).join('\n\n') + '\n';
    }

    const shortestFirst = widths.map((_, i) => i).sort((a, b) => widths[a] - widths[b]);
    shortestFirst.forEach((column, i) => {
      widths[column] = Math.min(widths[column], Math.floor(room / (widths.length - i)));
      room -= widths[column];
    });
    const lineWidth = this.#width - room;
    return cells.map((row, i) => {
      const wrapped = row.map((text, column) => wrapCell(text, widths[column], measure));
      const height = wrapped.reduce((max, lines) => Math.max(max, lines.length), 1);
      const lines = Array.from({ length: height }, (_, line) => wrapped.map((lines, column) => {
        const text = lines[line] ?? '';
        const spare = widths[column] - measure(text);
        let left = 0;
        if (rule[column].endsWith(':')) left = rule[column].startsWith(':') ? Math.floor(spare / 2) : spare;
        return ' '.repeat(left) + text + ' '.repeat(spare - left);
      }).join(COLUMN_GAP).trimEnd()).map(clean);
      if (i === 0) return lines.map((line) => `${BOLD}${line}${BOLD_OFF}\n`).join('') + `${DIM}${'─'.repeat(lineWidth)}${RESET}\n`;
      return lines.join('\n') + '\n';
    }).join('');
  }

  // Preserve code contents for copy and paste.
  #showFence(closing               )         {
    const [open, ...lines] = this.#fence ;
    this.#fence = null;
    this.#lineStart = true;
    this.#col = 0;
    if (!this.#fences) return lines.map((l) => `  ${DIM}${l}${RESET}\n`).join('');
    let s = `${DIM}${open}${RESET}\n`;
    for (const l of lines) s += `${l}\n`;
    if (closing !== null) s += `${DIM}${closing}${RESET}\n`;
    return s;
  }
}

function tableRow(head        )                  {
  const line = head.trim();
  if (line.length < 2 || !line.endsWith('|')) return null;
  const tokens = Array.from(line.matchAll(/\\+|`+|\*\*|\|/g));
  const lastTick = new Map                ();
  for (const token of tokens) if (token[0].startsWith('`')) lastTick.set(token[0], token.index);
  const cells = [];
  let start = 1;
  let cell = '';
  let code = '';
  let escapeNext = false;
  for (const { 0: mark, index } of tokens.slice(1)) {
    cell += line.slice(start, index);
    start = index + mark.length;
    if (escapeNext) {
      cell += mark;
      escapeNext = false;
    } else if (mark === '|' && !code) {
      cells.push(cell);
      if (start === line.length) return cells;
      cell = '';
    } else if (mark.startsWith('\\')) {
      const next = line[start];
      escapeNext = mark.length % 2 === 1 && (next === '|' || (!code && next === '`'));
      const length = code ? mark.length - Number(escapeNext) : Math.ceil(mark.length / 2) - Number(escapeNext);
      cell += '\\'.repeat(length);
    } else if (mark === code) {
      code = '';
    } else if (!code && mark.startsWith('`') && lastTick.get(mark)  > index) {
      code = mark;
    } else if (mark !== '**' || code) {
      cell += mark;
    }
  }
  return null;
}

function wrapCell(text        , limit        , measure                          )           {
  if (measure(text) <= limit) return [text];
  const lines = [];
  let line = '';
  for (const word of text.split(/ +/)) {
    if (line && measure(`${line} ${word}`) > limit) {
      lines.push(line);
      line = '';
    }
    if (measure(word) <= limit) {
      line = line ? `${line} ${word}` : word;
      continue;
    }
    let width = 0;
    for (const char of word) {
      const next = measure(char);
      if (line && width + next > limit) {
        lines.push(line);
        line = '';
        width = 0;
      }
      line += char;
      width += next;
    }
  }
  return [...lines, line];
}

const WIDE = /[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{1b000}-\u{1b2ff}\u{20000}-\u{3fffd}\p{Emoji_Presentation}]/u;

function terminalWidth(text        )         {
  let width = 0;
  for (const char of text) {
    if (!/[\p{Mn}\p{Me}\p{Cf}]/u.test(char)) width += WIDE.test(char) ? 2 : 1;
  }
  return width;
}

function lineStartReady(head        )          {
  const t = head.trimStart();
  if (!t) return false;
  if (/^(```|~~~)/.test(t) || /^[`~]{1,2}$/.test(t)) return false;
  if (/^[-*_\s]+$/.test(t)) return false;
  if (EMPTY_NUMBERED_ITEM.test(head)) return false;
  if (!/^[#\-*+>_0-9]/.test(t)) return true;
  return /\s/.test(t) || t.length >= 16;
}
