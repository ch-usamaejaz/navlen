-- What the map shows of a company and of a city: its logo (src/logos.js), and the streets around its
-- centre with the time zone there (src/places.js). Both are fetched once and served from here.

CREATE TABLE IF NOT EXISTS company_logos (
  company_key VARCHAR(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL PRIMARY KEY, -- as src/company-names.js compares names
  url VARCHAR(1000) NOT NULL,   -- the picture, or the company's board page that has it
  type VARCHAR(20) NULL,
  image MEDIUMBLOB NULL,        -- empty until it is fetched, and when it was no use
  checked_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS city_maps (
  city_key VARCHAR(160) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL PRIMARY KEY, -- the city as postings write it, its region and country
  name VARCHAR(120) NULL,       -- empty when nobody can say which city is meant
  country CHAR(2) NULL,
  timezone VARCHAR(64) NULL,
  latitude DECIMAL(8, 5) NULL,
  longitude DECIMAL(8, 5) NULL,
  map MEDIUMTEXT NULL,          -- JSON: the outlines src/places.js cuts from the map tiles
  looked_up_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A date without a time means the whole day, kept as midnight. It used to be 09:00, which looked like a time.
UPDATE jobs SET follow_up_at = DATE(follow_up_at) WHERE TIME(follow_up_at) = '09:00:00';
