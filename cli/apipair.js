                                                  
                                                                                                                                   
                                                                                                                  
                            
                    
                 
               
              
                  
                                            
                                  
                                                  
                                                                                  
                                                                 
                                                        
                   
  

const FOUND_MAX = 8;

const words = (text        ) => text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase()
  .split(/[^a-z0-9]+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));

/** Ranks operations by BM25 across id, summary, tag and path. Ties sort by id. */
export function findOperations(index                , query        , tag         )                 {
  const named = index.find((op) => op.operation === query.trim());
  if (named) return [named];
  const pool = index.filter((op) => !op.dedicated && (!tag || op.tag.toLowerCase() === tag.toLowerCase()));
  const wanted = [...new Set(words(query))];
  if (!wanted.length) return pool.slice(0, FOUND_MAX);
  const docs = pool.map((op) => words(`${op.operation} ${op.summary} ${op.tag} ${op.path.replace(/\{[^}]*\}/g, ' ')}`));
  const averageLength = docs.reduce((n, d) => n + d.length, 0) / (docs.length || 1);
  const scores = docs.map((doc) => wanted.reduce((score, word) => {
    const count = doc.filter((w) => w === word).length;
    if (!count) return score;
    const matches = docs.filter((d) => d.includes(word)).length;
    return score + Math.log(1 + (docs.length - matches + 0.5) / (matches + 0.5)) * (count * 2.2) / (count + 1.2 * (0.25 + 0.75 * doc.length / averageLength));
  }, 0));
  return pool.map((op, i) => ({ op, score: scores[i] })).filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || (a.op.operation < b.op.operation ? -1 : 1))
    .slice(0, FOUND_MAX).map((r) => r.op);
}

const VALUE_MAX = 4096;
const BODY_MAX_BYTES = 64 * 1024;

                                     

function plainObject(value         , what        , refuse                            )        {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw refuse(`${what} must be an object`);
  return value         ;
}

function checkValues(list            , given       , where                  , refuse                            ) {
  for (const name of Object.keys(given)) if (!list.some((p) => p.name === name)) throw refuse(`${where} has no field ${name.slice(0, 64)}`);
  for (const p of list) {
    const value = given[p.name];
    if (value === undefined) {
      if (p.required || where === 'path') throw refuse(`${where} needs ${p.name}`);
      continue;
    }
    const fits = p.type === 'integer' ? Number.isInteger(value)
      : p.type === 'number' ? typeof value === 'number' && Number.isFinite(value)
      : p.type === 'boolean' ? typeof value === 'boolean'
      : typeof value === 'string';
    if (!fits) throw refuse(`${where} ${p.name} must be of type ${p.type}`);
    if (p.enum && !p.enum.includes(value             )) throw refuse(`${where} ${p.name} is one of ${p.enum.join(', ')}`);
    if (typeof value === 'string' && value.length > Math.min(p.maxLength ?? VALUE_MAX, VALUE_MAX)) throw refuse(`${where} ${p.name} is too long`);
    // An id must stay in one route segment even after decoding.
    if (where === 'path' && (value === '' || /^\.$|\.\.|[/\\%\x00-\x1f\x7f]/.test(String(value)))) throw refuse(`${where} ${p.name} is not a valid id`);
  }
}

/** Checks the arguments against the index and builds the request. Throws refuse(message) on the first thing wrong. */
export function apiRequest(op              , args       , refuse                            )                                                            {
  const ids = plainObject(args.path, 'path', refuse);
  const query = plainObject(args.query, 'query', refuse);
  checkValues(op.params.path, ids, 'path', refuse);
  checkValues(op.params.query, query, 'query', refuse);
  let body                   ;
  if (args.body !== undefined) {
    if (!op.body) throw refuse(`${op.operation} takes no body`);
    body = plainObject(args.body, 'body', refuse);
    if (Buffer.byteLength(JSON.stringify(body)) > BODY_MAX_BYTES) throw refuse(`body is over ${BODY_MAX_BYTES / 1024} KB`);
    const unknownField = op.body.open ? undefined : Object.keys(body).find((name) => !Object.hasOwn(op.body .fields, name));
    if (unknownField !== undefined) throw refuse(`body has no field ${unknownField.slice(0, 64)}`);
  }
  const search = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v])                   => [k, String(v)])).toString();
  const path = op.path.replace(/\{([^}]+)\}/g, (_, name        ) => encodeURIComponent(String(ids[name])));
  return { method: op.method, path: search ? `${path}?${search}` : path, body };
}

const TRUNCATED = 'Truncated to fit: some list entries or text were left out. Narrow the request with a query field or an id to see the rest.';

/** Fits scrubbed JSON within maxBytes. Scrub first because a cut can hide a key from the scrubber. */
export function boundedJson(value         , maxBytes        )                                       {
  const root        = value && typeof value === 'object' && !Array.isArray(value) ? structuredClone(value         ) : { data: value };
  const size = (v         ) => Buffer.byteLength(JSON.stringify(v));
  if (size(root) <= maxBytes) return { value: root, truncated: false };
  root.note = TRUNCATED;
  while (size(root) > maxBytes) {
    let longest                                                ;
    const visit = (holder     , at                 ) => {
      const v = holder[at];
      if (!v || (typeof v !== 'object' && typeof v !== 'string') || (holder === root && at === 'note')) return;
      const cuttable = Array.isArray(v) ? v.length > 0 : typeof v === 'string' && v.length > 200;
      if (cuttable) {
        const bytes = size(v);
        if (!longest || bytes > longest.bytes) {
          longest = { bytes, cut: () => { holder[at] = Array.isArray(v) ? v.slice(0, Math.floor(v.length * 0.75)) : `${v.slice(0, Math.floor(v.length / 2))}...`; } };
        }
      }
      if (typeof v === 'object') for (const k of Object.keys(v)) visit(v, k);
    };
    for (const k of Object.keys(root)) visit(root, k);
    if (!longest) return { value: { note: TRUNCATED }, truncated: true };
    longest.cut();
  }
  return { value: root, truncated: true };
}
