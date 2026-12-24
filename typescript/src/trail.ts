import type { ResultPage, RunPage, TrailRow } from './workflows.ts';

export async function readRunTrail(readPage: (since: number) => Promise<RunPage>, since = 0): Promise<TrailRow[]> {
  const rows: TrailRow[] = [];
  for (;;) {
    const page = await readPage(since);
    rows.push(...page.trail);
    const last = Number(page.trail.at(-1)?.seq);
    if (!page.more || !Number.isFinite(last) || last <= since) return rows;
    since = last;
  }
}

export async function readResultTrail(first: ResultPage, readPage: (since: number) => Promise<ResultPage>): Promise<ResultPage> {
  const trail = [...first.trail];
  for (let page = first; page.more; ) {
    const since = Number(trail.at(-1)?.seq);
    if (!Number.isFinite(since)) return { result: first.result, trail, more: true };
    page = await readPage(since);
    const last = Number(page.trail.at(-1)?.seq);
    if (!Number.isFinite(last) || last <= since) return { result: first.result, trail, more: page.more };
    trail.push(...page.trail);
  }
  return { result: first.result, trail, more: false };
}
