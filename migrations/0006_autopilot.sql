-- Autopilot: the run builds application kits for the best new jobs, and Gmail is checked
-- on a schedule so the pipeline board moves on its own.

ALTER TABLE pipeline_runs
  ADD COLUMN kits_built INT NULL AFTER pro_failed,
  ADD COLUMN kits_failed INT NULL AFTER kits_built;

-- One row per Gmail check, from the schedule or the dashboard's Sync Gmail button.
CREATE TABLE IF NOT EXISTS inbox_syncs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  `trigger` VARCHAR(20) NOT NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ok TINYINT(1) NOT NULL DEFAULT 0,
  scanned INT NULL,
  matched INT NULL,
  moved INT NULL,
  error VARCHAR(500) NULL,
  INDEX idx_inbox_syncs_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
