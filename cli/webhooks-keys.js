import { chmodSync, linkSync, lstatSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
                                                                                              
import { need, UsageError } from './errors.js';
import { hiddenValue } from './hidden.js';

                                                                                                                                                        
                     
                                               
                                               
  

const KEY_SCOPES = ['read', 'agents', 'secrets', 'customers']         ;
                                            

                                            

/** A key as the CLI and MCP show it: by name and id, never its prefix. */
export function keyView({ id, name, origin, scopes, createdAt, expiresAt, lastUsedAt, revokedAt }       )        {
  return { id, name, origin, scopes, createdAt, expiresAt, lastUsedAt, revokedAt };
}

export function deliveryView({ eventId, type, status, attempts, lastCode, lastError, createdAt, nextAttemptAt }                 )                  {
  return { eventId, type, status, attempts, lastCode, lastError, createdAt, ...(nextAttemptAt !== undefined ? { nextAttemptAt } : {}) };
}

function webhookFields({ id, events, description, createdAt, lastDelivery }         ) {
  return { id, events, description, createdAt, lastDelivery: lastDelivery && deliveryView(lastDelivery) };
}

function webhookReceiver(url        )                  {
  const parsed = URL.parse(url);
  if (parsed && ['http:', 'https:'].includes(parsed.protocol)) return parsed;
}

/** A webhook as the MCP shows it: metadata and the host it posts to. */
export function webhookView(hook         ) {
  return { ...webhookFields(hook), host: webhookReceiver(hook.url)?.host ?? null };
}

function webhookCliView(hook         ) {
  return { ...webhookFields(hook), url: webhookReceiver(hook.url)?.origin ?? '' };
}

export function webhookKeyReadValue(operation        , answer         )          {
  switch (operation) {
    case 'listWebhooks':
      return { webhooks: (answer                           ).webhooks.map(webhookView) };
    case 'getWebhook':
      return webhookView(answer           );
    case 'listWebhookDeliveries':
      return { deliveries: (answer                                     ).deliveries.map(deliveryView) };
    case 'listKeys':
      return { keys: (answer                      ).keys.map(keyView) };
  }
  return answer;
}

/** Finds an active key by its id or its exact name. Throws UsageError when none or several match. */
export async function findKey(host           , given        )                 {
  const all = (await host.keys.list()).map(keyView);
  const byId = all.find((k) => k.id === given);
  if (byId) return byId;
  const named = all.filter((k) => k.name === given && !k.revokedAt);
  if (named.length === 1) return named[0];
  if (named.length > 1) throw new UsageError(`${named.length} keys are named ${given}; give one of their ids: ${named.map((k) => k.id).join(', ')}`);
  throw new UsageError(`no key has the id or name ${given}; hoppy key list shows them`);
}

export const keyLine = (k       ) => [
  k.id, k.name, k.scopes.join(','), k.origin,
  `made ${k.createdAt}`,
  k.expiresAt ? `expires ${k.expiresAt}` : 'no expiry',
  k.revokedAt ? `revoked ${k.revokedAt}` : k.lastUsedAt ? `last used ${k.lastUsedAt}` : 'never used',
].join('  ');

export const webhookLine = (h                                                                    ) => [
  h.id, 'url' in h ? h.url : h.host, h.events.length ? h.events.join(',') : 'all events',
  h.lastDelivery ? `last ${h.lastDelivery.status} ${h.lastDelivery.createdAt}` : 'no deliveries yet',
  h.description,
].filter(Boolean).join('  ');

export const deliveryLine = (d                 ) => [
  d.eventId, d.type, d.status, `${d.attempts} attempts`, d.lastCode ?? '', d.createdAt, d.lastError ?? '',
].filter((part) => part !== '').join('  ');

                                                                

function placeFor(path                    , force         , what        )        {
  if (!path) throw new UsageError(`${what} is shown once, so give --out <file> to save it (mode 600); hoppy never prints it`);
  let dir        ;
  try {
    if (!force && lstatSync(path, { throwIfNoEntry: false })) throw new UsageError(`${path} already exists; choose a new --out file`);
    dir = mkdtempSync(join(dirname(path), '.hoppy-secret-'));
  } catch (e) {
    if (e instanceof UsageError) throw e;
    throw new UsageError(`could not write ${path} (${(e                         ).code ?? 'error'})`);
  }
  const temp = join(dir, 'value');
  const drop = () => rmSync(dir, { recursive: true, force: true });
  return {
    save: (text) => {
      writeFileSync(temp, `${text}\n`, { mode: 0o600, flag: 'wx' });
      chmodSync(temp, 0o600);
      if (force) renameSync(temp, path);
      else linkSync(temp, path);
      drop();
    },
    drop,
  };
}

async function madeOnce                          (
  place       , out        , made   , value         , what        , undo                                                                          ,
)                                    {
  try {
    if (typeof value !== 'string' || !value) throw Object.assign(new Error('missing'), { code: 'no value in the answer' });
    place.save(value);
  } catch (e) {
    place.drop();
    const why = (e                         ).code ?? 'error';
    const undone = await undo.run(made.id).then(() => true, () => false);
    throw new UsageError(undone
      ? `could not save ${what} in ${out} (${why}), so hoppy ${undo.done} ${made.id} again; nothing was printed`
      : `could not save ${what} in ${out} (${why}), and could not undo it; run ${undo.command} ${made.id}`);
  }
  return (text) => text.split(value).join('[hidden]');
}

async function confirmed(io              , o                 , command        , question        )                   {
  if (o.yes) return true;
  if (!io.ask) throw new UsageError(`${command} asks first; with no terminal, pass --yes`);
  return io.ask(question);
}

/** hoppy webhook list, show, create, rm, test and deliveries. */
export async function webhookCommand(host           , sub                    , rest          , o                 , io              )                  {
  const { emit } = io;
  const one = (what        ) => {
    if (rest.length !== 1) throw new UsageError(`webhook ${sub} takes ${what}`);
    return need(rest[0], what);
  };
  switch (sub) {
    case 'list': {
      if (rest.length) throw new UsageError('webhook list takes no argument');
      const webhooks = (await host.webhooks.list()).map(webhookCliView);
      emit({ webhooks }, webhooks.map(webhookLine).join('\n') || 'no webhooks');
      return 0;
    }
    case 'show': {
      const hook = webhookCliView(await host.webhooks.get(one('the webhook id')));
      const lines = [webhookLine(hook), ...(hook.lastDelivery ? [`last delivery: ${deliveryLine(hook.lastDelivery)}`] : [])];
      emit(hook, lines.join('\n'));
      return 0;
    }
    case 'rm': {
      const webhookId = one('the webhook id');
      if (!(await confirmed(io, o, 'webhook rm', `Remove webhook ${webhookId}? Hoppy stops sending it events. [y/N] `))) {
        emit({ webhookId, deleted: false }, 'Nothing removed.');
        return 1;
      }
      await host.webhooks.delete(webhookId);
      emit({ webhookId, deleted: true }, `removed webhook ${webhookId}`);
      return 0;
    }
    case 'create': {
      const url = one('the https address to send events to');
      const place = placeFor(o.out, !!o.force, 'The signing secret');
      let made                                                      ;
      try {
        made = await host.webhooks.create({
          url, ...(o.event?.length ? { events: o.event } : {}), ...(o.description !== undefined ? { description: o.description } : {}),
        });
      } catch (e) {
        place.drop();
        throw e;
      }
      const { secret } = made;
      const hook = webhookCliView(made);
      const keep = await madeOnce(place, o.out , hook, secret, 'the signing secret', { run: (id) => host.webhooks.delete(id), done: 'removed', command: 'hoppy webhook rm --yes' });
      emit(hiddenValue({ ...hook, savedTo: o.out }, keep), keep(`made webhook ${hook.id}${hook.url ? ` for ${hook.url}` : ''}; its signing secret is in ${o.out} (mode 600) and is not shown again`));
      return 0;
    }
  }
  throw new UsageError('webhook needs one of list, show, create, rm, test, deliveries');
}

/** hoppy key list, create and revoke. */
export async function keyCommand(host           , sub                    , rest          , o                 , io              )                  {
  const { emit } = io;
  switch (sub) {
    case 'list': {
      if (rest.length) throw new UsageError('key list takes no argument');
      const keys = (await host.keys.list()).map(keyView);
      emit({ keys }, keys.map(keyLine).join('\n') || 'no keys');
      return 0;
    }
    case 'revoke': {
      if (rest.length !== 1) throw new UsageError('key revoke takes one key id or name');
      const key = await findKey(host, need(rest[0], 'the key id or name'));
      if (!(await confirmed(io, o, 'key revoke', `Revoke key ${key.name} (${key.id})? Anything using it stops working. [y/N] `))) {
        emit({ keyId: key.id, name: key.name, revoked: false }, 'Nothing revoked.');
        return 1;
      }
      await host.keys.revoke(key.id);
      emit({ keyId: key.id, name: key.name, revoked: true }, `revoked key ${key.name} (${key.id})`);
      return 0;
    }
    case 'create': {
      if (rest.length !== 1) throw new UsageError('key create takes one name');
      const name = need(rest[0], 'the key name');
      const scopes = o.scope?.length ? o.scope : ['read'];
      if (scopes.includes('keys')) throw new UsageError('a key made in the terminal never holds the keys scope; make that key on the Keys page in Hoppy');
      const unknown = scopes.find((s) => !(KEY_SCOPES                     ).includes(s));
      if (unknown !== undefined) throw new UsageError(`--scope is one of ${KEY_SCOPES.join(', ')}, not ${unknown.slice(0, 32)}`);
      const place = placeFor(o.out, false, 'A new key');
      let made                                                  ;
      try {
        made = await host.keys.create(name, scopes              , o.days === undefined ? {} : { expiresInDays: o.days });
      } catch (e) {
        place.drop();
        throw e;
      }
      const { key: value, ...plain } = made;
      const keep = await madeOnce(place, o.out , plain, value, 'the new key', { run: (id) => host.keys.revoke(id), done: 'revoked', command: 'hoppy key revoke --yes' });
      const shown = keyView(plain          );
      emit(hiddenValue({ ...shown, savedTo: o.out }, keep), keep(`made key ${shown.name} (${shown.id}) with ${shown.scopes.join(', ')}; the key is in ${o.out} (mode 600) and is not shown again`));
      return 0;
    }
  }
  throw new UsageError('key needs one of list, create, revoke');
}
