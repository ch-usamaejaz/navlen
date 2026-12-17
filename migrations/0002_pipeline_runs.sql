-- One row per pipeline run (npm run apply / the dashboard's Run button), so a run that
-- fetched jobs but scored nothing leaves a record of why instead of failing silently.

CREATE TABLE IF NOT EXISTS pipeline_runs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  run_date DATE NOT NULL,
  `trigger` VARCHAR(16) NOT NULL DEFAULT 'cli',
  status VARCHAR(16) NOT NULL DEFAULT 'running',
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at DATETIME NULL,
  fetched INT NULL,
  inserted INT NULL,
  kept INT NULL,
  rejected INT NULL,
  embedded INT NULL,
  embed_failed INT NULL,
  flash_scored INT NULL,
  flash_failed INT NULL,
  pro_scored INT NULL,
  pro_failed INT NULL,
  error_message TEXT NULL,
  warnings JSON NULL,
  INDEX idx_pipeline_runs_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
