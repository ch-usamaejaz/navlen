-- Initial schema snapshot. Consolidates every CREATE TABLE / ADD COLUMN /
-- ADD INDEX that the legacy initSchema() in src/db.js used to issue.
--
-- Existing databases that already have this schema are baselined: the runner
-- marks this file applied without executing it (see src/migrate.js).

CREATE TABLE IF NOT EXISTS jobs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source VARCHAR(40) NOT NULL,
  external_id VARCHAR(255) NOT NULL,
  title VARCHAR(500) NOT NULL,
  company VARCHAR(255),
  location VARCHAR(255),
  url TEXT NOT NULL,
  tags JSON,
  description MEDIUMTEXT,
  posted_at DATETIME,
  first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  filter_status VARCHAR(40) NOT NULL DEFAULT 'pending',
  filter_reason VARCHAR(255),
  application_status VARCHAR(40) NOT NULL DEFAULT 'new',
  application_notes TEXT,
  status_updated_at DATETIME,
  embedding JSON,
  embedding_similarity FLOAT,
  dedup_hash CHAR(64),
  also_seen_on JSON,
  resume_profile VARCHAR(40),
  salary_min_usd INT,
  salary_max_usd INT,
  salary_currency VARCHAR(8),
  salary_period VARCHAR(16),
  visa_signal VARCHAR(20),
  work_mode VARCHAR(16),
  UNIQUE KEY uniq_source_external (source, external_id),
  INDEX idx_first_seen (first_seen_at),
  INDEX idx_filter_status (filter_status),
  INDEX idx_application_status (application_status),
  INDEX idx_dedup_hash (dedup_hash),
  INDEX idx_salary_min (salary_min_usd),
  INDEX idx_visa_signal (visa_signal),
  INDEX idx_work_mode (work_mode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS scored_jobs (
  job_id BIGINT UNSIGNED PRIMARY KEY,
  score INT NOT NULL,
  reasoning TEXT,
  cover_letter MEDIUMTEXT,
  ats_bullets JSON,
  scored_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  run_date DATE NOT NULL,
  pro_score INT,
  pro_reasoning TEXT,
  pro_cover_letter MEDIUMTEXT,
  pro_ats_bullets JSON,
  pro_scored_at DATETIME,
  interview_prep JSON,
  interview_prep_at DATETIME,
  INDEX idx_run_date (run_date),
  INDEX idx_score (score),
  CONSTRAINT fk_scored_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS source_health (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  source VARCHAR(40) NOT NULL,
  run_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fetched_count INT NOT NULL DEFAULT 0,
  duration_ms INT,
  error_message TEXT,
  INDEX idx_source_runs (source, run_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS application_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  job_id BIGINT UNSIGNED NOT NULL,
  event_type VARCHAR(40) NOT NULL,
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  notes TEXT,
  email_message_id VARCHAR(255),
  INDEX idx_events_job (job_id, occurred_at),
  INDEX idx_events_type (event_type, occurred_at),
  INDEX idx_events_msgid (job_id, email_message_id),
  CONSTRAINT fk_event_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS api_usage (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ts DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  model VARCHAR(80) NOT NULL,
  operation VARCHAR(40) NOT NULL,
  prompt_tokens INT NOT NULL DEFAULT 0,
  response_tokens INT NOT NULL DEFAULT 0,
  cost_usd DECIMAL(10,6) NOT NULL DEFAULT 0,
  run_date DATE NOT NULL,
  INDEX idx_usage_day (run_date),
  INDEX idx_usage_model (model)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
