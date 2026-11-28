-- Fewer D1 rows read. Indexes only, plus a marker for the rival check and a cache row per plan target.
-- The leaderboard adds up each member's scored solves in a window from this index alone (one read a solve). Costs one index entry per scored solve written.
CREATE INDEX solves_scored_by_user ON solves (user_id, solved_at, points, rp, platform) WHERE points > 0;
-- Live handles (approved, not broken) by platform: the sync queue and the lane lists read this index alone, never the table.
CREATE INDEX handles_live ON handles (platform, user_id, handle, approved_at) WHERE approved_at IS NOT NULL AND broken = 0;
-- Finding a handle's owner while ingesting solves.
CREATE INDEX handles_by_lower ON handles (platform, lower(handle), user_id, approved_at, history_imported_at) WHERE approved_at IS NOT NULL;
-- The admin counts of members who solved the problem of the day read only those solves.
CREATE INDEX solves_potd ON solves (solved_at, user_id) WHERE potd_division IS NOT NULL;
-- Who has this member as a rival.
CREATE INDEX users_by_rival ON users (rival_id) WHERE rival_id IS NOT NULL;
-- Learn progress counts each topic's essential problems from the first index; the Problems page asks whether one problem is essential from the second.
CREATE INDEX problem_topics_essential ON problem_topics (topic_id) WHERE essential = 1;
CREATE INDEX problem_topics_essential_of ON problem_topics (platform, problem_id) WHERE essential = 1;
-- The problem of the day and the Problems page filter and sort on the estimate; the page lists problems from this index alone.
CREATE INDEX problems_by_estimate ON problems (est_rating, platform, stars, ladder, problem_id) WHERE est_rating IS NOT NULL;
-- The rival check remembers the last solve row it looked at, so it rereads only the members who solved since.
ALTER TABLE sync_state ADD COLUMN marker TEXT;
-- The My plan benchmark for one target rating, worked out at most once a day (JSON of the benchmark).
CREATE TABLE plan_benchmarks (target INTEGER PRIMARY KEY, built_at INTEGER NOT NULL, benchmark TEXT NOT NULL);
