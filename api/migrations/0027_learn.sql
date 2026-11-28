-- Learn (CP Ladder content): problem difficulty estimates, topics per problem, and bookmarks
ALTER TABLE problems ADD COLUMN est_rating INTEGER;
ALTER TABLE problems ADD COLUMN confidence TEXT;      -- 'official' | 'high' | 'medium' | 'low' (CP Ladder rs/rc)
ALTER TABLE problems ADD COLUMN stars INTEGER;
ALTER TABLE problems ADD COLUMN ladder INTEGER;
CREATE TABLE problem_topics (platform TEXT, problem_id TEXT, topic_id TEXT, essential INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (platform, problem_id, topic_id)) WITHOUT ROWID;
CREATE INDEX problem_topics_by_topic ON problem_topics (topic_id, essential);
CREATE TABLE bookmarks (user_id INTEGER, platform TEXT, problem_id TEXT, saved_at INTEGER,
  PRIMARY KEY (user_id, platform, problem_id)) WITHOUT ROWID;
CREATE INDEX solves_by_problem ON solves (platform, problem_id);
