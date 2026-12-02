-- Each member's scored solves per IST day (unix day of solved_at + 05:30) and platform: points, count, hardest rating and challenge solves (rp >= 1400, CHALLENGE_MIN_RATING).
-- Boards, the weekly challenge, the recap and rivals read a row per member-day instead of a row per solve. Rebuilt from `solves` (api/src/records.ts, `rebuildDailyPoints`).
CREATE TABLE daily_points (
  user_id INTEGER NOT NULL REFERENCES users(id),
  day INTEGER NOT NULL,
  platform TEXT NOT NULL,
  points REAL NOT NULL,
  solves INTEGER NOT NULL,
  hardest INTEGER,
  challenge INTEGER NOT NULL,
  PRIMARY KEY (user_id, day, platform)
) WITHOUT ROWID;

INSERT INTO daily_points (user_id, day, platform, points, solves, hardest, challenge)
SELECT user_id, (solved_at + 19800) / 86400, platform, SUM(points), COUNT(*), MAX(rp), COUNT(CASE WHEN rp >= 1400 THEN 1 END)
FROM solves WHERE points > 0 GROUP BY user_id, (solved_at + 19800) / 86400, platform;
