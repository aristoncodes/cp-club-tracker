import type { IngestAssignment } from 'shared/types';
import { fetchAssignment, fetchAssignmentList, parseAssignment, parseAssignmentList } from './adapters/cpladder';
import { getIngest, postIngest } from './lib';

// Reads the coach's public CP Ladder assignments (one list call, one call each, 1 per second) and posts them. A failure is posted too, so the coach page can show it.
const startedAt = Math.floor(Date.now() / 1000);
try {
  const { owner } = await getIngest<{ owner: string }>('/assignments/owner');
  const assignments: IngestAssignment[] = [];
  for (const { id } of parseAssignmentList(await fetchAssignmentList(), owner)) assignments.push(parseAssignment(await fetchAssignment(id)));
  const summary = await postIngest<Record<string, number>>('/assignments', { startedAt, assignments });
  console.log(`${assignments.length} assignments`, JSON.stringify(summary));
} catch (err) {
  await postIngest('/assignments', { startedAt, error: err instanceof Error ? err.message : String(err) }).catch(() => undefined);
  throw err;
}
