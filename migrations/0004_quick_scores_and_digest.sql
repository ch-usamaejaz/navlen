-- Quick first-pass scores for every kept job, and the daily digest.
--
-- scored_jobs.stage: 'quick' = only the cheap first-pass score (score/reasoning hold it);
-- 'full' = scored with Flash (cover letter, bullets), possibly re-scored with Pro.
-- The quick score is also kept in quick_* so it survives a full scoring.
ALTER TABLE scored_jobs
  ADD COLUMN stage VARCHAR(10) NOT NULL DEFAULT 'full' AFTER run_date,
  ADD COLUMN quick_score INT NULL,
  ADD COLUMN quick_reason VARCHAR(500) NULL,
  ADD COLUMN quick_scored_at DATETIME NULL,
  ADD INDEX idx_stage (stage);

ALTER TABLE pipeline_runs
  ADD COLUMN quick_scored INT NULL AFTER embed_failed,
  ADD COLUMN quick_failed INT NULL,
  ADD COLUMN digest_sent_at DATETIME NULL,
  ADD COLUMN settings JSON NULL;
