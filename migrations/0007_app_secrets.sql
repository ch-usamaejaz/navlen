-- Secrets Navlen makes for itself; never shown in the dashboard or a setting.
-- 'bookmarklet' signs the per-job keys that let the form-fill bookmarklet read one job
-- from an employer's page (src/local-only.js). Deleting it makes a new one, and every
-- bookmarklet dragged before then stops working.
CREATE TABLE IF NOT EXISTS app_secrets (
  name VARCHAR(64) NOT NULL PRIMARY KEY,
  value VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
