import { effectiveSettings, type Settings, type SettingRow } from 'shared/settings';
import { remember } from './memo';

export const SETTING_ROWS = 'SELECT key, value, pending_value AS pendingValue, pending_from AS pendingFrom FROM settings';

// The rows change only through Rules and the coach's switches, both adminWrite, which clears the kept copy. Pending values are applied for `now` on every call.
export async function getSettings(db: D1Database, now = Math.floor(Date.now() / 1000)): Promise<Settings> {
  const rows = await remember(db, 'settings', 0, now, async () => (await db.prepare(SETTING_ROWS).all<SettingRow>()).results);
  return effectiveSettings(rows, now);
}
