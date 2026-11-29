-- A message in one member's bell (the club membership welcome). NULL: the audience decides as before; set: only that member sees it.
ALTER TABLE announcements ADD COLUMN user_id INTEGER REFERENCES users(id);
