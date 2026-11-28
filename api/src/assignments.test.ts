import { SETTING_DEFAULTS } from 'shared/settings';
import { periodStart } from 'shared/time';
import { describe, expect, it } from 'vitest';
import { isSyncMinute } from './assignments';

const at = (hour: number, minute = 0) => periodStart('day', 1_800_000_000) + hour * 3600 + minute * 60;

describe('assignment sync schedule', () => {
  it('runs at 06:00 IST and retries on the hour until 12:00', () => {
    for (const hour of [6, 7, 8, 9, 10, 11, 12]) expect(isSyncMinute(at(hour), SETTING_DEFAULTS)).toBe(true);
    for (const [hour, minute] of [[5, 0], [6, 30], [12, 1], [13, 0], [20, 0]]) expect(isSyncMinute(at(hour, minute), SETTING_DEFAULTS)).toBe(false);
  });
});
