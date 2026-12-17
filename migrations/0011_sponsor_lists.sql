-- Can this employer sponsor a work visa? The official lists of five countries (src/sponsor-lists.js),
-- downloaded whole, and what they say about each job's employer (src/sponsors.js).

-- One row per list: uk, nl, ie, ca, us.
CREATE TABLE IF NOT EXISTS sponsor_lists (
  list CHAR(2) NOT NULL PRIMARY KEY,
  since DATE NULL,            -- a list that counts permits: the first day it covers
  as_of DATE NULL,            -- the last day it covers, or the day the list is from
  employers INT UNSIGNED NOT NULL DEFAULT 0,
  loaded_at DATETIME NULL,
  error VARCHAR(500) NULL     -- why the last download failed; the employers are then still those of loaded_at
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- name_key and close_key are what src/company-names.js compares. The same name_key is the same name;
-- the same close_key only looks like it ("Wayve" and "Wayve Technologies Ltd").
CREATE TABLE IF NOT EXISTS sponsor_employers (
  list CHAR(2) NOT NULL,
  name_key VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  close_key VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  name VARCHAR(255) NOT NULL, -- as the list prints it
  place VARCHAR(120) NULL,
  permits INT UNSIGNED NULL,  -- how many it got, on a list that counts them
  PRIMARY KEY (list, name_key),
  KEY idx_close (list, close_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per job and list, for the lists of the countries the job is in. Every run writes them anew.
CREATE TABLE IF NOT EXISTS job_sponsors (
  job_id BIGINT UNSIGNED NOT NULL,
  list CHAR(2) NOT NULL,
  found ENUM('same', 'close', 'none') NOT NULL,
  name VARCHAR(255) NULL,
  place VARCHAR(120) NULL,
  permits INT UNSIGNED NULL,
  PRIMARY KEY (job_id, list),
  CONSTRAINT fk_job_sponsors_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
