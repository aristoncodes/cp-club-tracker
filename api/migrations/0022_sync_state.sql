-- One row per sync lane ('cf', 'cc', 'atcoder', 'leetcode'): when its last pass over every handle started and when it last ran.
-- Replaces a write to every handle on every run. handles.last_seen_submission is the newest Codeforces submission time seen.
CREATE TABLE sync_state (lane TEXT PRIMARY KEY, pass_started_at INTEGER, last_run_at INTEGER);
ALTER TABLE handles ADD COLUMN last_seen_submission INTEGER;
-- Handles already synced under the old scheme keep their place; synced_at is now written only by club-virtual reads.
UPDATE handles SET last_seen_submission = synced_at WHERE platform = 'cf' AND synced_at IS NOT NULL;
