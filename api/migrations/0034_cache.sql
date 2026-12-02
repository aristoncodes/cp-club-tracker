-- Answers that are the same for every member, shared by every isolate (api/src/memo.ts). `at` is when the value was worked out; `value` is JSON.
CREATE TABLE cache (
  key TEXT PRIMARY KEY,
  at INTEGER NOT NULL,
  value TEXT NOT NULL
) WITHOUT ROWID;
