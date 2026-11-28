-- users.role gains 'coach'. SQLite can't change a CHECK, so users is rebuilt the way 0013 rebuilt contests: recreated under its own name, because putting the rows back is what clears the foreign-key violations the DROP leaves on the tables that point at users.
PRAGMA defer_foreign_keys = true;

CREATE TABLE users_copy AS SELECT * FROM users;
DROP TABLE users;
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  batch_year INTEGER,                        -- year the student joined; shown as 1st to 4th year
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student','coach','admin')),
  active INTEGER NOT NULL DEFAULT 1,
  cf_rating INTEGER,                         -- NULL = unrated
  created_at INTEGER NOT NULL,
  username TEXT,
  username_changes INTEGER NOT NULL DEFAULT 0,
  onboarding_step TEXT NOT NULL DEFAULT 'about',
  notify_hour INTEGER NOT NULL DEFAULT 1,
  notify_rsvp INTEGER NOT NULL DEFAULT 1,
  notify_result INTEGER NOT NULL DEFAULT 1,
  notify_streak INTEGER NOT NULL DEFAULT 0,
  cf_rating_history TEXT,
  notify_meals INTEGER NOT NULL DEFAULT 1,
  inbox_seen_at INTEGER NOT NULL DEFAULT 0,
  notify_practice INTEGER NOT NULL DEFAULT 1,
  rival_id INTEGER REFERENCES users(id),
  rival_ahead INTEGER NOT NULL DEFAULT 0,
  rival_pushed_day INTEGER,
  notify_rival INTEGER NOT NULL DEFAULT 1,
  notify_badges INTEGER NOT NULL DEFAULT 1,
  badges_checked INTEGER NOT NULL DEFAULT 1,
  duel_rating INTEGER NOT NULL DEFAULT 1200,
  notify_recap INTEGER NOT NULL DEFAULT 1,
  deactivated_at INTEGER,
  kind TEXT NOT NULL DEFAULT 'student' CHECK (kind IN ('student','coach','alumni'))
);
INSERT INTO users (id, email, name, batch_year, role, active, cf_rating, created_at, username, username_changes, onboarding_step, notify_hour, notify_rsvp, notify_result, notify_streak, cf_rating_history, notify_meals, inbox_seen_at, notify_practice, rival_id, rival_ahead, rival_pushed_day, notify_rival, notify_badges, badges_checked, duel_rating, notify_recap, deactivated_at, kind)
  SELECT id, email, name, batch_year, role, active, cf_rating, created_at, username, username_changes, onboarding_step, notify_hour, notify_rsvp, notify_result, notify_streak, cf_rating_history, notify_meals, inbox_seen_at, notify_practice, rival_id, rival_ahead, rival_pushed_day, notify_rival, notify_badges, badges_checked, duel_rating, notify_recap, deactivated_at, kind FROM users_copy;
DROP TABLE users_copy;
CREATE UNIQUE INDEX users_username ON users (username COLLATE NOCASE);

-- Year and ladder groups hold a rule, not members, so they are worked out when read and never go stale. Rules are JSON: {"year":1} (year of study), {"min":1200,"max":1399} (current CF rating, either end optional), {"unrated":true}.
CREATE TABLE groups (id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('all','year','ladder','custom')), rule TEXT, created_by INTEGER REFERENCES users(id));
CREATE TABLE group_members (group_id INTEGER NOT NULL REFERENCES groups(id), user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY (group_id, user_id)) WITHOUT ROWID;
CREATE TABLE group_handles (group_id INTEGER NOT NULL REFERENCES groups(id), cf_handle TEXT NOT NULL, PRIMARY KEY (group_id, cf_handle)) WITHOUT ROWID;

INSERT INTO groups (name, kind, rule) VALUES
  ('All members', 'all', NULL),
  ('1st year', 'year', '{"year":1}'),
  ('2nd year', 'year', '{"year":2}'),
  ('3rd year', 'year', '{"year":3}'),
  ('4th year', 'year', '{"year":4}'),
  ('L0 Foundations', 'ladder', '{"unrated":true}'),
  ('L1 Newbie to Pupil', 'ladder', '{"max":1199}'),
  ('L2 Pupil to Specialist', 'ladder', '{"min":1200,"max":1399}'),
  ('L3 Specialist to Expert', 'ladder', '{"min":1400,"max":1599}'),
  ('L4 Expert to Candidate Master', 'ladder', '{"min":1600,"max":1899}'),
  ('L5 Candidate Master to Master', 'ladder', '{"min":1900,"max":2099}'),
  ('L6 Master and beyond', 'ladder', '{"min":2100}');
