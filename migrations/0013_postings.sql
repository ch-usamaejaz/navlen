-- Is the job real? Every place a job was put up, since when, and whether it is still there (src/postings.js).

-- One row per posting. A job has several when it is on more than one site, in more than one city, or when
-- it was put up again. jobs.source and jobs.external_id say which of them the job is shown as.
CREATE TABLE IF NOT EXISTS job_postings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  job_id BIGINT UNSIGNED NOT NULL,
  source VARCHAR(40) NOT NULL,
  external_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  url TEXT NOT NULL,
  location VARCHAR(255) NULL,
  posted_at DATETIME NULL,      -- the earliest date its site gave
  first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, -- the last time it was there
  gone_at DATETIME NULL,        -- when it was found to be gone; empty again if it comes back
  checked_at DATETIME NULL,     -- when its page was last opened to see, whether it answered or not
  UNIQUE KEY uniq_posting (source, external_id),
  KEY idx_job (job_id),
  CONSTRAINT fk_job_postings_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Y Combinator's jobs were stored with an address that doesn't exist.
UPDATE jobs SET url = REPLACE(url, 'https://www.workatastartup.com/companies/', 'https://www.ycombinator.com/companies/')
  WHERE source = 'ycombinator' AND url LIKE 'https://www.workatastartup.com/companies/%';

INSERT IGNORE INTO job_postings (job_id, source, external_id, url, location, posted_at, first_seen_at, last_seen_at)
  SELECT id, source, external_id, url, location, posted_at, first_seen_at, first_seen_at FROM jobs;
-- The other places a job was seen were a list in the job's row. It didn't keep their city or date.
INSERT IGNORE INTO job_postings (job_id, source, external_id, url, first_seen_at, last_seen_at)
  SELECT j.id, s.source, s.external_id, s.url, s.seen, s.seen
  FROM jobs j, JSON_TABLE(j.also_seen_on, '$[*]' COLUMNS (
    source VARCHAR(40) PATH '$.source', external_id VARCHAR(255) PATH '$.externalId', url TEXT PATH '$.url',
    seen DATETIME PATH '$.seenAt')) s
  WHERE s.source IS NOT NULL AND s.external_id IS NOT NULL AND s.url IS NOT NULL AND s.seen IS NOT NULL;

-- posting_state is what the last run made of the postings: 'open' (on the employer's own site), 'doubt', 'gone',
-- or empty when there is nothing to say. not_on_own_site: the employer's own site doesn't list the job.
-- The hash that finds the same job again now reads "Reddit, Inc." and "Reddit" as one company. The next run
-- fills it in anew.
ALTER TABLE jobs
  DROP COLUMN also_seen_on,
  ADD COLUMN posting_state VARCHAR(10) NULL,
  ADD COLUMN not_on_own_site BOOLEAN NOT NULL DEFAULT FALSE,
  ADD INDEX idx_posting_state (posting_state);
UPDATE jobs SET dedup_hash = NULL;
