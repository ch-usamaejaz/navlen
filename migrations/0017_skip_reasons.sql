-- Why you skipped a job: 'skills', 'place', 'pay', 'work' or 'closed' (src/skips.js). Empty when you didn't say.
ALTER TABLE jobs ADD COLUMN skip_reason VARCHAR(10) NULL AFTER application_status;

-- A job from an alert was there when the email was sent. It counted as seen again every time a run read that
-- email, which kept jobs on the route that had closed.
UPDATE job_postings SET last_seen_at = GREATEST(first_seen_at, COALESCE(posted_at, first_seen_at))
  WHERE source IN ('linkedin_alerts', 'indeed_alerts') AND gone_at IS NULL;
UPDATE job_postings a JOIN job_postings b ON b.external_id = a.external_id AND b.source = 'linkedin' AND b.gone_at IS NOT NULL
  SET a.gone_at = b.gone_at
  WHERE a.source = 'linkedin_alerts' AND a.gone_at IS NULL;
