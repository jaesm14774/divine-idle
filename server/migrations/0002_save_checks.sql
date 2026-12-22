-- Cloud saves are checked for plausibility by the headless Godot verifier (godot/scripts/core/save_check.gd).
-- check_status: pending | ok | flagged. A flagged save still loads for the player; ranked play closes.
ALTER TABLE saves ADD COLUMN check_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE saves ADD COLUMN check_reason TEXT;
ALTER TABLE saves ADD COLUMN claimed_at INTEGER;
CREATE INDEX saves_check ON saves (check_status, created_at);
ALTER TABLE accounts ADD COLUMN save_flags INTEGER NOT NULL DEFAULT 0;
