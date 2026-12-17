-- Pay, visas and remote work are read from a posting by src/facts.js. Which version of it read a job last, so a
-- run can read the older ones again.
ALTER TABLE jobs ADD COLUMN facts_reader TINYINT UNSIGNED NOT NULL DEFAULT 0;

-- What a run found when it checked its own results (src/selfcheck.js): [{ key, strong, text }].
ALTER TABLE pipeline_runs ADD COLUMN checks JSON NULL;

-- Until now Hacker News was read from a thread of March 2020. Those jobs are long gone.
UPDATE job_postings SET gone_at = NOW() WHERE source = 'hackernews' AND gone_at IS NULL AND posted_at < NOW() - INTERVAL 60 DAY;
UPDATE jobs j SET j.posting_state = 'gone' WHERE j.source = 'hackernews' AND j.posted_at < NOW() - INTERVAL 60 DAY
  AND NOT EXISTS (SELECT 1 FROM job_postings jp WHERE jp.job_id = j.id AND jp.gone_at IS NULL);

-- "Wallets &amp; Commerce": names that came encoded twice. The next run gives the jobs new hashes.
UPDATE jobs SET title = REPLACE(title, '&amp;', '&'), company = REPLACE(company, '&amp;', '&'), dedup_hash = NULL
  WHERE title LIKE '%&amp;%' OR company LIKE '%&amp;%';
