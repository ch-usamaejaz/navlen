-- Can you back it up? The sentences and resume lines you looked at and kept, so Navlen doesn't ask about them
-- again (src/kit.js). They are kept by their words: one that is written anew is asked about anew.
CREATE TABLE IF NOT EXISTS kept_lines (
  job_id BIGINT UNSIGNED NOT NULL,
  line_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  line TEXT NOT NULL,
  kept_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (job_id, line_hash),
  CONSTRAINT fk_kept_lines_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
