-- Who is behind a job: does the company hire where you live, and what shows that it exists (src/employers.js)?

-- Remote in Tech's list of remote companies, as it was last downloaded.
CREATE TABLE IF NOT EXISTS remote_companies (
  name_key VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  slug VARCHAR(160) NULL,       -- its page on the list
  region VARCHAR(30) NULL,      -- where it hires: worldwide, americas, europe, …
  policy VARCHAR(30) NULL,      -- how remote it is: fully-remote, remote-first, remote-friendly or hybrid
  loaded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per spelling of a company's name, in lower case like in company_flags. Every run makes them anew.
CREATE TABLE IF NOT EXISTS company_checks (
  company_key VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL PRIMARY KEY,
  hires VARCHAR(5) NULL,        -- people where you live: yes, no, or empty when that isn't clear
  known BOOLEAN NOT NULL,       -- it has a careers page of its own, or is on a list
  facts JSON NOT NULL           -- what that was made of: counts of its postings, its board, the lists it's on
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
