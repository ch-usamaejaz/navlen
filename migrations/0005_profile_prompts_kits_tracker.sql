-- Step 3: the candidate profile and scoring prompts move into the database, full scores
-- become structured, each job can have an editable application kit, and applications get
-- follow-up reminders and contacts.

-- One row (id = 1): who the candidate is and what they want. The prompts and the filter's
-- home-country rules read it. src/candidate.js holds the defaults and validation.
CREATE TABLE IF NOT EXISTS candidate_profile (
  id TINYINT UNSIGNED PRIMARY KEY,
  data JSON NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Editable prompt text, one row per saved version; exactly one active version per kind.
-- Versions are never edited in place, so a score can always be traced to its prompt.
CREATE TABLE IF NOT EXISTS prompt_versions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kind VARCHAR(20) NOT NULL,
  version INT UNSIGNED NOT NULL,
  body MEDIUMTEXT NOT NULL,
  note VARCHAR(255) NULL,
  active TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_prompt_kind_version (kind, version),
  INDEX idx_prompt_active (kind, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Structured scores. analysis / pro_analysis hold the whole breakdown; the four columns
-- after them repeat the effective values (Pro when present) so the dashboard can filter.
ALTER TABLE scored_jobs
  ADD COLUMN analysis JSON NULL AFTER ats_bullets,
  ADD COLUMN prompt_version_id INT UNSIGNED NULL AFTER analysis,
  ADD COLUMN pro_analysis JSON NULL AFTER pro_ats_bullets,
  ADD COLUMN pro_prompt_version_id INT UNSIGNED NULL AFTER pro_analysis,
  ADD COLUMN quick_prompt_version_id INT UNSIGNED NULL AFTER quick_scored_at,
  ADD COLUMN visa_outlook VARCHAR(16) NULL,
  ADD COLUMN seniority_fit VARCHAR(16) NULL,
  ADD COLUMN location_fit VARCHAR(20) NULL,
  ADD COLUMN missing_skills TINYINT UNSIGNED NULL,
  ADD INDEX idx_visa_outlook (visa_outlook),
  ADD INDEX idx_seniority_fit (seniority_fit),
  ADD INDEX idx_location_fit (location_fit);

-- The application kit: a tailored resume (same shape as resume.json), the cover letter
-- and the posting's keywords, all editable. PDFs use it when it exists.
CREATE TABLE IF NOT EXISTS application_kits (
  job_id BIGINT UNSIGNED PRIMARY KEY,
  cover_letter MEDIUMTEXT NULL,
  resume JSON NULL,
  keywords JSON NULL,
  tailored_by VARCHAR(80) NULL,
  prompt_version_id INT UNSIGNED NULL,
  tailored_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_kit_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tracker: a follow-up reminder per application, and the people involved.
ALTER TABLE jobs
  ADD COLUMN follow_up_at DATETIME NULL AFTER status_updated_at,
  ADD COLUMN follow_up_note VARCHAR(500) NULL AFTER follow_up_at,
  ADD INDEX idx_follow_up (follow_up_at);

CREATE TABLE IF NOT EXISTS job_contacts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  job_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(160) NOT NULL,
  role VARCHAR(160) NULL,
  email VARCHAR(255) NULL,
  url VARCHAR(500) NULL,
  notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_contacts_job (job_id),
  CONSTRAINT fk_contact_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
