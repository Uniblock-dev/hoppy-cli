/** Stops this caller's wait without cancelling work shared with other callers. */
export function untilAbort   (work                , signal                     )             {
  if (!signal) return Promise.resolve(work);
  return new Promise   ((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
    Promise.resolve(work).then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}
