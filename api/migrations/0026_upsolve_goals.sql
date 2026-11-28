CREATE TABLE upsolve_goal_defaults (user_id INTEGER, contest_type TEXT, goal INTEGER NOT NULL,
  PRIMARY KEY (user_id, contest_type)) WITHOUT ROWID;
CREATE TABLE upsolve_goals (user_id INTEGER, contest_id INTEGER, goal INTEGER NOT NULL, set_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, contest_id)) WITHOUT ROWID;
ALTER TABLE upsolves ADD COLUMN added INTEGER NOT NULL DEFAULT 0;
CREATE TABLE upsolve_results (user_id INTEGER, contest_id INTEGER, goal INTEGER NOT NULL, n INTEGER NOT NULL,
  solved_in_contest INTEGER NOT NULL, PRIMARY KEY (user_id, contest_id)) WITHOUT ROWID;
