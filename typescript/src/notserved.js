/** True for 405, 501 or a generic 404. Other 404s describe a missing resource. */
export function notServed(e         )          {
  const err = e                                               ;
  if (err?.status === 501 || err?.status === 405) return true;
  return err?.status === 404 && (err.code === 'not_found' || err.code === 'http_404');
}

/** The answer, or null when the route is not served here. Other refusals are thrown. */
export async function ifServed   (call            )                    {
  try {
    return await call;
  } catch (e) {
    if (notServed(e)) return null;
    throw e;
  }
}
