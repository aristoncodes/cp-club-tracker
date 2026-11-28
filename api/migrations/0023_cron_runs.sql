-- One row per finished cron run (minute = unix seconds / 60), written last. A minute with no row means the run was cut off. Rows older than 2 days are pruned.
CREATE TABLE cron_runs (minute INTEGER PRIMARY KEY, finished_at INTEGER NOT NULL);
