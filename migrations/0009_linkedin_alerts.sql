-- LinkedIn's job alerts, read in your Gmail (src/sources/linkedin-alerts.js), as a source of its own.
-- The search of LinkedIn's site (src/sources/linkedin.js) is off in new installations. Where it was
-- on, it stays on until you switch it off in Settings.
INSERT IGNORE INTO sources (name) VALUES ('linkedin_alerts');
