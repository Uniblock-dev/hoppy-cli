export const bossId = (v         )              => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(v);

                                         

export function proposalObject(value         )                                   {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function hasShape(value         , fields                       , optional                        = {})          {
  return proposalObject(value)
    && Object.entries(fields).every(([key, check]) => Object.hasOwn(value, key) && check(value[key]))
    && Object.keys(value).every(key => Object.hasOwn(fields, key) || Object.hasOwn(optional, key) && optional[key](value[key]));
}

export const stringValue = (value         )                  => typeof value === 'string';
export const nonempty = (value         ) => stringValue(value) && value.length > 0;
export const whole = (value         ) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
export const hashValue = (value         ) => stringValue(value) && /^[0-9a-f]{64}$/.test(value) && value.length === 64;
export const oneOf = (...choices                   )        => value => stringValue(value) && choices.includes(value);
export const nullable = (check       )        => value => value === null || check(value);
export const arrayOf = (check       )        => value => Array.isArray(value) && Array.from(value).every(check);
