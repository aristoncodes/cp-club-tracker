import type { IngestSolve } from 'shared/types';
import * as spoj from './adapters/spoj';
import * as uva from './adapters/uva';
import * as vjudge from './adapters/vjudge';
import { getHandles, postIngest } from './lib';

// Daily judges have no live feed, so this job reads them once a day: one site at a time, each fetch 1 second after the last (`politeFetch`).
// A site's reader returns null for a handle the site doesn't know. The CSES reader (task 77) is one more line here.
const now = Math.floor(Date.now() / 1000);
let uvaProblems: uva.Problems | undefined;
const sites: Record<string, (handle: string) => Promise<IngestSolve[] | null>> = {
  spoj: (handle) => spoj.fetchSolves(handle, now),
  vjudge: (handle) => vjudge.fetchSolves(handle, now),
  uva: async (handle) => {
    uvaProblems ??= await uva.fetchProblems();
    return uva.fetchSolves(handle, uvaProblems);
  },
};

// A handle or site that fails is read again in tomorrow's run.
for (const [platform, fetchSolves] of Object.entries(sites)) {
  const read: string[] = [];
  for (const handle of await getHandles(platform)) {
    try {
      const solves = await fetchSolves(handle);
      if (!solves) await postIngest('/broken', { platform, handle });
      else if (solves.length) await postIngest('/solves', solves.map((solve) => ({ ...solve, found: 'daily' })));
      if (solves) read.push(handle);
    } catch (err) {
      console.error(`${platform} failed for ${handle}:`, err);
      process.exitCode = 1;
    }
  }
  // `handles` lets a first read that found nothing still count as the history import.
  await postIngest('/synced', { platform, handles: read });
  console.log(`${platform}: ${read.length} handles read`);
}
