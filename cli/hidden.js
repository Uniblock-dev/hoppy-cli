import { hideMemberKeys,                    } from '../typescript/src/index.js';
import { CUSTOMER_TOKEN_SHAPE, CUSTOMER_TOKENS, configuredCredentialSpans } from '../typescript/src/stream.js';
import { memberKeyStage, rangeSpans, regexStage, screenText,                   } from '../typescript/src/wire.js';

export { CUSTOMER_TOKEN_SHAPE, hideMemberKeys };

/** The screen for the CLI's member output: the configured key, the run's secrets, member keys and customer tokens. */
export function memberScreen(key        , unsaid                    = []) {
  const configured = (text        ) => rangeSpans(configuredCredentialSpans(text, key, true));
  const secrets = unsaid.filter(Boolean).map((value) => (text        ) => {
    const ranges                     = [];
    for (let at = text.indexOf(value); at >= 0; at = text.indexOf(value, at + value.length)) ranges.push([at, at + value.length]);
    return rangeSpans(ranges);
  });
  const customers = regexStage(CUSTOMER_TOKENS);
  return { stages: [configured, ...secrets, memberKeyStage, customers], extra: [configured, ...secrets, customers] };
}

/** Hides the member's keys, customer tokens and text that matches issued key formats. */
export function hideMemberOutput(text        , key        , unsaid                    = [])         {
  return screenText(text, memberScreen(key, unsaid));
}

export const TERMINAL_CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

/** A screen stage that removes each match, for a later stage to read what is left. */
export const removalStage = (pattern        ) => {
  const found = regexStage(pattern);
  return (text        ) => found(text).map((span) => ({ ...span, replacement: '' }));
};

/** Strip individual control bytes so split escape sequences cannot reach the terminal. */
export const stripTerminalControls = (text        ) => text.replace(TERMINAL_CONTROLS, '');

// A terminal draws nothing for these, so a key split by one would read whole on the screen.
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;

/** Text from outside as it may be shown: keys and the pass hidden, control, escape and bidi characters gone. */
export const cleaner = (hide                          ) => (text        ) => {
  const plain = text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[\p{Bidi_Control}\u2028\u2029]/gu, '');
  const joined = plain.replace(IGNORABLE, '');
  const split = hide(joined) !== joined;
  const screen = (hide                         ).screen?.();
  if (!screen) return hide(stripTerminalControls(hide(split ? joined : plain)));
  const twice = [...screen.stages, removalStage(TERMINAL_CONTROLS), ...screen.stages];
  return stripTerminalControls(screenText(plain, { ...screen, stages: twice },
    ...(split ? [{ ...screen, stages: [removalStage(IGNORABLE), ...twice] }] : [])));
};

/** Keeps saved offsets only when the output scrub leaves their text intact. */
export function layoutAfterScrub({ layout, response }                                            , hide                          ) {
  if (layout && (response === null || hide(response) !== response)) return null;
  return layout;
}

/**
 * Redacts strings and field names in a plain JSON value.
 * Normalize first so toJSON and omitted fields cannot change what gets redacted.
 * Redact before final serialization because escaped newlines can hide key boundaries.
 */
export function hiddenValue(value         , hide                          )          {
  const text = JSON.stringify(value);
  return text === undefined ? null : hideStrings(JSON.parse(text), hide);
}

function hideStrings(value         , hide                          )          {
  if (typeof value === 'string') return hide(value);
  if (Array.isArray(value)) return value.map((item) => hideStrings(item, hide));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [hide(key), hideStrings(item, hide)]));
  return value;
}

export const MCP_SHORT_REPLY_BYTES = 8 * 1024;

export function mcpResult(text        , value                         , isError         , hide                           = (text) => text) {
  // Scrub values and field names before JSON escapes can hide credential boundaries.
  const structuredContent = hiddenValue(value, hide)                           ;
  return {
    content: [
      { type: 'text', text: hide(text ?? '') },
      { type: 'text', text: JSON.stringify(structuredContent) },
    ],
    structuredContent,
    isError,
  };
}
