-- Per-user solves since a date (rivals, streaks, heatmap, active check) seek here instead of reading the user's whole history.
CREATE INDEX IF NOT EXISTS solves_by_user_time ON solves (user_id, solved_at);
