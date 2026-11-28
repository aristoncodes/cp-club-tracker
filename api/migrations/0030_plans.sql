-- Learn > My plan: one plan per member per IST week (week_start = Monday 00:00 IST), built on first visit or on Rebuild.
-- day is 0 (Monday) to 6 (Sunday); rest_day uses the same numbers. carried = 0, or the day the item was moved from + 1.
CREATE TABLE plans (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), week_start INTEGER NOT NULL, target INTEGER NOT NULL,
  per_day INTEGER NOT NULL, rest_day INTEGER NOT NULL, built_at INTEGER NOT NULL, UNIQUE (user_id, week_start));
CREATE TABLE plan_items (id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL REFERENCES plans(id), day INTEGER NOT NULL, position INTEGER NOT NULL,
  platform TEXT NOT NULL, problem_id TEXT NOT NULL, topic_id TEXT, kind TEXT NOT NULL CHECK (kind IN ('gap', 'warmup', 'assignment')),
  carried INTEGER NOT NULL DEFAULT 0, UNIQUE (plan_id, platform, problem_id));
CREATE INDEX plan_items_by_day ON plan_items (plan_id, day, position);
-- plan_per_day and plan_rest_day are the defaults for a first plan; plan_unrated is the rating a member with no Codeforces rating plans from.
INSERT INTO settings (key, value) VALUES
  ('plan_per_day', 3), ('plan_rest_day', 6), ('plan_carry_max', 2), ('plan_below', 100), ('plan_above', 150), ('plan_warmup_below', 300),
  ('plan_you_below', 300), ('plan_min_members', 5), ('plan_pink_percent', 40), ('plan_sun_percent', 70), ('plan_unrated', 800);
