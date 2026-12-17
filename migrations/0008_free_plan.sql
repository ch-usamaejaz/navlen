-- Calls made with a free-tier Gemini key (src/plan.js). They cost nothing; what counts is how many
-- of a model's free calls are used since the day started, at midnight Pacific time.
ALTER TABLE api_usage
  ADD COLUMN free TINYINT(1) NOT NULL DEFAULT 0 AFTER cost_usd,
  ADD INDEX idx_usage_free (free, ts);
