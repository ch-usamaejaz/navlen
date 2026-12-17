-- When a score's letter was last replaced by a newer one; empty while it is still the one the score
-- came with. Writing an application replaces a letter from before your profile last changed
-- (src/autopilot.js), so it follows the writing rules you have now.
ALTER TABLE scored_jobs
  ADD COLUMN letter_written_at DATETIME NULL AFTER pro_scored_at;
