-- club membership (task 89): 0 = not a member yet (everyone, to start with); an admin sets 1.
ALTER TABLE users ADD COLUMN club_member INTEGER NOT NULL DEFAULT 0;
