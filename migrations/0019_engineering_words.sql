-- "Senior Frontendutvecklare (React)" had no word in it that says it's a developer's job.
INSERT IGNORE INTO filter_rules (kind, pattern, is_regex) VALUES
  ('engineering_signal', '(?:utveckla|utvikler|udvikler|entwickl|d[ée]velopp|ontwikkela|desarrollador|desenvolvedor|sviluppat|programista|programmeu|programador|ing[ée]nieu|ingenier|ingegner)', 1),
  ('engineering_signal', '\\b(?:react|vue|node|laravel|mern|mean)\\b', 1),
  ('engineering_signal', '\\b(?:eng|technical staff)\\b', 1);
