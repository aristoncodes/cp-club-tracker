-- The record: problems a member logs by hand, and how each synced solve was found. Old solves keep found NULL.
CREATE TABLE logged_problems (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, judge TEXT NOT NULL,
  platform TEXT, problem_id TEXT, name TEXT NOT NULL, url TEXT, solved_at INTEGER NOT NULL,
  rating INTEGER, topics TEXT, solution_url TEXT, created_at INTEGER NOT NULL, UNIQUE (user_id, judge, name));
CREATE INDEX logged_by_user ON logged_problems (user_id, solved_at);
CREATE UNIQUE INDEX logged_problem_once ON logged_problems (user_id, platform, problem_id) WHERE problem_id IS NOT NULL;
ALTER TABLE solves ADD COLUMN found TEXT; -- 'live' | 'sync' | 'daily' | 'history'
INSERT INTO settings (key, value) VALUES ('logged_per_day', 30);
