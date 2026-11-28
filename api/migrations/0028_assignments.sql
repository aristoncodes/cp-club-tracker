-- Assignments: a read-only mirror of the coach's public CP Ladder assignments, plus what OOPS.Grind sets (group, deadline, bonus).
-- due_at is the end of the last day (exclusive, IST midnight); NULL = no deadline. flagged = 'group' until the coach picks a group.
-- sent_at is when the "New assignment" push went out; reminders_sent is a bitmask (1 = 2 days before, 2 = last day).
CREATE TABLE assignments (id INTEGER PRIMARY KEY, source TEXT NOT NULL DEFAULT 'cpladder', external_id TEXT NOT NULL,
  title TEXT NOT NULL, group_id INTEGER NOT NULL REFERENCES groups(id), due_at INTEGER, bonus INTEGER NOT NULL,
  arrived_at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, flagged TEXT, sent_at INTEGER,
  reminders_sent INTEGER NOT NULL DEFAULT 0, last_nudge_at INTEGER, UNIQUE (source, external_id));
-- manual = 1: a judge we can't read; the member ticks it off by logging it. added_at drives the "N problems added" tag.
CREATE TABLE assignment_problems (assignment_id INTEGER NOT NULL REFERENCES assignments(id), platform TEXT NOT NULL, problem_id TEXT NOT NULL,
  position INTEGER NOT NULL, manual INTEGER NOT NULL DEFAULT 0, added_at INTEGER NOT NULL, PRIMARY KEY (assignment_id, platform, problem_id)) WITHOUT ROWID;
CREATE TABLE cpladder_syncs (id INTEGER PRIMARY KEY, started_at INTEGER NOT NULL, finished_at INTEGER, ok INTEGER, summary TEXT, error TEXT);
ALTER TABLE solves ADD COLUMN assignment_bonus INTEGER NOT NULL DEFAULT 0; -- already inside points
ALTER TABLE users ADD COLUMN notify_assignments INTEGER NOT NULL DEFAULT 1;
-- The coach's CP Ladder username is stored as text in `value` (SQLite keeps text in a REAL column); no screen edits it.
INSERT INTO settings (key, value) VALUES
  ('cpladder_owner', 'Anshul_Johri'),
  ('assignment_bonus', 3),
  ('assignment_default_days', 7),
  ('assignment_sync_minute', 360),
  ('assignment_sync_until_minute', 720),
  ('assignment_sync_cooldown_minutes', 10),
  ('assignment_push_delay_minutes', 5),
  ('assignment_reminder_days', 2),
  ('assignment_reminder_minute', 1200),
  ('assignment_stuck_percent', 50),
  ('assignment_push', 1),
  ('assignment_reminders', 1),
  ('assignment_default_due', 1),
  ('assignment_home', 1);
