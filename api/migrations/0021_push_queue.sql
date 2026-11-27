CREATE TABLE push_queue (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('expo','web')), token TEXT NOT NULL,
  payload TEXT NOT NULL, not_before INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0);
CREATE INDEX push_queue_due ON push_queue (not_before);
