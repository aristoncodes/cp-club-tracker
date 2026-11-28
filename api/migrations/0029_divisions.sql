-- Divisions and the practice tag; the problem of the day is now one per division
ALTER TABLE users ADD COLUMN division_override INTEGER CHECK (division_override BETWEEN 1 AND 4); -- NULL = from the Codeforces rating
INSERT INTO settings (key, value) VALUES ('inactive_solves_30d', 30);

-- The old rows were Codeforces rating bands, so they are dropped. The new picks are CP Ladder problems on cf or atcoder.
DROP TABLE potd;
CREATE TABLE potd (
  day INTEGER NOT NULL,
  division INTEGER NOT NULL CHECK (division BETWEEN 1 AND 4),
  platform TEXT NOT NULL,
  problem_id TEXT NOT NULL,
  PRIMARY KEY (day, division)
) WITHOUT ROWID;
CREATE INDEX potd_by_problem ON potd (platform, problem_id);

-- A reveal is now per problem: each division's problem on a day has its own
DROP TABLE potd_reveals;
CREATE TABLE potd_reveals (
  user_id INTEGER NOT NULL REFERENCES users(id),
  day INTEGER NOT NULL,
  division INTEGER NOT NULL,
  revealed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day, division)
) WITHOUT ROWID;

-- The problem of the day is now a multiplier on the solve's points, not +5 / +2. potd_bonus keeps the extra points (a decimal); potd_division marks a solve in the day's chain (0 = an old band-era solve).
DELETE FROM settings WHERE key IN ('potd_bonus', 'potd_bonus_revealed');
INSERT INTO settings (key, value) VALUES ('potd_multiplier', 1.5), ('potd_multiplier_revealed', 1);

-- Assignments too: `assignments.bonus` is now the multiplier (1 = none). A flat bonus above 0 becomes 1.5x; INTEGER affinity keeps a non-integral 1.5. Old solves keep the flat extra they earned.
DELETE FROM settings WHERE key = 'assignment_bonus';
INSERT INTO settings (key, value) VALUES ('assignment_multiplier', 1.5);
UPDATE assignments SET bonus = CASE WHEN bonus > 0 THEN 1.5 ELSE 1 END;
ALTER TABLE solves ADD COLUMN potd_division INTEGER;
UPDATE solves SET potd_division = 0 WHERE potd_bonus > 0;
