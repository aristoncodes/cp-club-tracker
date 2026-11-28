import { describe, expect, it } from 'vitest';
import { dueLine, nextProblem, syncedLine } from './assignments';
import { periodStart } from './time';

const today = periodStart('day', 1_800_000_000);
const DAY = 86400;

describe('assignment text', () => {
  it('counts days to the end of the last day', () => {
    const now = today + 9 * 3600;
    expect(dueLine(today + DAY, now)).toMatch(/^DUE TODAY · /);
    expect(dueLine(today + 2 * DAY, now)).toMatch(/^DUE TOMORROW · /);
    expect(dueLine(today + 3 * DAY, now)).toMatch(/^DUE IN 2 DAYS · [A-Z]{3}, \d+ [A-Z]{3}$/);
    expect(dueLine(null, now)).toBe('NO DEADLINE');
  });

  it('says when the last sync was', () => {
    expect(syncedLine(today + 6 * 3600 + 120, today + 9 * 3600)).toBe('Synced from CP Ladder today, 6:02 AM');
    expect(syncedLine(today - DAY + 6 * 3600, today + 9 * 3600)).toMatch(/^Synced from CP Ladder \w{3}, \d+ \w{3}, 6:00 AM$/);
    expect(syncedLine(null, today)).toBe('Not synced from CP Ladder yet');
  });

  it('picks the first problem left', () => {
    expect(nextProblem([{ done: true, n: 1 }, { done: false, n: 2 }, { done: false, n: 3 }])?.n).toBe(2);
    expect(nextProblem([{ done: true }])).toBeNull();
  });
});
