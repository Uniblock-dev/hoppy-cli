export const bossId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(v);

type Check = (value: unknown) => boolean;

export function proposalObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function hasShape(value: unknown, fields: Record<string, Check>, optional: Record<string, Check> = {}): boolean {
  return proposalObject(value)
    && Object.entries(fields).every(([key, check]) => Object.hasOwn(value, key) && check(value[key]))
    && Object.keys(value).every(key => Object.hasOwn(fields, key) || Object.hasOwn(optional, key) && optional[key](value[key]));
}

export const stringValue = (value: unknown): value is string => typeof value === 'string';
export const nonempty = (value: unknown) => stringValue(value) && value.length > 0;
export const whole = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
export const hashValue = (value: unknown) => stringValue(value) && /^[0-9a-f]{64}$/.test(value) && value.length === 64;
export const oneOf = (...choices: readonly string[]): Check => value => stringValue(value) && choices.includes(value);
export const nullable = (check: Check): Check => value => value === null || check(value);
export const arrayOf = (check: Check): Check => value => Array.isArray(value) && Array.from(value).every(check);
